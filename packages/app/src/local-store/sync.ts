/**
 * Sync algorithms between the local cache and the API (task #76).
 *
 * Every function takes the API as an injected object so the rules are tested
 * against fakes; failures propagate to the caller, which keeps rendering the
 * cached data. Watermarks come only from the server's `synced_at` — local
 * clocks never decide what is stale.
 *
 * Known limits (documented in the PR):
 * - `updated_since` never reports conversations the user lost access to; those
 *   disappear through a complete full snapshot or an explicit local removal.
 * - Notices have no `updated_since`: the first page is merged by id, so a
 *   notice read on another device keeps its cached read state until that page
 *   (or a full notice refresh) is fetched again.
 */

import type {
  ActivityDetail,
  Conversation,
  Message,
  Notice,
  NoticePage,
  Paged,
} from "../core/types";
import type { MyActivitiesFilter } from "./keys";
import { compareNumericIds, normalizeMessage } from "./merge";
import type { LocalRepository } from "./repository";

export const CONVERSATION_SYNC_PAGE_LIMIT = 50;
export const CONVERSATION_SYNC_MAX_PAGES = 10;
export const MESSAGE_SYNC_PAGE_LIMIT = 50;
export const MESSAGE_SYNC_MAX_PAGES = 10;
export const MESSAGE_RECENT_LIMIT = 30;
export const MESSAGE_OLDER_LIMIT = 30;
export const NOTICE_SYNC_PAGE_LIMIT = 20;
export const MY_ACTIVITIES_PAGE_LIMIT = 20;

export interface ConversationListQuery {
  cursor?: string | null;
  limit?: number;
  updated_since?: string | null;
}

export interface ConversationListPage extends Paged<Conversation> {
  synced_at: string | null;
}

export interface MessageListQuery {
  limit?: number;
  before?: string | null;
  after?: string | null;
}

export interface NoticeListQuery {
  cursor?: string | null;
  limit?: number;
}

export interface MyActivitiesQuery {
  role?: "joined" | "hosted" | null;
  when?: "upcoming" | "past" | null;
  cursor?: string | null;
  limit?: number;
}

export interface LocalSyncApi {
  listConversations(params?: ConversationListQuery): Promise<ConversationListPage>;
  getConversation(id: string): Promise<Conversation>;
  listMessages(conversationId: string, params?: MessageListQuery): Promise<Paged<Message>>;
  listNotices(params?: NoticeListQuery): Promise<NoticePage>;
  getNotice(id: string): Promise<Notice>;
  listMyActivities(params?: MyActivitiesQuery): Promise<Paged<ActivityDetail>>;
  getActivity(id: string): Promise<ActivityDetail>;
}

function requireSyncedAt(syncedAt: string | null): string {
  if (syncedAt === null) throw new Error("sync: server response carried no synced_at");
  return syncedAt;
}

export interface ConversationSyncResult {
  /** Cached conversation list after applying the response, in server order. */
  items: Conversation[];
  /** Watermark persisted by this call; null when nothing was persisted. */
  syncedAt: string | null;
  /** True when absent conversations were removed (a complete snapshot ran). */
  pruned: boolean;
  mode: "full" | "incremental";
}

/**
 * Complete snapshot: pages through every visible conversation, merges it,
 * removes cached conversations missing from it and stores `synced_at`. When
 * the page cap is reached the fetched pages are merged without pruning and
 * without moving the watermark.
 */
export async function syncConversationsFull(
  repo: LocalRepository,
  api: LocalSyncApi,
): Promise<ConversationSyncResult> {
  const fetched: Conversation[] = [];
  let cursor: string | null = null;
  let syncedAt: string | null = null;
  let complete = false;
  for (let page = 0; page < CONVERSATION_SYNC_MAX_PAGES; page++) {
    const result = await api.listConversations({
      cursor,
      limit: CONVERSATION_SYNC_PAGE_LIMIT,
    });
    // The first page pins the server watermark for the whole pagination
    // sequence; every page of this query reports the same value.
    if (syncedAt === null) syncedAt = requireSyncedAt(result.synced_at);
    fetched.push(...result.items);
    if (result.next_cursor === null) {
      complete = true;
      break;
    }
    cursor = result.next_cursor;
  }
  if (!complete) {
    const items = await repo.applyConversations(fetched);
    return { items, syncedAt: null, pruned: false, mode: "full" };
  }
  const items = await repo.replaceConversationsSnapshot(fetched, syncedAt!);
  return { items, syncedAt, pruned: true, mode: "full" };
}

/**
 * Incremental sync with `updated_since=<stored watermark>`. Falls back to a
 * full snapshot when no watermark is stored or when the response needs more
 * pages than the cap (so the watermark is never advanced past unread rows).
 */
export async function syncConversationsIncremental(
  repo: LocalRepository,
  api: LocalSyncApi,
): Promise<ConversationSyncResult> {
  const meta = await repo.getConversationsSync();
  if (meta === null) return syncConversationsFull(repo, api);
  const fetched: Conversation[] = [];
  let cursor: string | null = null;
  let syncedAt: string | null = null;
  let complete = false;
  for (let page = 0; page < CONVERSATION_SYNC_MAX_PAGES; page++) {
    const result = await api.listConversations({
      cursor,
      limit: CONVERSATION_SYNC_PAGE_LIMIT,
      updated_since: meta.synced_at,
    });
    if (syncedAt === null) syncedAt = requireSyncedAt(result.synced_at);
    fetched.push(...result.items);
    if (result.next_cursor === null) {
      complete = true;
      break;
    }
    cursor = result.next_cursor;
  }
  if (!complete) return syncConversationsFull(repo, api);
  const items = await repo.applyConversationsIncremental(fetched, syncedAt!);
  return { items, syncedAt, pruned: false, mode: "incremental" };
}

