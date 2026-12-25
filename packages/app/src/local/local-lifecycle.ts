/**
 * Local-first app lifecycle (task #82): the local store open/close/destroy
 * controller plus the cache-first read and send-queue flows shared by every
 * host. The UI keeps its signals and binds them through the view interfaces
 * below; this module owns the ordering, retries, offline/online transitions
 * and cache fallbacks.
 */

import { ApiError } from "@gomate/api-client";
import {
  askHost,
  getActivity,
  getConversation,
  getNotice,
  listConversations,
  listMessages,
  listMyActivities,
  listNotices,
  sendMessage,
} from "../app/api";
import {
  CITIES_CACHE_KEY,
  decodeCityCacheItem,
  decodeTagCacheItem,
  readLocalCache,
  refreshLocalCache,
  TAGS_CACHE_KEY,
  writeLocalCache,
} from "./local-cache";
import {
  LocalStoreClient,
  MESSAGE_RECENT_LIMIT,
  type LocalClientApi,
  type LocalStoreHandle,
  type LocalStoreHost,
  type MyActivitiesFilter,
  type OutboxItem,
} from "../local-store";
import { PHASE2_COPY, errorMessage } from "../core/messages";
import type { PreferenceStorage } from "../core/preferences";
import type { Route } from "../navigation/routes";
import type {
  ActivityDetail,
  ActivityMember,
  City,
  Conversation,
  Message,
  Notice,
  Tag,
  Unread,
} from "../core/types";

/** The API surface the local cache/outbox uses (same functions as online paths). */
export const LOCAL_API: LocalClientApi = {
  listConversations: (params) => listConversations(params ?? {}),
  getConversation: (id) => getConversation(id),
  listMessages: (conversationId, params) => listMessages(conversationId, params ?? {}),
  listNotices: (params) => listNotices(params ?? {}),
  getNotice: (id) => getNotice(id),
  listMyActivities: (params) => listMyActivities(params ?? {}),
  getActivity: (id) => getActivity(id),
  sendMessage: (conversationId, input) => sendMessage(conversationId, input),
  askHost: (activityId, opKey, body) => askHost(activityId, opKey, body),
};

/** Structural subset of an NSH signal so this module stays framework-free. */
export interface StateSignal<T> {
  (): T;
  set(value: T): void;
}

export interface LocalOutboxView {
  route: () => Route;
  conversation: StateSignal<Conversation | null>;
  messages: StateSignal<Message[]>;
  conversations: StateSignal<Conversation[]>;
  ensureDirectContext: (conv: Conversation, items: Message[]) => void;
}

export interface LocalLifecycleOptions {
  host: LocalStoreHost | null;
  now?: () => number;
  networkOnline?: () => boolean;
  /** Overrides the API surface for tests. */
  api?: LocalClientApi;
  /** Receives the latest outbox snapshot (empty after release). */
  onOutboxItems: (items: OutboxItem[]) => void;
  /** Called after a queued item was accepted by the server and stored. */
  onSent?: (item: OutboxItem, message: Message) => void;
  /** Cached conversations/messages refreshed after an outbox/cache change. */
  outboxView?: LocalOutboxView;
  /** Runs UI-facing callbacks outside reactive tracking (e.g. nsh `untracked`). */
  untracked?: <T>(fn: () => T) => T;
}

type SignOutDialog = { kind: "signout" } | { kind: "signout_unsent"; count: number };

function localErrorText(error: unknown): string {
  return error instanceof ApiError ? errorMessage(error.code) : "网络异常，请稍后重试";
}

/**
 * Owns the local store partition for the signed-in user: lazy open, stale
 * open races, disable on failure, outbox refresh/retry, and release/destroy
 * (including pausing sends before the session is dropped on sign-out or 401).
 */
export class LocalLifecycle {
  private readonly host: LocalStoreHost | null;
  private readonly now: () => number;
  private readonly networkOnline: () => boolean;
  private readonly api: LocalClientApi;
  private readonly options: LocalLifecycleOptions;
  private client: LocalStoreClient | null = null;
  private clientUserId: string | null = null;
  private openSeq = 0;
  private openPromise: Promise<LocalStoreClient | null> | null = null;
  private openPromiseUserId: string | null = null;
  private disabledUserId: string | null = null;

  constructor(options: LocalLifecycleOptions) {
    this.options = options;
    this.host = options.host;
    this.now = options.now ?? (() => Date.now());
    this.networkOnline = options.networkOnline ?? (() => true);
    this.api = options.api ?? LOCAL_API;
  }

  current(): LocalStoreClient | null {
    return this.client;
  }

  isCurrent(client: LocalStoreClient): boolean {
    return this.client === client;
  }

  /** Client for the signed-in user, opening the partition lazily when needed. */
  forSession(userId: string | null): Promise<LocalStoreClient | null> {
    if (this.host === null || userId === null) return Promise.resolve(null);
    return this.ensure(userId);
  }

