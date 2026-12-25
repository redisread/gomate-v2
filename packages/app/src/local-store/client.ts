/**
 * App-facing local store client (task #76): owns the cache-first reads, sync
 * calls and send-queue scheduling for one signed-in user partition. The
 * shared UI talks to this class instead of the repository/outbox primitives
 * directly so the lifecycle rules (pause before destroy, retry timers, cache
 * refresh notifications) live in one place.
 */

import type { ActivityDetail, Conversation, Message, Notice } from "../core/types";
import { createMemoryStore } from "./memory-store";
import { createNativeLocalStore, type LocalDbModule } from "./native-store";
import { Outbox, type OutboxApi, type OutboxFlushResult } from "./outbox";
import type { OutboxItem } from "./outbox-model";
import { LocalRepository } from "./repository";
import type { LocalStore } from "./store";
import {
  fetchOlderMessages as fetchOlderFromStore,
  NOTICE_SYNC_PAGE_LIMIT,
  syncConversationMessages,
  syncConversationsFull as syncConversationsFullStore,
  syncConversationsIncremental,
  syncMyActivitiesFirstPage,
  syncNoticeDetail,
  syncNoticesFirstPage,
  syncActivityDetail,
  type ConversationMessagesSyncResult,
  type ConversationSyncResult,
  type LocalSyncApi,
  type OlderMessagesResult,
} from "./sync";
import type { MyActivitiesFilter } from "./keys";
import { prepareLocalStore } from "./repository";

/** Directory under `process.dataDir` holding per-user SQLite files. */
export const LOCAL_STORE_DIR_NAME = "gomate-local";

/** One opened local partition; `destroy` removes its database/files. */
export interface LocalStoreHandle {
  readonly store: LocalStore;
  destroy(): Promise<void>;
}

/** Platform storage provider (native SQLite in PR2, IndexedDB/memory later). */
export interface LocalStoreHost {
  open(userId: string): Promise<LocalStoreHandle>;
}

export function localStoreDirectory(dataDir: string): string {
  const trimmed = dataDir.replace(/[\\/]+$/, "");
  const separator = trimmed.includes("\\") ? "\\" : "/";
  return `${trimmed}${separator}${LOCAL_STORE_DIR_NAME}`;
}

export function createNativeLocalStoreHost(db: LocalDbModule, dataDir: string): LocalStoreHost {
  const dir = localStoreDirectory(dataDir);
  return {
    async open(userId: string): Promise<LocalStoreHandle> {
      const store = await createNativeLocalStore(db, { dir, userId });
      return {
        store,
        async destroy(): Promise<void> {
          await db.destroy();
        },
      };
    },
  };
}

/**
 * In-memory host for tests (and the fallback adapter's reference behaviour):
 * every open gets a fresh empty partition so no state outlives a test user.
 */
export function createMemoryLocalStoreHost(): LocalStoreHost {
  return {
    async open(): Promise<LocalStoreHandle> {
      const store = createMemoryStore();
      let destroyed = false;
      return {
        store,
        async destroy(): Promise<void> {
          if (destroyed) return;
          destroyed = true;
          await store.clear();
        },
      };
    },
  };
}

/** The API surface the client uses: sync queries plus outbox sends. */
export interface LocalClientApi extends LocalSyncApi, OutboxApi {}

export interface LocalStoreClientOptions {
  now?: () => number;
  /** Called when outbox rows or cached conversations/messages may have changed. */
  onChange?: () => void;
  /** Called after one queued item was accepted by the server and stored. */
  onSent?: (item: OutboxItem, message: Message) => void;
}

export interface NoticeListResult {
  items: Notice[];
  unreadCount: number;
  nextCursor: string | null;
}

export interface MyActivitiesPageResult {
  items: ActivityDetail[];
  nextCursor: string | null;
}

export class LocalStoreClient {
  readonly repo: LocalRepository;
  readonly outbox: Outbox;
  private readonly now: () => number;
  private readonly onChange: (() => void) | null;
  private readonly onSent: ((item: OutboxItem, message: Message) => void) | null;
  private paused = false;
  private online = true;
  private destroyed = false;
  private inFlight: Promise<OutboxFlushResult | null> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;

  static async create(
    handle: LocalStoreHandle,
    api: LocalClientApi,
    options: LocalStoreClientOptions = {},
  ): Promise<LocalStoreClient> {
    await prepareLocalStore(handle.store);
    const client = new LocalStoreClient(handle, api, options);
    await client.outbox.recover();
    return client;
  }