export interface ConversationMessagesSyncResult {
  conversation: Conversation;
  /** Latest cached messages of the conversation after the sync, ascending. */
  messages: Message[];
}

/**
 * Refreshes one conversation: reads it fresh (membership floor, read state),
 * then pulls messages after the newest cached id (or the latest page when the
 * cache is empty).
 */
export async function syncConversationMessages(
  repo: LocalRepository,
  api: LocalSyncApi,
  conversationId: string,
): Promise<ConversationMessagesSyncResult> {
  const conversation = await api.getConversation(conversationId);
  await repo.applyConversation(conversation);
  const latest = await repo.latestMessageId(conversationId);
  if (latest === null) {
    const page = await api.listMessages(conversationId, { limit: MESSAGE_RECENT_LIMIT });
    await repo.mergeMessages(conversationId, page.items);
  } else {
    let after: string | null = latest;
    let pages = 0;
    while (after !== null && pages < MESSAGE_SYNC_MAX_PAGES) {
      pages++;
      const page = await api.listMessages(conversationId, {
        after,
        limit: MESSAGE_SYNC_PAGE_LIMIT,
      });
      if (page.items.length > 0) await repo.mergeMessages(conversationId, page.items);
      if (page.next_cursor === null || page.items.length === 0) break;
      after = page.next_cursor;
    }
  }
  const messages = await repo.listMessages(conversationId, { limit: MESSAGE_RECENT_LIMIT });
  return { conversation, messages };
}

export interface OlderMessagesResult {
  /** Older messages, ascending by id. */
  items: Message[];
  /** Whether older messages may still exist past `items`. */
  hasMore: boolean;
  /** True when served from the local cache without a request. */
  fromCache: boolean;
}

/**
 * Loads older messages above the oldest item currently shown (`before`).
 * Serves cached rows first; when the cache has none before `before`, fetches
 * one page with `before=<oldest id>` and caches it.
 */
export async function fetchOlderMessages(
  repo: LocalRepository,
  api: LocalSyncApi,
  conversationId: string,
  before: string | null,
  limit: number = MESSAGE_OLDER_LIMIT,
): Promise<OlderMessagesResult> {
  if (before !== null) {
    const cached = await repo.listMessages(conversationId, { before, limit });
    if (cached.length > 0) return { items: cached, hasMore: true, fromCache: true };
  }
  const page = await api.listMessages(
    conversationId,
    before === null ? { limit } : { before, limit },
  );
  await repo.mergeMessages(conversationId, page.items);
  const items = page.items.map(normalizeMessage).sort((a, b) => compareNumericIds(a.id, b.id));
  return { items, hasMore: page.next_cursor !== null, fromCache: false };
}

export interface NoticeSyncResult {
  /** Cached notices after merging the first page, newest first. */
  items: Notice[];
  unreadCount: number;
  /** Server cursor for older notices, or null when this page is the last. */
  nextCursor: string | null;
}

/**
 * Refreshes the notices first page: merges by id (server wins, including
 * `read_at`) and stores the server's unread count. Older cached notices stay
 * until they are fetched again.
 */
export async function syncNoticesFirstPage(
  repo: LocalRepository,
  api: LocalSyncApi,
): Promise<NoticeSyncResult> {
  const page = await api.listNotices({ limit: NOTICE_SYNC_PAGE_LIMIT });
  await repo.mergeNotices(page.items);
  await repo.saveNoticesSync({ unread_count: page.unread_count });
  return {
    items: await repo.listNotices(),
    unreadCount: page.unread_count,
    nextCursor: page.next_cursor,
  };
}

export async function syncNoticeDetail(
  repo: LocalRepository,
  api: LocalSyncApi,
  id: string,
): Promise<Notice> {
  const notice = await api.getNotice(id);
  await repo.putNotice(notice);
  return notice;
}

export interface MyActivitiesSyncParams {
  role?: MyActivitiesFilter["role"];
  when?: MyActivitiesFilter["when"];
  limit?: number;
}

export interface MyActivitiesSyncResult {
  items: ActivityDetail[];
  hasMore: boolean;
  /** Server cursor for the next page, or null when this page is the last. */
  nextCursor: string | null;
}

/**
 * Refreshes the first page of one "my activities" filter: replaces that
 * filter's cached index and stores its details.
 */
export async function syncMyActivitiesFirstPage(
  repo: LocalRepository,
  api: LocalSyncApi,
  params: MyActivitiesSyncParams = {},
): Promise<MyActivitiesSyncResult> {
  const filter: MyActivitiesFilter = {
    role: params.role ?? "all",
    when: params.when ?? "all",
  };
  const page = await api.listMyActivities({
    role: filter.role === "all" ? null : filter.role,
    when: filter.when === "all" ? null : filter.when,
    limit: params.limit ?? MY_ACTIVITIES_PAGE_LIMIT,
  });
  await repo.replaceMyActivities(filter, page.items);
  return {
    items: await repo.listMyActivities(filter),
    hasMore: page.next_cursor !== null,
    nextCursor: page.next_cursor,
  };
}

export async function syncActivityDetail(
  repo: LocalRepository,
  api: LocalSyncApi,
  id: string,
): Promise<ActivityDetail> {
  const detail = await api.getActivity(id);
  await repo.putActivity(detail);
  return detail;
}