  ensure(userId: string): Promise<LocalStoreClient | null> {
    const host = this.host;
    if (host === null) return Promise.resolve(null);
    if (this.client !== null && this.clientUserId === userId) return Promise.resolve(this.client);
    if (this.disabledUserId === userId) return Promise.resolve(null);
    if (this.openPromise !== null && this.openPromiseUserId === userId) return this.openPromise;
    const promise = this.openLocalClient(host, userId);
    this.openPromise = promise;
    this.openPromiseUserId = userId;
    void promise.finally(() => {
      if (this.openPromise === promise) {
        this.openPromise = null;
        this.openPromiseUserId = null;
      }
    });
    return promise;
  }

  private async openLocalClient(
    host: LocalStoreHost,
    userId: string,
  ): Promise<LocalStoreClient | null> {
    if (this.client !== null || this.clientUserId !== null) await this.release();
    const seq = ++this.openSeq;
    let handle: LocalStoreHandle | null = null;
    try {
      handle = await host.open(userId);
      if (seq !== this.openSeq) {
        await handle.destroy().catch(() => undefined);
        return null;
      }
      let client: LocalStoreClient | null = null;
      client = await LocalStoreClient.create(handle, this.api, {
        now: this.now,
        onChange: () => {
          if (this.client === client && client !== null) {
            this.runUntracked(() => {
              void this.handleOutboxChanged(client!);
            });
          }
        },
        onSent: (item, message) => {
          if (this.client !== client) return;
          this.runUntracked(() => {
            this.options.onSent?.(item, message);
          });
        },
      });
      handle = null;
      if (seq !== this.openSeq) {
        await client.destroy().catch(() => undefined);
        return null;
      }
      this.client = client;
      this.clientUserId = userId;
      await this.refreshOutbox(client);
      if (this.client !== client) return null;
      client.setOnline(this.networkOnline());
      void client.flush();
      return client;
    } catch {
      if (handle !== null) await handle.destroy().catch(() => undefined);
      if (seq === this.openSeq) this.disabledUserId = userId;
      return null;
    }
  }

  release(): Promise<void> {
    this.openSeq++;
    this.openPromise = null;
    this.openPromiseUserId = null;
    const client = this.client;
    this.client = null;
    this.clientUserId = null;
    this.disabledUserId = null;
    this.options.onOutboxItems([]);
    if (client === null) return Promise.resolve();
    client.pause();
    return client.destroy().catch(() => undefined);
  }

  /** Pauses the current client before sign-out and returns it for resume on failure. */
  pauseCurrent(): LocalStoreClient | null {
    const client = this.client;
    if (client !== null) client.pause();
    return client;
  }

  resumeIfCurrent(client: LocalStoreClient | null): void {
    if (client !== null && this.client === client) client.resume();
  }

  async pendingSignOutCount(): Promise<number | null> {
    const client = this.client;
    if (client === null) return 0;
    try {
      const items = await client.listOutbox();
      if (this.client !== client) return null;
      this.options.onOutboxItems(items);
      return items.filter(
        (item) =>
          (item.state === "pending" || item.state === "sending" || item.state === "failed") &&
          item.error_code !== "conversation_gone",
      ).length;
    } catch {
      return this.client === client ? 0 : null;
    }
  }

  /** Async wrapper around `unsignedCount` that maps directly to the sign-out dialog. */
  async signOutDialog(): Promise<SignOutDialog | null> {
    const count = await this.pendingSignOutCount();
    if (count === null) return null;
    return count > 0 ? { kind: "signout_unsent", count } : { kind: "signout" };
  }

  async refreshOutbox(client: LocalStoreClient): Promise<void> {
    if (this.client !== client) return;
    try {
      const items = await client.listOutbox();
      if (this.client === client) this.options.onOutboxItems(items);
    } catch {
      // Keep the last outbox snapshot.
    }
  }

  private async handleOutboxChanged(client: LocalStoreClient): Promise<void> {
    await this.refreshOutbox(client);
    if (this.client !== client) return;
    const view = this.options.outboxView;
    if (view === undefined) return;
    const cur = view.route();
    if (cur.name === "conversation" && view.conversation()?.id === cur.id) {
      try {
        const cachedConv = await client.getCachedConversation(cur.id);
        const cachedMsgs = await client.listCachedMessages(cur.id);
        if (this.client !== client) return;
        if (view.conversation()?.id !== cur.id) return;
        if (cachedConv !== null) view.conversation.set(cachedConv);
        view.messages.set(cachedMsgs);
        if (cachedConv !== null) view.ensureDirectContext(cachedConv, cachedMsgs);
      } catch {
        // Keep the current messages; the next sync will reconcile.
      }
    }
    if (
      cur.name === "messages" ||
      cur.name === "conversation" ||
      cur.name === "notices" ||
      cur.name === "notice"
    ) {
      try {
        const cachedConvs = await client.listCachedConversations();
        if (this.client !== client) return;
        const name = view.route().name;
        if (
          name !== "messages" &&
          name !== "conversation" &&
          name !== "notices" &&
          name !== "notice"
        ) {
          return;
        }
        if (cachedConvs.length > 0 || view.conversations().length === 0) {
          view.conversations.set(cachedConvs);
        }
      } catch {
        // Keep the current conversation list.
      }
    }
  }

  async removeActivityConversations(
    userId: string | null,
    activityId: string,
    onRemoved: (removed: string[]) => void,
  ): Promise<void> {
    const client = await this.forSession(userId);
    if (client === null) return;
    try {
      const removed = await client.removeCachedConversationsForActivity(activityId);
      if (this.client !== client) return;
      await this.refreshOutbox(client);
      if (this.client !== client || removed.length === 0) return;
      onRemoved(removed);
    } catch {
      // Leaving the activity still succeeds if local cleanup fails.
    }
  }

