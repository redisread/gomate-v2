/** Test fixtures for the shared local-store unit tests. */

import type {
  ActivityDetail,
  Conversation,
  Message,
  Notice,
  NoticePage,
  Paged,
} from "@gomate/app/types";
import type {
  ConversationListPage,
  ConversationListQuery,
  LocalSyncApi,
} from "@gomate/app/local-store";

export const T0 = "2026-12-20T00:00:00.000Z";

export function makeConversation(overrides: Partial<Conversation> & { id: string }): Conversation {
  const base: Conversation = {
    id: overrides.id,
    kind: "direct",
    activity_id: null,
    activity: null,
    peer: { user_id: "peer-1", nickname: "Peer", avatar_url: null },
    announcement: null,
    membership: null,
    last_read_message_id: "0",
    first_unread_message_id: null,
    unread_count: 0,
    last_message: null,
    can_send: true,
    can_change_announcement: false,
    read_only: false,
    blocked_by_me: false,
    blocked_me: false,
    created_at: T0,
    updated_at: T0,
  };
  return { ...base, ...overrides };
}

export function makeGroupConversation(
  id: string,
  overrides: Partial<Conversation> = {},
): Conversation {
  return makeConversation({
    id,
    kind: "activity_group",
    activity_id: "act-1",
    activity: {
      id: "act-1",
      title: "南头古城散步",
      lifecycle: "confirmed",
      starts_at: "2026-12-26T08:30:00.000Z",
      timezone: "Asia/Shanghai",
    },
    peer: null,
    membership: { join_no: 1, after_message_id: "0", role: "member" },
    ...overrides,
  });
}

export function makeMessage(
  overrides: Partial<Message> & { id: string; conversation_id: string },
): Message {
  const base: Message = {
    id: overrides.id,
    conversation_id: overrides.conversation_id,
    kind: "text",
    sender: { user_id: "me", nickname: "Me", avatar_url: null },
    body: `message ${overrides.id}`,
    context_activity_id: null,
    hidden: false,
    created_at: "2026-12-20T00:01:00.000Z",
  };
  return { ...base, ...overrides };
}

export function makeNotice(overrides: Partial<Notice> & { id: string }): Notice {
  const base: Notice = {
    id: overrides.id,
    kind: "confirmed",
    activity: {
      id: "act-1",
      title: "南头古城散步",
      starts_at: "2026-12-26T08:30:00.000Z",
      ends_at: "2026-12-26T10:00:00.000Z",
      timezone: "Asia/Shanghai",
      primary_location_name: "南头古城",
    },
    occurred_at: "2026-12-20T00:00:00.000Z",
    created_at: "2026-12-20T00:00:00.000Z",
    read_at: null,
    facts: {},
  };
  return { ...base, ...overrides };
}

export function makeActivity(overrides: Partial<ActivityDetail> & { id: string }): ActivityDetail {
  const base: ActivityDetail = {
    id: overrides.id,
    title: "南头古城巷弄散步",
    description: "从南门牌坊走到中山公园。",
    type: "citywalk",
    tags: [{ id: "tag-1", name: "古建" }],
    primary_location: { id: "loc-1", name: "南头古城", address: "深圳市南山区", cover_image: null },
    is_multi_stop: false,
    starts_at: "2026-12-26T08:30:00.000Z",
    ends_at: "2026-12-26T10:00:00.000Z",
    timezone: "Asia/Shanghai",
    capacity: 5,
    going_count: 1,
    spots_left: 4,
    recruitment_open: true,
    lifecycle: "pending_confirmation",
    plan_revision: 1,
    confirmed_at: null,
    cancelled_at: null,
    host: { nickname: "阿晴", avatar_url: null },
    created_at: "2026-12-19T08:00:00.000Z",
    updated_at: "2026-12-19T08:00:00.000Z",
    viewer: null,
  };
  return { ...base, ...overrides };
}

export interface SyncApiHarness {
  api: LocalSyncApi;
  /** Set a method's entry to make that method throw it. */
  errors: Partial<Record<keyof LocalSyncApi, unknown>>;
  /** Every `listConversations` query the sync layer issued. */
  conversationQueries: Array<ConversationListQuery | undefined>;
  /** Every `listMessages` query keyed by conversation id. */
  messageQueries: Array<{
    conversationId: string;
    after?: string | null;
    before?: string | null;
    limit?: number;
  }>;
}

export interface SyncApiState {
  conversations: Conversation[];
  conversationDetails: Map<string, Conversation>;
  /** Messages per conversation in ascending id order. */
  messages: Map<string, Message[]>;
  notices: Notice[];
  noticesUnreadCount: number;
  activities: ActivityDetail[];
  activityDetails: Map<string, ActivityDetail>;
  activityHasMore: boolean;
  syncedAt: string;
  /** When set, the first `listConversations` call returns more pages than the cap. */
  endlessConversations: boolean;
}

