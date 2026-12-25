import { expect, test } from "nsh/test";
import { signal } from "nsh";
import { createMemoryLocalStoreHost } from "@gomate/app/local-store";
import { LocalLifecycle, type LocalLifecycleOptions } from "@gomate/app/local-lifecycle";
import {
  createMessagingStore,
  type MessagingApi,
  type MessagingSession,
  type MessagingStoreOptions,
} from "@gomate/app/stores";
import type { Conversation, Message, Notice, Unread } from "@gomate/app/types";
import type { Route } from "@gomate/app/routes";

const SESSION: MessagingSession = { id: "user-1" };

function makeStore(
  routeValue: Route = { name: "messages" },
  api: Partial<MessagingApi> = {},
  extra: Partial<MessagingStoreOptions> = {},
) {
  const session = signal<MessagingSession | null>(SESSION);
  const route = signal<Route>(routeValue);
  const navigations: Route[] = [];
  const store = createMessagingStore({
    session,
    route,
    navigate: (next) => navigations.push(next as Route),
    errorText: () => "网络异常，请稍后重试",
    api,
    ...extra,
  });
  return { store, session, route, navigations };
}

function conversation(overrides: Partial<Conversation> = {}): Conversation {
  return {
    id: "conversation-1",
    kind: "activity_group",
    activity_id: "activity-1",
    can_send: true,
    read_only: false,
    blocked_by_me: false,
    blocked_me: false,
    can_change_announcement: true,
    announcement: null,
    membership: { join_no: 1, after_message_id: null, role: "member" },
    peer: null,
    activity: null,
    last_read_message_id: null,
    first_unread_message_id: null,
    unread_count: 0,
    last_message: null,
    created_at: "2026-12-25T00:00:00.000Z",
    updated_at: "2026-12-25T00:00:00.000Z",
    ...overrides,
  } as Conversation;
}

function message(overrides: Partial<Message> = {}): Message {
  return {
    id: "message-1",
    conversation_id: "conversation-1",
    kind: "text",
    sender: { user_id: "user-1", nickname: "我", avatar_url: null },
    body: "已收到",
    context_activity_id: null,
    hidden: false,
    created_at: "2026-12-25T00:00:00.000Z",
    ...overrides,
  } as Message;
}

function notice(overrides: Partial<Notice> = {}): Notice {
  return {
    id: "notice-1",
    kind: "activity_changed",
    activity: {
      id: "activity-1",
      title: "活动",
      starts_at: "2026-12-26T00:00:00.000Z",
      ends_at: "2026-12-26T01:00:00.000Z",
      timezone: "Asia/Shanghai",
      primary_location_name: "地点",
    },
    read_at: null,
    occurred_at: "2026-12-25T00:00:00.000Z",
    created_at: "2026-12-25T00:00:00.000Z",
    ...overrides,
  } as Notice;
}

test("messaging store loads and quietly refreshes conversations with request-owned state", async () => {
  let calls = 0;
  const first = conversation({ id: "first" });
  const refreshed = conversation({ id: "refreshed" });
  const { store } = makeStore(
    { name: "messages" },
    {
      listConversations: async () => {
        calls += 1;
        return {
          items: calls === 1 ? [first] : [refreshed],
          next_cursor: calls === 1 ? "cursor-1" : null,
          synced_at: null,
        };
      },
    },
  );

  await store.loadConversations(true);
  expect(store.conversations()).toEqual([first]);
  expect(store.conversationsCursor()).toBe("cursor-1");
  await store.refreshConversationsQuiet();
  expect(store.conversations()).toEqual([refreshed, first]);
});

test("messaging store sends directly, updates the preview, and owns read state", async () => {
  const sent = message();
  let readJoinNo: number | null | undefined;
  const unread: Unread = { total: 2, direct: 0, activity_group: 2, notices: 0 };
  const { store } = makeStore(
    { name: "conversation", id: "conversation-1" },
    {
      getUnread: async () => unread,
      sendMessage: async (_id, input) => {
        expect(input.body).toBe("你好");
        return { message: sent, replayed: false };
      },
      markConversationRead: async (_id, _lastMessageId, joinNo) => {
        readJoinNo = joinNo;
        return { last_read_message_id: sent.id, unread_count: 0 };
      },
    },
  );
  store.conversation.set(conversation({ unread_count: 1 }));
  store.composerText.set("你好");
  store.submitMessage();
  await new Promise((resolve) => setTimeout(resolve, 0));

  expect(store.messages()).toEqual([sent]);
  expect(store.composerText()).toBe("");
  expect(store.conversation()?.last_message?.id).toBe(sent.id);

  await store.advanceRead(store.conversation()!, sent.id);
  expect(readJoinNo).toBe(1);
  expect(store.conversation()?.unread_count).toBe(0);
});

test("ask-host and notices use injected navigation and reset together", async () => {
  let readAllCalls = 0;
  const { store, navigations } = makeStore(
    { name: "ask_host", activityId: "activity-1" },
    {
      askHost: async () => ({ conversation_id: "conversation-2" }),
      markAllNoticesRead: async () => {
        readAllCalls += 1;
        return 1;
      },
    },
  );
  store.askBody.set("请问集合点在哪里？");
  await store.submitAskHost();
  expect(navigations).toEqual([{ name: "conversation", id: "conversation-2" }]);

  store.notices.set([notice()]);
  store.unread.set({ total: 1, direct: 0, activity_group: 0, notices: 1 });
  await store.readAllNotices();
  expect(readAllCalls).toBe(1);
  expect(store.notices()[0]?.read_at).not.toBe(null);
  expect(store.noticesUnreadCount()).toBe(0);

  store.conversation.set(conversation());
  store.composerText.set("draft");
  store.resetPrivateState();
  expect(store.conversation()).toBe(null);
  expect(store.messages()).toEqual([]);
  expect(store.notices()).toEqual([]);
  expect(store.askBody()).toBe("");
});

test("messaging store injects the local host and binds queued ask-host completion", async () => {
  const host = createMemoryLocalStoreHost();
  let lifecycleOptions!: LocalLifecycleOptions;
  const { store, navigations } = makeStore(
    { name: "ask_host", activityId: "activity-1" },
    {},
    {
      localStoreHost: host,
      createLocalLifecycle: (options) => {
        lifecycleOptions = options;
        return new LocalLifecycle(options);
      },
    },
  );

  const client = await store.localClientForSession();
  expect(client).not.toBe(null);
  expect(lifecycleOptions.host).toBe(host);
  lifecycleOptions.onSent?.(
    { kind: "ask_host", activity_id: "activity-1" } as never,
    message({ conversation_id: "conversation-2" }),
  );
  expect(navigations).toEqual([{ name: "conversation", id: "conversation-2" }]);
  await store.localLifecycle.release();
});