  /** Applies the connectivity state and drains the queue when the app is active online. */
  applyOnline(
    online: boolean,
    hasSession: () => boolean,
    onDrain: (client: LocalStoreClient) => void,
  ): void {
    const client = this.client;
    if (client === null) return;
    client.setOnline(online);
    if (online && hasSession()) {
      this.runUntracked(() => onDrain(client));
    }
  }

  flushForeground(): void {
    const client = this.client;
    if (client !== null) void client.flush();
  }

  private async enqueueOrRetry(
    client: LocalStoreClient,
    match: (item: OutboxItem) => boolean,
    enqueue: () => Promise<unknown>,
  ): Promise<void> {
    const items = await client.listOutbox();
    const failed = items.find(match);
    if (failed !== undefined) {
      if (failed.error_code === "op_key_conflict") {
        await client.replaceOutboxOpKey(failed.op_key);
      } else {
        await client.retryOutboxItem(failed.op_key);
      }
    } else {
      await enqueue();
    }
  }

  async submitMessage(
    client: LocalStoreClient,
    conversationId: string,
    body: string,
    onQueued: () => void,
  ): Promise<void> {
    await this.enqueueOrRetry(
      client,
      (item) =>
        item.kind === "message" &&
        item.conversation_id === conversationId &&
        item.body === body &&
        item.state === "failed",
      () =>
        client.enqueueMessage({
          conversation_id: conversationId,
          body,
          context_activity_id: null,
        }),
    );
    onQueued();
    await this.refreshOutbox(client);
  }

  async submitAskHost(
    client: LocalStoreClient,
    activityId: string,
    body: string,
    onQueued: () => void,
  ): Promise<void> {
    await this.enqueueOrRetry(
      client,
      (item) =>
        item.kind === "ask_host" &&
        item.activity_id === activityId &&
        item.body === body &&
        item.state === "failed",
      () => client.enqueueAskHost({ activity_id: activityId, body }),
    );
    onQueued();
    await this.refreshOutbox(client);
  }

  async retryOutbox(item: OutboxItem): Promise<void> {
    const client = this.client;
    if (client === null) return;
    if (item.error_code === "op_key_conflict") {
      await client.replaceOutboxOpKey(item.op_key);
    } else {
      await client.retryOutboxItem(item.op_key);
    }
    await this.refreshOutbox(client);
  }

  async discardOutbox(item: OutboxItem): Promise<void> {
    const client = this.client;
    if (client === null) return;
    await client.discardOutboxItem(item.op_key);
    await this.refreshOutbox(client);
  }

  /** Writes a read marker back into the local conversation cache. */
  cacheReadConversation(known: Conversation, readId: string, unreadCount: number): void {
    const client = this.client;
    if (client === null) return;
    const updated: Conversation = {
      ...known,
      last_read_message_id: readId,
      unread_count: unreadCount,
      first_unread_message_id: unreadCount > 0 ? known.first_unread_message_id : null,
    };
    void client.cacheConversation(updated).catch(() => undefined);
  }

  /** Removes a cached conversation (gone/access lost) and refreshes the outbox snapshot. */
  forgetConversation(id: string): void {
    const client = this.client;
    if (client === null) return;
    void client
      .removeCachedConversation(id)
      .then(() => this.refreshOutbox(client))
      .catch(() => undefined);
  }

  async cacheNoticeRead(
    client: LocalStoreClient | null,
    id: string,
    readAt: string,
    remaining: () => number,
  ): Promise<void> {
    if (client === null || !this.isCurrent(client)) return;
    try {
      await client.applyNoticeRead(id, readAt);
      await client.setCachedNoticesUnreadCount(remaining());
    } catch {
      // Cache write failures leave the next sync to reconcile.
    }
  }

  async cacheAllNoticesRead(client: LocalStoreClient | null, now: string): Promise<void> {
    if (client === null || !this.isCurrent(client)) return;
    try {
      await client.markAllNoticesRead(now);
      await client.setCachedNoticesUnreadCount(0);
    } catch {
      // Cache write failures leave the next sync to reconcile.
    }
  }

  private runUntracked<T>(fn: () => T): T {
    const run = this.options.untracked;
    return run === undefined ? fn() : run(fn);
  }
}

// ---- Activity cache-first reads ------------------------------------------

export interface ActivityLocalView {
  cache: Record<string, ActivityDetail>;
  shown: () => boolean;
  detail: StateSignal<ActivityDetail | null>;
  loading: StateSignal<boolean>;
  loadError: StateSignal<string | null>;
  members: StateSignal<ActivityMember[]>;
  membersError: StateSignal<string | null>;
  membersLoading: StateSignal<boolean>;
  loadMembers: (id: string) => void;
}

