/**
 * Typed cache operations over a `LocalStore`.
 *
 * The repository owns the record layout, merging rules and cleanup the sync
 * layer and the send queue rely on; the store itself only knows tables, keys
 * and ordered scans.
 */

import type { ActivityDetail, Conversation, Message, Notice } from "../core/types";
import {
  LOCAL_SCHEMA_VERSION,
  META_CONVERSATIONS_SYNC_KEY,
  META_NOTICES_SYNC_KEY,
  META_SCHEMA_KEY,
  messageFloorEnd,
  messageKey,
  messagePrefix,
  myActivitiesKey,
  myActivitiesPrefix,
  outboxKey,
  type ConversationsSyncRecord,
  type MyActivitiesFilter,
  type NoticesSyncRecord,
  type SchemaRecord,
} from "./keys";
import {
  compareNumericIds,
  conversationFloor,
  isConversationGone,
  normalizeMessage,
  sortConversations,
  sortMyActivities,
  sortNotices,
} from "./merge";
import { compareOutboxItems, type OutboxItem } from "./outbox-model";
import {
  LOCAL_TABLES,
  scanAll,
  type LocalScanAllOptions,
  type LocalStore,
  type LocalTable,
  type LocalWriteOp,
} from "./store";

const COMMIT_CHUNK_SIZE = 500;

function putOp(table: LocalTable, key: string, value: unknown): LocalWriteOp {
  return { type: "put", table, key, value };
}

function deleteOp(table: LocalTable, key: string): LocalWriteOp {
  return { type: "delete", table, key };
}

/**
 * Checks the partition's schema version. An unknown or older schema drops the
 * cached reads (conversations, messages, notices, activities, my activities)
 * and sync watermarks so they are refetched; unsent outbox rows are kept. A
 * change to the outbox record shape needs its own migration rather than
 * relying on this reset.
 */
export async function prepareLocalStore(store: LocalStore): Promise<void> {
  const current = await store.get<SchemaRecord>("meta", META_SCHEMA_KEY);
  if (current?.version === LOCAL_SCHEMA_VERSION) return;
  for (const table of LOCAL_TABLES) {
    if (table === "outbox" || table === "meta") continue;
    const records = await scanAll(store, table);
    if (records.length === 0) continue;
    await store.batch(records.map((record) => ({ type: "delete", table, key: record.key })));
  }
  const meta = await scanAll(store, "meta");
  const schema: SchemaRecord = { version: LOCAL_SCHEMA_VERSION };
  await store.batch([
    ...meta
      .filter((record) => record.key !== META_SCHEMA_KEY)
      .map((record) => ({ type: "delete" as const, table: "meta" as const, key: record.key })),
    { type: "put", table: "meta", key: META_SCHEMA_KEY, value: schema },
  ]);
}

export interface MessageListOptions {
  limit?: number;
  /** Only messages with an id strictly before this one. */
  before?: string | null;
  /** Only messages with an id strictly after this one. */
  after?: string | null;
}

export class LocalRepository {
  constructor(readonly store: LocalStore) {}

  /**
   * Writes ops in chunks of `COMMIT_CHUNK_SIZE` (one backend transaction per
   * chunk). A crash between chunks leaves a partially applied large update,
   * which the next sync reconciles; single-record operations such as outbox
   * success or status changes always fit in one atomic batch.
   */
  private async commit(ops: LocalWriteOp[]): Promise<void> {
    for (let index = 0; index < ops.length; index += COMMIT_CHUNK_SIZE) {
      await this.store.batch(ops.slice(index, index + COMMIT_CHUNK_SIZE));
    }
  }

  // ---- conversations ------------------------------------------------------

  async listConversations(): Promise<Conversation[]> {
    const records = await scanAll<Conversation>(this.store, "conversations");
    return sortConversations(records.map((record) => record.value));
  }

  async getConversation(id: string): Promise<Conversation | null> {
    return this.store.get<Conversation>("conversations", id);
  }

  async getConversationsSync(): Promise<ConversationsSyncRecord | null> {
    return this.store.get<ConversationsSyncRecord>("meta", META_CONVERSATIONS_SYNC_KEY);
  }