export function createSyncApiState(): SyncApiState {
  return {
    conversations: [],
    conversationDetails: new Map(),
    messages: new Map(),
    notices: [],
    noticesUnreadCount: 0,
    activities: [],
    activityDetails: new Map(),
    activityHasMore: false,
    syncedAt: "2026-12-20T01:00:00.000Z",
    endlessConversations: false,
  };
}

function page<T>(items: T[], cursor: string | null, limit: number): Paged<T> {
  const offset = cursor === null ? 0 : Number(cursor);
  const slice = items.slice(offset, offset + limit);
  const next = offset + limit < items.length ? String(offset + limit) : null;
  return { items: slice, next_cursor: next };
}

/**
 * In-memory sync API double with cursor pagination and injectable failures.
 * Every method throws `errors[method]` when set.
 */
export function createSyncApi(state: SyncApiState): SyncApiHarness {
  const conversationQueries: Array<ConversationListQuery | undefined> = [];
  const messageQueries: SyncApiHarness["messageQueries"] = [];
  const errors: Partial<Record<keyof LocalSyncApi, unknown>> = {};
  const api: LocalSyncApi & { errors: typeof errors } = {
    errors,
    async listConversations(params): Promise<ConversationListPage> {
      conversationQueries.push(params);
      if (errors.listConversations !== undefined) throw errors.listConversations;
      const limit = params?.limit ?? 20;
      const filtered =
        params?.updated_since !== undefined && params.updated_since !== null
          ? state.conversations.filter(
              (conversation) =>
                Date.parse(conversation.updated_at) >= Date.parse(params.updated_since!),
            )
          : state.conversations;
      if (state.endlessConversations) {
        return { items: filtered.slice(0, limit), next_cursor: "more", synced_at: state.syncedAt };
      }
      const result = page(filtered, params?.cursor ?? null, limit);
      return { ...result, synced_at: state.syncedAt };
    },
    async getConversation(id): Promise<Conversation> {
      if (errors.getConversation !== undefined) throw errors.getConversation;
      const conversation =
        state.conversationDetails.get(id) ?? state.conversations.find((item) => item.id === id);
      if (conversation === undefined) throw { status: 404, code: "not_found" };
      return conversation;
    },
    async listMessages(conversationId, params): Promise<Paged<Message>> {
      messageQueries.push({
        conversationId,
        after: params?.after ?? null,
        before: params?.before ?? null,
        limit: params?.limit,
      });
      if (errors.listMessages !== undefined) throw errors.listMessages;
      const all = state.messages.get(conversationId) ?? [];
      const limit = params?.limit ?? 30;
      const after = params?.after ?? null;
      const before = params?.before ?? null;
      if (after !== null) {
        const index = all.findIndex((message) => message.id === after);
        const start =
          index >= 0 ? index + 1 : all.findIndex((message) => Number(message.id) > Number(after));
        const rest = start >= 0 ? all.slice(start) : [];
        const slice = rest.slice(0, limit);
        const more = rest.length > limit;
        return { items: slice, next_cursor: more ? (slice[slice.length - 1]?.id ?? null) : null };
      }
      const end = before !== null ? all.findIndex((message) => message.id === before) : all.length;
      const stop = end < 0 ? all.length : end;
      const start = Math.max(0, stop - limit);
      const slice = all.slice(start, stop);
      return { items: slice, next_cursor: start > 0 ? (slice[0]?.id ?? null) : null };
    },
    async listNotices(params): Promise<NoticePage> {
      if (errors.listNotices !== undefined) throw errors.listNotices;
      const result = page(state.notices, params?.cursor ?? null, params?.limit ?? 20);
      return { ...result, unread_count: state.noticesUnreadCount };
    },
    async getNotice(id): Promise<Notice> {
      if (errors.getNotice !== undefined) throw errors.getNotice;
      const notice = state.notices.find((item) => item.id === id);
      if (notice === undefined) throw { status: 404, code: "not_found" };
      return notice;
    },
    async listMyActivities(params): Promise<Paged<ActivityDetail>> {
      if (errors.listMyActivities !== undefined) throw errors.listMyActivities;
      const result = page(state.activities, params?.cursor ?? null, params?.limit ?? 20);
      if (state.activityHasMore) result.next_cursor = "more";
      return result;
    },
    async getActivity(id): Promise<ActivityDetail> {
      if (errors.getActivity !== undefined) throw errors.getActivity;
      const detail =
        state.activityDetails.get(id) ?? state.activities.find((item) => item.id === id);
      if (detail === undefined) throw { status: 404, code: "not_found" };
      return detail;
    },
  };
  return { api, errors, conversationQueries, messageQueries };
}