export async function loadActivityWithLocal(
  client: LocalStoreClient | null,
  id: string,
  view: ActivityLocalView,
): Promise<void> {
  const resetMembers = (): void => {
    view.members.set([]);
    view.membersError.set(null);
    view.membersLoading.set(false);
  };
  const applyMembers = (activity: ActivityDetail): void => {
    if (activity.viewer?.can_view_members === true) {
      view.loadMembers(id);
    } else {
      resetMembers();
    }
  };
  if (client === null) {
    try {
      const next = await getActivity(id);
      view.cache[id] = next;
      if (!view.shown()) return;
      view.detail.set(next);
      applyMembers(next);
    } catch (error) {
      if (!view.shown()) return;
      view.loadError.set(localErrorText(error));
      view.detail.set(null);
      resetMembers();
    } finally {
      if (view.shown()) view.loading.set(false);
    }
    return;
  }
  let cached: ActivityDetail | null = null;
  try {
    cached = await client.getCachedActivity(id);
  } catch {
    cached = null;
  }
  if (!view.shown()) return;
  if (cached !== null) {
    view.cache[id] = cached;
    view.detail.set(cached);
    view.loading.set(false);
    applyMembers(cached);
  }
  try {
    const next = await client.syncActivity(id);
    view.cache[id] = next;
    if (!view.shown()) return;
    view.detail.set(next);
    applyMembers(next);
  } catch (error) {
    if (!view.shown()) return;
    if (cached === null) {
      view.loadError.set(localErrorText(error));
      view.detail.set(null);
      resetMembers();
    }
  } finally {
    if (view.shown()) view.loading.set(false);
  }
}

// ---- Trips cache-first reads ---------------------------------------------

export interface TripsFlowView {
  filter: MyActivitiesFilter;
  when: "upcoming" | "past";
  role: "joined" | "hosted" | null;
  reset: boolean;
  cursor: string | null;
  pageLimit: number;
  isCurrent: () => boolean;
  /** Finally-block guard: the request sequence only, even after leaving the page. */
  isSeqCurrent: () => boolean;
  items: StateSignal<ActivityDetail[]>;
  cursorState: StateSignal<string | null>;
  loading: StateSignal<boolean>;
  loadingMore: StateSignal<boolean>;
  error: StateSignal<string | null>;
  onUnauthenticated: () => void;
}

export async function loadTripsFlow(
  client: LocalStoreClient | null,
  view: TripsFlowView,
): Promise<void> {
  if (client === null) {
    try {
      const page = await listMyActivities({
        when: view.when,
        role: view.role,
        cursor: view.reset ? null : view.cursor,
        limit: view.pageLimit,
      });
      if (!view.isCurrent()) return;
      if (view.reset) {
        view.items.set(page.items);
      } else {
        const seen = new Set(view.items().map((item) => item.id));
        view.items.set([...view.items(), ...page.items.filter((item) => !seen.has(item.id))]);
      }
      view.cursorState.set(page.next_cursor);
    } catch (error) {
      if (!view.isCurrent()) return;
      if (error instanceof ApiError && error.code === "unauthenticated") {
        view.onUnauthenticated();
        return;
      }
      view.error.set(localErrorText(error));
    } finally {
      if (view.isSeqCurrent()) {
        view.loading.set(false);
        view.loadingMore.set(false);
      }
    }
    return;
  }
  if (view.reset) {
    try {
      const cached = await client.listCachedMyActivities(view.filter);
      if (!view.isCurrent()) return;
      if (cached.length > 0) {
        view.items.set(cached);
        view.loading.set(false);
      }
    } catch {
      // No usable cache; the network request below is the fallback.
    }
  }
  try {
    const result = view.reset
      ? await client.syncMyActivities(view.filter, view.pageLimit)
      : await client.appendMyActivitiesPage(view.filter, view.cursor, view.pageLimit);
    if (!view.isCurrent()) return;
    view.items.set(result.items);
    view.cursorState.set(result.nextCursor);
  } catch (error) {
    if (!view.isCurrent()) return;
    if (error instanceof ApiError && error.code === "unauthenticated") {
      view.onUnauthenticated();
      return;
    }
    if (!view.reset || view.items().length === 0) view.error.set(localErrorText(error));
  } finally {
    if (view.isSeqCurrent()) {
      view.loading.set(false);
      view.loadingMore.set(false);
    }
  }
}

// ---- Conversations cache-first reads -------------------------------------

export interface ConversationsLocalView {
  route: () => Route;
  items: StateSignal<Conversation[]>;
  cursor: StateSignal<string | null>;
  loading: StateSignal<boolean>;
  loadingMore: StateSignal<boolean>;
  error: StateSignal<string | null>;
  isCurrent: () => boolean;
}

export async function loadConversationsWithLocal(
  client: LocalStoreClient,
  view: ConversationsLocalView,
): Promise<void> {
  let cached: Conversation[] = [];
  try {
    cached = await client.listCachedConversations();
  } catch {
    cached = [];
  }
  if (!view.isCurrent()) return;
  if (cached.length > 0) {
    view.items.set(cached);
    view.loading.set(false);
  }
  try {
    const result = await client.syncConversationsFull();
    if (!view.isCurrent()) return;
    view.items.set(result.items);
    view.cursor.set(null);
    view.loading.set(false);
  } catch (error) {
    if (!view.isCurrent()) return;
    view.loading.set(false);
    if (cached.length === 0) view.error.set(localErrorText(error));
  }
}