  /** Upserts one conversation and prunes messages below its membership floor. */
  async applyConversation(conversation: Conversation): Promise<void> {
    await this.commit(await this.conversationOps(conversation));
  }

  /** Upserts conversations without pruning any that are absent from `items`. */
  async applyConversations(items: Conversation[]): Promise<Conversation[]> {
    const unique = new Map<string, Conversation>();
    for (const item of items) unique.set(item.id, item);
    const ops: LocalWriteOp[] = [];
    for (const conversation of unique.values())
      ops.push(...(await this.conversationOps(conversation)));
    await this.commit(ops);
    return this.listConversations();
  }

  /**
   * Applies a complete server snapshot: upserts every listed conversation,
   * removes cached conversations missing from it (with their messages), fails
   * their unsent outbox rows and stores the server `synced_at` watermark.
   */
  async replaceConversationsSnapshot(
    items: Conversation[],
    syncedAt: string,
  ): Promise<Conversation[]> {
    const unique = new Map<string, Conversation>();
    for (const item of items) {
      if (!isConversationGone(item)) unique.set(item.id, item);
    }
    const existing = await scanAll<Conversation>(this.store, "conversations");
    const ops: LocalWriteOp[] = [];
    for (const record of existing) {
      if (!unique.has(record.key)) ops.push(...(await this.removeConversationOps(record.key)));
    }
    for (const conversation of unique.values()) {
      ops.push(...(await this.conversationOps(conversation)));
    }
    const meta: ConversationsSyncRecord = { synced_at: syncedAt, full_synced_at: syncedAt };
    ops.push(putOp("meta", META_CONVERSATIONS_SYNC_KEY, meta));
    await this.commit(ops);
    return sortConversations([...unique.values()]);
  }

  /** Merges conversations returned by an `updated_since` query and advances the watermark. */
  async applyConversationsIncremental(
    items: Conversation[],
    syncedAt: string,
  ): Promise<Conversation[]> {
    const unique = new Map<string, Conversation>();
    for (const item of items) unique.set(item.id, item);
    const ops: LocalWriteOp[] = [];
    for (const conversation of unique.values())
      ops.push(...(await this.conversationOps(conversation)));
    const previous = await this.getConversationsSync();
    const meta: ConversationsSyncRecord = {
      synced_at: syncedAt,
      full_synced_at: previous?.full_synced_at ?? null,
    };
    ops.push(putOp("meta", META_CONVERSATIONS_SYNC_KEY, meta));
    await this.commit(ops);
    return this.listConversations();
  }

  /** Drops a conversation with its cached messages and unsent outbox rows. */
  async removeConversation(conversationId: string): Promise<void> {
    await this.commit(await this.removeConversationOps(conversationId));
  }

  /**
   * Drops every cached conversation of an activity — used after the current
   * user leaves it, since a departed member no longer sees the group chat.
   */
  async removeConversationsForActivity(activityId: string): Promise<string[]> {
    const records = await scanAll<Conversation>(this.store, "conversations");
    const removed: string[] = [];
    const ops: LocalWriteOp[] = [];
    for (const record of records) {
      if (record.value.activity_id !== activityId) continue;
      removed.push(record.key);
      ops.push(...(await this.removeConversationOps(record.key)));
    }
    await this.commit(ops);
    return removed;
  }

  private async conversationOps(conversation: Conversation): Promise<LocalWriteOp[]> {
    if (isConversationGone(conversation)) return this.removeConversationOps(conversation.id);
    const ops: LocalWriteOp[] = [putOp("conversations", conversation.id, conversation)];
    const floor = conversationFloor(conversation);
    if (floor !== null && floor !== "0") {
      const below = await scanAll<Message>(this.store, "messages", {
        start: messagePrefix(conversation.id),
        end: messageFloorEnd(conversation.id, floor),
      });
      for (const record of below) ops.push(deleteOp("messages", record.key));
    }
    return ops;
  }