  private constructor(
    private readonly handle: LocalStoreHandle,
    private readonly api: LocalClientApi,
    options: LocalStoreClientOptions,
  ) {
    this.now = options.now ?? (() => Date.now());
    this.onChange = options.onChange ?? null;
    this.onSent = options.onSent ?? null;
    this.repo = new LocalRepository(handle.store);
    const outboxOptions: {
      now: () => number;
      onSent?: (item: OutboxItem, message: Message) => void;
    } = { now: this.now };
    if (this.onSent !== null) {
      const notify = this.onSent;
      outboxOptions.onSent = (item, message) => notify(item, message);
    }
    this.outbox = new Outbox(this.repo, api, outboxOptions);
  }

  // ---- lifecycle ----------------------------------------------------------

  /** Stops timers and prevents new flushes; an in-flight flush finishes. */
  pause(): void {
    this.paused = true;
    this.clearTimer();
  }

  resume(): void {
    if (this.destroyed) return;
    this.paused = false;
    if (this.online) void this.flush();
  }

  setOnline(online: boolean): void {
    if (this.online === online) return;
    this.online = online;
    if (!online) {
      this.clearTimer();
      return;
    }
    if (!this.paused) void this.flush();
  }

  /** Pauses, waits for an in-flight flush, then deletes the partition. */
  async destroy(): Promise<void> {
    if (this.destroyed) return;
    this.pause();
    this.destroyed = true;
    const active = this.inFlight;
    if (active !== null) {
      try {
        await active;
      } catch {
        // The failed attempt already marked its item transient.
      }
    }
    await this.handle.destroy();
  }

  // ---- outbox -------------------------------------------------------------

  listOutbox(): Promise<OutboxItem[]> {
    return this.repo.listOutbox();
  }

  async enqueueMessage(input: {
    conversation_id: string;
    body: string;
    context_activity_id?: string | null;
  }): Promise<OutboxItem> {
    const item = await this.outbox.enqueueMessage(input);
    this.notify();
    if (!this.paused && this.online) void this.flush();
    return item;
  }

  async enqueueAskHost(input: { activity_id: string; body: string }): Promise<OutboxItem> {
    const item = await this.outbox.enqueueAskHost(input);
    this.notify();
    if (!this.paused && this.online) void this.flush();
    return item;
  }

  async retryOutboxItem(opKey: string): Promise<boolean> {
    const retried = await this.outbox.retry(opKey);
    if (retried) {
      this.notify();
      if (!this.paused && this.online) void this.flush();
    }
    return retried;
  }

  async replaceOutboxOpKey(opKey: string): Promise<OutboxItem | null> {
    const item = await this.outbox.replaceOpKey(opKey);
    if (item !== null) {
      this.notify();
      if (!this.paused && this.online) void this.flush();
    }
    return item;
  }

  async discardOutboxItem(opKey: string): Promise<boolean> {
    const discarded = await this.outbox.discard(opKey);
    if (discarded) this.notify();
    return discarded;
  }

  flush(): Promise<OutboxFlushResult | null> {
    if (this.paused || this.destroyed || !this.online) return Promise.resolve(null);
    if (this.inFlight !== null) return this.inFlight;
    this.clearTimer();
    const run = (async (): Promise<OutboxFlushResult | null> => {
      try {
        const result = await this.outbox.flush();
        if (!this.destroyed) {
          this.notify();
          await this.scheduleNext();
        }
        return result;
      } catch {
        return null;
      } finally {
        this.inFlight = null;
      }
    })();
    this.inFlight = run;
    return run;
  }

  private notify(): void {
    if (this.destroyed) return;
    try {
      this.onChange?.();
    } catch {
      // UI refresh failures must not break the queue state machine.
    }
  }