export async function refreshConversationsQuietWithLocal(
  client: LocalStoreClient,
  view: Pick<ConversationsLocalView, "route" | "items" | "cursor" | "isCurrent">,
): Promise<void> {
  const result = await client.syncConversations();
  if (!view.isCurrent()) return;
  const name = view.route().name;
  if (name !== "messages" && name !== "conversation" && name !== "notices" && name !== "notice") {
    return;
  }
  view.items.set(result.items);
  view.cursor.set(null);
}

export async function refreshConversationsFullWithLocal(
  client: LocalStoreClient,
  view: Pick<ConversationsLocalView, "route" | "items" | "cursor"> & {
    isCurrent: () => boolean;
    isClientCurrent: () => boolean;
    markConversationGone: (id: string) => void;
    refreshOutbox: (client: LocalStoreClient) => Promise<void>;
  },
): Promise<void> {
  try {
    const result = await client.syncConversationsFull();
    if (!view.isCurrent()) return;
    const name = view.route().name;
    if (name === "messages" || name === "conversation" || name === "notices" || name === "notice") {
      view.items.set(result.items);
      view.cursor.set(null);
    }
    if (!result.pruned) return;
    await view.refreshOutbox(client);
    if (!view.isClientCurrent()) return;
    const cur = view.route();
    if (cur.name === "conversation" && !result.items.some((item) => item.id === cur.id)) {
      view.markConversationGone(cur.id);
    }
  } catch {
    // Foreground full refresh keeps the last good list.
  }
}

export interface ConversationLocalView {
  route: () => Route;
  conversation: StateSignal<Conversation | null>;
  messages: StateSignal<Message[]>;
  conversationLoading: StateSignal<boolean>;
  conversationError: StateSignal<string | null>;
  conversationAccessLost: StateSignal<boolean>;
  messagesLoading: StateSignal<boolean>;
  messagesLoadingOlder: StateSignal<boolean>;
  messagesError: StateSignal<string | null>;
  messagesCursor: StateSignal<string | null>;
  ensureDirectContext: (conv: Conversation, items: Message[]) => void;
  advanceRead: (conv: Conversation, lastMessageId: string) => void;
  markConversationGone: (id: string) => void;
  handleConversationError: (id: string, error: unknown) => void;
  onUnauthenticated: (id: string) => void;
}

async function localOlderCursor(
  client: LocalStoreClient,
  conversationId: string,
  items: Message[],
): Promise<string | null> {
  const first = items[0];
  if (first === undefined) return null;
  try {
    const older = await client.repo.listMessages(conversationId, {
      before: first.id,
      limit: 1,
    });
    if (older.length > 0) return first.id;
  } catch {
    // Treat the cursor as unknown and let the server answer on demand.
  }
  return items.length >= MESSAGE_RECENT_LIMIT ? first.id : null;
}

export async function loadConversationWithLocal(
  client: LocalStoreClient,
  id: string,
  view: ConversationLocalView,
  isConversationCurrent: () => boolean,
  isMessageCurrent: () => boolean,
): Promise<void> {
  let cachedConv: Conversation | null = null;
  let cachedMsgs: Message[] = [];
  try {
    cachedConv = await client.getCachedConversation(id);
    cachedMsgs = cachedConv === null ? [] : await client.listCachedMessages(id);
  } catch {
    cachedConv = null;
    cachedMsgs = [];
  }
  if (!isConversationCurrent()) return;
  if (cachedConv !== null && isMessageCurrent()) {
    view.conversation.set(cachedConv);
    view.conversationLoading.set(false);
    view.messages.set(cachedMsgs);
    if (cachedMsgs.length > 0) {
      view.ensureDirectContext(cachedConv, cachedMsgs);
      const latest = cachedMsgs[cachedMsgs.length - 1]!;
      view.advanceRead(cachedConv, latest.id);
    }
    const cursor = await localOlderCursor(client, id, cachedMsgs);
    if (isConversationCurrent() && isMessageCurrent()) view.messagesCursor.set(cursor);
  }
  if (!isConversationCurrent() || !isMessageCurrent()) return;
  try {
    const result = await client.syncMessages(id);
    if (!isConversationCurrent() || !isMessageCurrent()) return;
    view.conversation.set(result.conversation);
    view.conversationError.set(null);
    view.conversationAccessLost.set(false);
    view.conversationLoading.set(false);
    view.messagesLoading.set(false);
    const all = await client.listCachedMessages(id);
    if (!isConversationCurrent() || !isMessageCurrent()) return;
    view.messages.set(all);
    view.ensureDirectContext(result.conversation, all);
    const latest = all.length > 0 ? all[all.length - 1]! : null;
    if (latest) view.advanceRead(result.conversation, latest.id);
    const cursor = await localOlderCursor(client, id, all);
    if (isConversationCurrent() && isMessageCurrent()) view.messagesCursor.set(cursor);
  } catch (error) {
    if (!isConversationCurrent() || !isMessageCurrent()) return;
    view.conversationLoading.set(false);
    view.messagesLoading.set(false);
    if (error instanceof ApiError && error.code === "unauthenticated") {
      view.onUnauthenticated(id);
      return;
    }
    if (error instanceof ApiError && (error.status === 404 || error.code === "not_found")) {
      view.markConversationGone(id);
      return;
    }
    // Offline with a cached conversation: keep reading it.
    if (cachedConv !== null) return;
    view.handleConversationError(id, error);
  }
}