  private async removeConversationOps(conversationId: string): Promise<LocalWriteOp[]> {
    const ops: LocalWriteOp[] = [deleteOp("conversations", conversationId)];
    const messages = await scanAll<Message>(this.store, "messages", {
      prefix: messagePrefix(conversationId),
    });
    for (const record of messages) ops.push(deleteOp("messages", record.key));
    for (const item of await this.listOutbox()) {
      if (item.kind !== "message" || item.conversation_id !== conversationId) continue;
      if (item.state === "failed") continue;
      const failed: OutboxItem = {
        ...item,
        state: "failed",
        error_code: "conversation_gone",
        lease_until: null,
      };
      ops.push(putOp("outbox", outboxKey(item), failed));
    }
    return ops;
  }

  // ---- messages -----------------------------------------------------------

  /**
   * Cached messages of a conversation in ascending id order. Without `after`
   * or `before` the newest `limit` messages are returned (still ascending).
   */
  async listMessages(conversationId: string, options: MessageListOptions = {}): Promise<Message[]> {
    const prefix = messagePrefix(conversationId);
    const { limit } = options;
    if (options.after !== undefined && options.after !== null) {
      const after = options.after;
      const scanOptions: LocalScanAllOptions = {
        prefix,
        start: messageKey(conversationId, after),
      };
      const records =
        limit === undefined
          ? await scanAll<Message>(this.store, "messages", scanOptions)
          : await this.store.scan<Message>("messages", { ...scanOptions, limit: limit + 1 });
      const items = records
        .filter((record) => compareNumericIds(record.value.id, after) > 0)
        .map((record) => record.value);
      return limit === undefined ? items : items.slice(0, limit);
    }
    const scanOptions: LocalScanAllOptions = { prefix, reverse: true };
    if (options.before !== undefined && options.before !== null) {
      scanOptions.end = messageKey(conversationId, options.before);
    }
    const records =
      limit === undefined
        ? await scanAll<Message>(this.store, "messages", scanOptions)
        : await this.store.scan<Message>("messages", { ...scanOptions, limit });
    return records.map((record) => record.value).reverse();
  }

  async latestMessageId(conversationId: string): Promise<string | null> {
    const records = await this.store.scan<Message>("messages", {
      prefix: messagePrefix(conversationId),
      reverse: true,
      limit: 1,
    });
    return records[0]?.value.id ?? null;
  }

  async oldestMessageId(conversationId: string): Promise<string | null> {
    const records = await this.store.scan<Message>("messages", {
      prefix: messagePrefix(conversationId),
      limit: 1,
    });
    return records[0]?.value.id ?? null;
  }

  /** Upserts server messages by id; incoming values win and hidden bodies are dropped. */
  async mergeMessages(conversationId: string, items: Message[]): Promise<void> {
    if (items.length === 0) return;
    const ops = items.map((message) =>
      putOp("messages", messageKey(conversationId, message.id), normalizeMessage(message)),
    );
    await this.commit(ops);
  }

  // ---- notices ------------------------------------------------------------

  async listNotices(): Promise<Notice[]> {
    const records = await scanAll<Notice>(this.store, "notices");
    return sortNotices(records.map((record) => record.value));
  }

  async getNotice(id: string): Promise<Notice | null> {
    return this.store.get<Notice>("notices", id);
  }

  async putNotice(notice: Notice): Promise<void> {
    await this.store.put("notices", notice.id, notice);
  }

  async mergeNotices(items: Notice[]): Promise<void> {
    if (items.length === 0) return;
    await this.commit(items.map((notice) => putOp("notices", notice.id, notice)));
  }

  /** Writes a server-confirmed read back to the cached notice. */
  async applyNoticeRead(id: string, readAt: string): Promise<void> {
    const notice = await this.getNotice(id);
    if (notice === null) return;
    await this.store.put("notices", id, { ...notice, read_at: readAt } satisfies Notice);
  }

  async markAllNoticesRead(readAt: string): Promise<void> {
    const records = await scanAll<Notice>(this.store, "notices");
    const ops: LocalWriteOp[] = [];
    for (const record of records) {
      if (record.value.read_at !== null) continue;
      ops.push(putOp("notices", record.key, { ...record.value, read_at: readAt } satisfies Notice));
    }
    await this.commit(ops);
  }