  private clearTimer(): void {
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  private async scheduleNext(): Promise<void> {
    if (this.paused || this.destroyed || !this.online) return;
    let next: number | null = null;
    try {
      next = await this.outbox.nextAttemptAt();
    } catch {
      return;
    }
    if (next === null || this.paused || this.destroyed || !this.online) return;
    const delay = Math.max(50, next - this.now());
    this.clearTimer();
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (!this.paused && !this.destroyed && this.online) void this.flush();
    }, delay);
  }

  // ---- cached reads -------------------------------------------------------

  listCachedConversations(): Promise<Conversation[]> {
    return this.repo.listConversations();
  }

  getCachedConversation(id: string): Promise<Conversation | null> {
    return this.repo.getConversation(id);
  }

  listCachedMessages(conversationId: string): Promise<Message[]> {
    return this.repo.listMessages(conversationId);
  }

  listCachedNotices(): Promise<Notice[]> {
    return this.repo.listNotices();
  }

  getCachedNotice(id: string): Promise<Notice | null> {
    return this.repo.getNotice(id);
  }

  async getCachedNoticesUnreadCount(): Promise<number> {
    return (await this.repo.getNoticesSync())?.unread_count ?? 0;
  }

  setCachedNoticesUnreadCount(unreadCount: number): Promise<void> {
    return this.repo.saveNoticesSync({ unread_count: unreadCount });
  }

  listCachedMyActivities(filter: MyActivitiesFilter): Promise<ActivityDetail[]> {
    return this.repo.listMyActivities(filter);
  }

  getCachedActivity(id: string): Promise<ActivityDetail | null> {
    return this.repo.getActivity(id);
  }

  // ---- sync ---------------------------------------------------------------

  syncConversations(): Promise<ConversationSyncResult> {
    return syncConversationsIncremental(this.repo, this.api);
  }

  /** Complete snapshot refresh: prunes conversations missing from the server list. */
  syncConversationsFull(): Promise<ConversationSyncResult> {
    return syncConversationsFullStore(this.repo, this.api);
  }

  syncMessages(conversationId: string): Promise<ConversationMessagesSyncResult> {
    return syncConversationMessages(this.repo, this.api, conversationId);
  }

  fetchOlderMessages(conversationId: string, before: string | null): Promise<OlderMessagesResult> {
    return fetchOlderFromStore(this.repo, this.api, conversationId, before);
  }

  syncNotices(): Promise<NoticeListResult> {
    return syncNoticesFirstPage(this.repo, this.api);
  }

  async listMoreNotices(cursor: string | null): Promise<NoticeListResult> {
    const page = await this.api.listNotices({ cursor, limit: NOTICE_SYNC_PAGE_LIMIT });
    await this.repo.mergeNotices(page.items);
    await this.repo.saveNoticesSync({ unread_count: page.unread_count });
    return {
      items: await this.repo.listNotices(),
      unreadCount: page.unread_count,
      nextCursor: page.next_cursor,
    };
  }

  syncNotice(id: string): Promise<Notice> {
    return syncNoticeDetail(this.repo, this.api, id);
  }

  applyNoticeRead(id: string, readAt: string): Promise<void> {
    return this.repo.applyNoticeRead(id, readAt);
  }

  markAllNoticesRead(readAt: string): Promise<void> {
    return this.repo.markAllNoticesRead(readAt);
  }

  async syncMyActivities(
    filter: MyActivitiesFilter,
    limit?: number,
  ): Promise<MyActivitiesPageResult> {
    const params: {
      role: MyActivitiesFilter["role"];
      when: MyActivitiesFilter["when"];
      limit?: number;
    } = {
      role: filter.role,
      when: filter.when,
    };
    if (limit !== undefined) params.limit = limit;
    const result = await syncMyActivitiesFirstPage(this.repo, this.api, params);
    return { items: result.items, nextCursor: result.nextCursor };
  }

  async appendMyActivitiesPage(
    filter: MyActivitiesFilter,
    cursor: string | null,
    limit?: number,
  ): Promise<MyActivitiesPageResult> {
    const page = await this.api.listMyActivities({
      role: filter.role === "all" ? null : filter.role,
      when: filter.when === "all" ? null : filter.when,
      cursor,
      ...(limit === undefined ? {} : { limit }),
    });
    await this.repo.appendMyActivities(filter, page.items);
    return { items: await this.repo.listMyActivities(filter), nextCursor: page.next_cursor };
  }

  cacheActivity(detail: ActivityDetail): Promise<void> {
    return this.repo.putActivity(detail);
  }

  syncActivity(id: string): Promise<ActivityDetail> {
    return syncActivityDetail(this.repo, this.api, id);
  }

  cacheConversation(conversation: Conversation): Promise<void> {
    return this.repo.applyConversation(conversation);
  }

  removeCachedConversation(conversationId: string): Promise<void> {
    return this.repo.removeConversation(conversationId);
  }

  /** Drops every cached conversation and messages of an activity the user left. */
  removeCachedConversationsForActivity(activityId: string): Promise<string[]> {
    return this.repo.removeConversationsForActivity(activityId);
  }
}