export async function reloadConversationWithLocal(
  client: LocalStoreClient,
  id: string,
  view: ConversationLocalView,
  isConversationCurrent: () => boolean,
  isMessageCurrent: () => boolean,
): Promise<void> {
  try {
    const result = await client.syncMessages(id);
    if (!isConversationCurrent() || !isMessageCurrent()) return;
    view.conversation.set(result.conversation);
    view.conversationError.set(null);
    view.conversationAccessLost.set(false);
    const all = await client.listCachedMessages(id);
    if (!isConversationCurrent() || !isMessageCurrent()) return;
    view.messages.set(all);
    view.ensureDirectContext(result.conversation, all);
    const latest = all.length > 0 ? all[all.length - 1]! : null;
    if (latest) view.advanceRead(result.conversation, latest.id);
    const cursor = await localOlderCursor(client, id, all);
    if (isConversationCurrent() && isMessageCurrent()) view.messagesCursor.set(cursor);
  } catch (error) {
    if (!isConversationCurrent()) return;
    if (error instanceof ApiError && (error.status === 404 || error.code === "not_found")) {
      view.markConversationGone(id);
    } else {
      view.handleConversationError(id, error);
    }
  }
}

export async function loadOlderMessagesWithLocal(
  client: LocalStoreClient,
  conversationId: string,
  cursor: string,
  view: Pick<
    ConversationLocalView,
    | "messages"
    | "messagesCursor"
    | "messagesLoadingOlder"
    | "messagesError"
    | "markConversationGone"
  >,
  isCurrent: () => boolean,
): Promise<void> {
  try {
    const result = await client.fetchOlderMessages(conversationId, cursor);
    if (!isCurrent()) return;
    const seen = new Set(view.messages().map((item) => item.id));
    const fresh = result.items.filter((item) => !seen.has(item.id));
    const merged = [...fresh, ...view.messages()];
    view.messages.set(merged);
    view.messagesCursor.set(result.hasMore ? (merged[0]?.id ?? null) : null);
  } catch (error) {
    if (!isCurrent()) return;
    if (error instanceof ApiError && (error.status === 404 || error.code === "not_found")) {
      view.markConversationGone(conversationId);
    } else {
      view.messagesError.set(localErrorText(error));
    }
  } finally {
    if (isCurrent()) view.messagesLoadingOlder.set(false);
  }
}

export async function refreshConversationQuietWithLocal(
  client: LocalStoreClient,
  id: string,
  view: ConversationLocalView,
  isCurrent: () => boolean,
): Promise<void> {
  try {
    const result = await client.syncMessages(id);
    if (!isCurrent()) return;
    const cur = view.route();
    if (cur.name !== "conversation" || cur.id !== id) return;
    view.conversation.set(result.conversation);
    view.conversationError.set(null);
    const all = await client.listCachedMessages(id);
    if (!isCurrent()) return;
    const now = view.route();
    if (now.name !== "conversation" || now.id !== id) return;
    view.messages.set(all);
    view.ensureDirectContext(result.conversation, all);
    const latest = all.length > 0 ? all[all.length - 1]! : null;
    if (latest) view.advanceRead(result.conversation, latest.id);
    const cursor = await localOlderCursor(client, id, all);
    if (isCurrent()) view.messagesCursor.set(cursor);
  } catch (error) {
    if (!isCurrent()) return;
    if (error instanceof ApiError && (error.status === 404 || error.code === "not_found")) {
      if (view.route().name === "conversation") view.markConversationGone(id);
    }
  }
}

// ---- Notices cache-first reads -------------------------------------------

export interface NoticesLocalView {
  notices: StateSignal<Notice[]>;
  noticesCursor: StateSignal<string | null>;
  noticesLoading: StateSignal<boolean>;
  noticesLoadingMore: StateSignal<boolean>;
  noticesError: StateSignal<string | null>;
  noticesUnreadCount: StateSignal<number>;
  unread: StateSignal<Unread>;
}

function setUnreadNotices(view: NoticesLocalView, count: number): void {
  view.noticesUnreadCount.set(count);
  const currentUnread = view.unread();
  view.unread.set({
    ...currentUnread,
    notices: count,
    total: currentUnread.direct + currentUnread.activity_group + count,
  });
}

export async function loadNoticesWithLocal(
  client: LocalStoreClient,
  view: NoticesLocalView,
  isCurrent: () => boolean,
): Promise<void> {
  let cached: Notice[] = [];
  let cachedUnread = 0;
  try {
    cached = await client.listCachedNotices();
    cachedUnread = await client.getCachedNoticesUnreadCount();
  } catch {
    cached = [];
    cachedUnread = 0;
  }
  if (!isCurrent()) return;
  if (cached.length > 0) {
    view.notices.set(cached);
    setUnreadNotices(view, cachedUnread);
    view.noticesLoading.set(false);
  }
  try {
    const result = await client.syncNotices();
    if (!isCurrent()) return;
    view.notices.set(result.items);
    view.noticesCursor.set(result.nextCursor);
    setUnreadNotices(view, result.unreadCount);
  } catch (error) {
    if (!isCurrent()) return;
    if (cached.length === 0) view.noticesError.set(localErrorText(error));
  } finally {
    if (isCurrent()) view.noticesLoading.set(false);
  }
}