  async getNoticesSync(): Promise<NoticesSyncRecord | null> {
    return this.store.get<NoticesSyncRecord>("meta", META_NOTICES_SYNC_KEY);
  }

  async saveNoticesSync(record: NoticesSyncRecord): Promise<void> {
    await this.store.put("meta", META_NOTICES_SYNC_KEY, record);
  }

  // ---- activities ---------------------------------------------------------

  async putActivity(detail: ActivityDetail): Promise<void> {
    await this.store.put("activities", detail.id, detail);
  }

  async getActivity(id: string): Promise<ActivityDetail | null> {
    return this.store.get<ActivityDetail>("activities", id);
  }

  /** Replaces one "my activities" filter's first-page index and caches its details. */
  async replaceMyActivities(filter: MyActivitiesFilter, items: ActivityDetail[]): Promise<void> {
    const existing = await scanAll<string>(this.store, "my_activities", {
      prefix: myActivitiesPrefix(filter.role, filter.when),
    });
    const ops: LocalWriteOp[] = existing.map((record) => deleteOp("my_activities", record.key));
    ops.push(...this.myActivitiesOps(filter, items));
    await this.commit(ops);
  }

  /** Adds a further page to a filter's index without removing earlier entries. */
  async appendMyActivities(filter: MyActivitiesFilter, items: ActivityDetail[]): Promise<void> {
    await this.commit(this.myActivitiesOps(filter, items));
  }

  async listMyActivities(filter: MyActivitiesFilter): Promise<ActivityDetail[]> {
    const records = await scanAll<string>(this.store, "my_activities", {
      prefix: myActivitiesPrefix(filter.role, filter.when),
    });
    const items: ActivityDetail[] = [];
    for (const record of records) {
      const detail = await this.store.get<ActivityDetail>("activities", record.value);
      if (detail !== null) items.push(detail);
    }
    return sortMyActivities(items);
  }

  private myActivitiesOps(filter: MyActivitiesFilter, items: ActivityDetail[]): LocalWriteOp[] {
    const ops: LocalWriteOp[] = [];
    for (const detail of items) {
      ops.push(putOp("activities", detail.id, detail));
      ops.push(
        putOp("my_activities", myActivitiesKey(filter, detail.starts_at, detail.id), detail.id),
      );
    }
    return ops;
  }

  // ---- outbox -------------------------------------------------------------

  async listOutbox(): Promise<OutboxItem[]> {
    const records = await scanAll<OutboxItem>(this.store, "outbox");
    return records.map((record) => record.value).sort(compareOutboxItems);
  }

  async getOutboxItem(opKey: string): Promise<OutboxItem | null> {
    const items = await this.listOutbox();
    return items.find((item) => item.op_key === opKey) ?? null;
  }

  async putOutboxItem(item: OutboxItem): Promise<void> {
    await this.store.put("outbox", outboxKey(item), item);
  }

  async deleteOutboxItem(opKey: string): Promise<void> {
    const item = await this.getOutboxItem(opKey);
    if (item !== null) await this.store.delete("outbox", outboxKey(item));
  }

  /**
   * Commits a successful send: stores the server message, refreshes the
   * cached conversation preview and removes the outbox row in one batch.
   */
  async recordOutboxSuccess(item: OutboxItem, message: Message): Promise<void> {
    const stored = normalizeMessage(message);
    const ops: LocalWriteOp[] = [
      putOp("messages", messageKey(stored.conversation_id, stored.id), stored),
    ];
    if (item.kind === "message") {
      const conversation = await this.getConversation(item.conversation_id);
      if (conversation !== null) {
        const lastMessage: NonNullable<Conversation["last_message"]> = {
          id: stored.id,
          kind: stored.kind,
          preview: stored.hidden ? "" : (stored.body ?? ""),
          sender_nickname: stored.sender?.nickname ?? null,
          created_at: stored.created_at,
        };
        ops.push(
          putOp("conversations", conversation.id, {
            ...conversation,
            last_message: lastMessage,
          } satisfies Conversation),
        );
      }
    }
    ops.push(deleteOp("outbox", outboxKey(item)));
    await this.store.batch(ops);
  }
}