export async function loadMoreNoticesWithLocal(
  client: LocalStoreClient,
  cursor: string | null,
  view: NoticesLocalView,
  isCurrent: () => boolean,
): Promise<void> {
  try {
    const result = await client.listMoreNotices(cursor);
    if (!isCurrent()) return;
    view.notices.set(result.items);
    view.noticesCursor.set(result.nextCursor);
    setUnreadNotices(view, result.unreadCount);
  } catch (error) {
    if (isCurrent()) view.noticesError.set(localErrorText(error));
  } finally {
    if (isCurrent()) view.noticesLoadingMore.set(false);
  }
}

export async function refreshNoticesQuietWithLocal(
  client: LocalStoreClient,
  view: NoticesLocalView,
  isCurrent: () => boolean,
): Promise<void> {
  try {
    const result = await client.syncNotices();
    if (!isCurrent()) return;
    view.notices.set(result.items);
    if (view.noticesCursor() === null) view.noticesCursor.set(result.nextCursor);
    setUnreadNotices(view, result.unreadCount);
  } catch {
    // Foreground refresh keeps the last good notices.
  }
}

export interface NoticeDetailLocalView {
  noticeDetail: StateSignal<Notice | null>;
  noticeActivity: StateSignal<ActivityDetail | null>;
  noticeLoading: StateSignal<boolean>;
  noticeError: StateSignal<string | null>;
  markNoticeReadById: (item: Notice) => void;
  isCurrent: () => boolean;
  onUnauthenticated: () => void;
}

export async function loadNoticeWithLocal(
  client: LocalStoreClient | null,
  id: string,
  view: NoticeDetailLocalView,
): Promise<void> {
  if (client === null) {
    try {
      const item = await getNotice(id);
      if (!view.isCurrent()) return;
      view.noticeDetail.set(item);
      // The detail always reads the activity's current state; the notice never
      // grants access to a group or private content.
      void getActivity(item.activity.id)
        .then((activity) => {
          if (view.isCurrent()) view.noticeActivity.set(activity);
        })
        .catch(() => undefined);
      if (item.read_at === null) view.markNoticeReadById(item);
    } catch (error) {
      if (!view.isCurrent()) return;
      if (error instanceof ApiError && error.code === "unauthenticated") {
        view.onUnauthenticated();
        return;
      }
      view.noticeError.set(PHASE2_COPY.noticeReadFailure);
    } finally {
      if (view.isCurrent()) view.noticeLoading.set(false);
    }
    return;
  }
  let cached: Notice | null = null;
  try {
    cached = await client.getCachedNotice(id);
  } catch {
    cached = null;
  }
  if (!view.isCurrent()) return;
  if (cached !== null) {
    view.noticeDetail.set(cached);
    view.noticeLoading.set(false);
    try {
      const cachedActivity = await client.getCachedActivity(cached.activity.id);
      if (view.isCurrent() && cachedActivity !== null) view.noticeActivity.set(cachedActivity);
    } catch {
      // Activity snapshot stays absent.
    }
    if (cached.read_at === null) view.markNoticeReadById(cached);
  }
  try {
    const item = await client.syncNotice(id);
    if (!view.isCurrent()) return;
    view.noticeDetail.set(item);
    view.noticeError.set(null);
    void client
      .syncActivity(item.activity.id)
      .then((activity) => {
        if (view.isCurrent()) view.noticeActivity.set(activity);
      })
      .catch(() => undefined);
    if (item.read_at === null) view.markNoticeReadById(item);
  } catch (error) {
    if (!view.isCurrent()) return;
    if (error instanceof ApiError && error.code === "unauthenticated") {
      view.onUnauthenticated();
      return;
    }
    // Offline with a cached notice: keep reading it.
    if (cached === null) view.noticeError.set(PHASE2_COPY.noticeReadFailure);
  } finally {
    if (view.isCurrent()) view.noticeLoading.set(false);
  }
}

// ---- Ask-host cache-first reads ------------------------------------------

export interface AskHostLocalView {
  askActivity: StateSignal<ActivityDetail | null>;
  askActivityLoading: StateSignal<boolean>;
  askActivityError: StateSignal<string | null>;
  isCurrent: () => boolean;
  onUnauthenticated: () => void;
}

export async function loadAskHostWithLocal(
  client: LocalStoreClient | null,
  activityId: string,
  view: AskHostLocalView,
): Promise<void> {
  if (client === null) {
    try {
      const current = await getActivity(activityId);
      if (!view.isCurrent()) return;
      view.askActivity.set(current);
    } catch (error) {
      if (!view.isCurrent()) return;
      if (error instanceof ApiError && error.code === "unauthenticated") {
        view.onUnauthenticated();
        return;
      }
      view.askActivityError.set(localErrorText(error));
    } finally {
      if (view.isCurrent()) view.askActivityLoading.set(false);
    }
    return;
  }
  let cached: ActivityDetail | null = null;
  try {
    cached = await client.getCachedActivity(activityId);
  } catch {
    cached = null;
  }
  if (!view.isCurrent()) return;
  if (cached !== null) {
    view.askActivity.set(cached);
    view.askActivityLoading.set(false);
  }
  try {
    const current = await client.syncActivity(activityId);
    if (!view.isCurrent()) return;
    view.askActivity.set(current);
    view.askActivityError.set(null);
  } catch (error) {
    if (!view.isCurrent()) return;
    if (error instanceof ApiError && error.code === "unauthenticated") {
      view.onUnauthenticated();
      return;
    }
    if (cached === null) view.askActivityError.set(localErrorText(error));
  } finally {
    if (view.isCurrent()) view.askActivityLoading.set(false);
  }
}

// ---- Public catalog cache ------------------------------------------------

export interface CatalogCacheOptions {
  now: () => number;
  cities: StateSignal<City[]>;
  citiesLoaded: StateSignal<boolean>;
  citiesError: StateSignal<string | null>;
  tags: StateSignal<Tag[]>;
  tagsLoaded: StateSignal<boolean>;
  fetchCities: () => Promise<City[]>;
  fetchTags: () => Promise<Tag[]>;
  citiesFromCache: boolean;
  tagsFromCache: boolean;
  storage?: PreferenceStorage | null;
}

/**
 * Cache-first hydration for the public city/tag lists: immediately serves a
 * stale cached copy, refreshes in the background once per page entry, and
 * fills in from the network when no usable cache exists.
 */
export class CatalogCache {
  private citiesFromCache: boolean;
  private tagsFromCache: boolean;
  private citiesPromise: Promise<City[]> | null = null;
  private tagsPromise: Promise<void> | null = null;
  private citiesRefreshPromise: Promise<boolean> | null = null;
  private tagsRefreshPromise: Promise<boolean> | null = null;

  constructor(private readonly options: CatalogCacheOptions) {
    this.citiesFromCache = options.citiesFromCache;
    this.tagsFromCache = options.tagsFromCache;
  }

  private revalidateCities(): void {
    if (!this.citiesFromCache || this.citiesRefreshPromise !== null) return;
    this.citiesRefreshPromise = refreshLocalCache<City>({
      key: CITIES_CACHE_KEY,
      fetchItems: this.options.fetchCities,
      onRefresh: (items) => {
        this.options.cities.set(items);
        this.options.citiesLoaded.set(true);
        this.options.citiesError.set(null);
        this.citiesFromCache = false;
      },
      now: this.options.now(),
      storage: this.options.storage,
    })
      .catch(() => false)
      .finally(() => {
        this.citiesRefreshPromise = null;
      });
  }

  private revalidateTags(): void {
    if (!this.tagsFromCache || this.tagsRefreshPromise !== null) return;
    this.tagsRefreshPromise = refreshLocalCache<Tag>({
      key: TAGS_CACHE_KEY,
      fetchItems: this.options.fetchTags,
      onRefresh: (items) => {
        this.options.tags.set(items);
        this.options.tagsLoaded.set(true);
        this.tagsFromCache = false;
      },
      now: this.options.now(),
      storage: this.options.storage,
    })
      .catch(() => false)
      .finally(() => {
        this.tagsRefreshPromise = null;
      });
  }

  revalidate(): void {
    this.revalidateCities();
    this.revalidateTags();
  }

  async ensureCities(): Promise<City[]> {
    if (this.options.citiesLoaded()) return this.options.cities();
    if (this.citiesPromise === null) {
      this.options.citiesError.set(null);
      const cached = readLocalCache<City>(CITIES_CACHE_KEY, decodeCityCacheItem, {
        now: this.options.now(),
        storage: this.options.storage,
      });
      if (cached !== null) {
        this.options.cities.set(cached.data);
        this.options.citiesLoaded.set(true);
        this.citiesFromCache = true;
        return this.options.cities();
      }
      this.citiesPromise = this.options
        .fetchCities()
        .then((items) => {
          this.options.cities.set(items);
          this.options.citiesLoaded.set(true);
          this.citiesFromCache = false;
          writeLocalCache(CITIES_CACHE_KEY, items, {
            now: this.options.now(),
            storage: this.options.storage,
          });
          return items;
        })
        .catch((error: unknown) => {
          this.options.citiesError.set(localErrorText(error));
          throw error;
        })
        .finally(() => {
          this.citiesPromise = null;
        });
    }
    return this.citiesPromise;
  }

  async ensureTags(): Promise<void> {
    if (this.options.tagsLoaded()) return;
    if (this.tagsPromise === null) {
      const cached = readLocalCache<Tag>(TAGS_CACHE_KEY, decodeTagCacheItem, {
        now: this.options.now(),
        storage: this.options.storage,
      });
      if (cached !== null) {
        this.options.tags.set(cached.data);
        this.options.tagsLoaded.set(true);
        this.tagsFromCache = true;
        return;
      }
      this.tagsPromise = this.options
        .fetchTags()
        .then((items) => {
          this.options.tags.set(items);
          this.options.tagsLoaded.set(true);
          this.tagsFromCache = false;
          writeLocalCache(TAGS_CACHE_KEY, items, {
            now: this.options.now(),
            storage: this.options.storage,
          });
        })
        .catch(() => {
          // Tags are optional decoration for the filters.
        })
        .finally(() => {
          this.tagsPromise = null;
        });
    }
    return this.tagsPromise;
  }
}
