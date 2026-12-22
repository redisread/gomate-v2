import { expect, open, test } from "nsh/test";
import type { ActivityDetail, Conversation, Message } from "@gomate/app/types";
import { createFakeIdbHost } from "./idb-host-fake";
import { makeGroupConversation, makeMessage } from "./local-store-fixtures";

const ORIGIN = "https://gomate.test";
const CITY = { id: "city-sz", name: "深圳市" };
const TAG_1 = { id: "tag-1", name: "古建" };
const SESSION = { user: { id: "u-1", email: "linmo@example.com", nickname: "林默" } };
const PEER = { user_id: "u-2", nickname: "小满", avatar_url: null };
const ME_SUMMARY = { user_id: "u-1", nickname: "林默", avatar_url: null };

type Req = { method: string; url: string; body?: string | null };
type Net = NonNullable<NonNullable<Parameters<typeof open>[1]>["network"]>;

function unread(overrides: Record<string, number> = {}) {
  return { total: 0, direct: 0, activity_group: 0, notices: 0, ...overrides };
}

function group(overrides: Partial<Conversation> = {}): Conversation {
  return makeGroupConversation("conv-group", {
    activity: {
      id: "act-1",
      title: "南头古城巷弄散步",
      lifecycle: "confirmed",
      starts_at: "2026-12-26T08:30:00.000Z",
      timezone: "Asia/Shanghai",
    },
    activity_id: "act-1",
    peer: null,
    membership: { join_no: 1, after_message_id: "0", role: "member" },
    last_read_message_id: "1",
    last_message: {
      id: "1",
      kind: "text",
      preview: "到了吗",
      sender_nickname: "小满",
      created_at: "2026-12-19T09:00:00.000Z",
    },
    updated_at: "2026-12-19T09:00:00.000Z",
    ...overrides,
  });
}

function activity(viewer: ActivityDetail["viewer"]): ActivityDetail {
  return {
    id: "act-1",
    title: "南头古城巷弄散步",
    description: "从南门牌坊走到中山公园。",
    type: "citywalk",
    tags: [],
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
    viewer,
  };
}

const MEMBER_VIEWER: NonNullable<ActivityDetail["viewer"]> = {
  role: "member",
  joined: true,
  membership: { joined_at: "2026-12-19T09:00:00.000Z", join_no: 1 },
  conversation_id: "conv-group",
  left_reason: null,
  can_join: false,
  can_leave: true,
  can_confirm: false,
  can_edit: false,
  can_cancel: false,
  can_remove_members: false,
  can_read_group: true,
  can_ask_host: false,
  can_view_members: false,
};

const FORMER_VIEWER: NonNullable<ActivityDetail["viewer"]> = {
  ...MEMBER_VIEWER,
  role: "former_member",
  joined: false,
  membership: null,
  left_reason: "withdrawn",
  can_leave: false,
  can_read_group: false,
};

function message(overrides: Partial<Message> = {}): Message {
  return makeMessage({
    id: "1",
    conversation_id: "conv-group",
    sender: PEER,
    body: "到了吗",
    created_at: "2026-12-19T09:00:00.000Z",
    ...overrides,
  });
}

function problem(status: number, code: string) {
  return {
    status,
    body: { type: `urn:gomate:problem:${code}`, title: code, status, code },
  };
}

function shell(routes: Record<string, unknown> = {}): Net {
  return {
    "GET */v1/auth/get-session": { status: 200, body: SESSION },
    "GET */v1/me/unread": { status: 200, body: unread() },
    "GET */v1/cities": { status: 200, body: { items: [CITY] } },
    "GET */v1/tags": { status: 200, body: { items: [TAG_1] } },
    "GET */v1/conversations?*": {
      status: 200,
      body: { items: [], next_cursor: null, synced_at: "2026-12-20T00:00:00.000Z" },
    },
    "GET */v1/notices?*": { status: 200, body: { items: [], next_cursor: null, unread_count: 0 } },
    ...routes,
  };
}

async function launch(
  start: string,
  network: Net,
  options: {
    now?: number;
    store?: "memory" | "web";
    handlers?: Record<string, unknown | ((data: unknown) => unknown)>;
  } = {},
) {
  return open("./local-app-test-entry.tsx", {
    platform: "web",
    width: 390,
    height: 844,
    host: {
      params: {
        api_base: ORIGIN,
        start,
        ...(options.now ? { now: options.now } : {}),
        ...(options.store === "web" ? { store: "web" } : {}),
      },
      ...(options.handlers === undefined ? {} : { handlers: options.handlers }),
    },
    network,
  });
}

test("offline cached conversation stays readable and shows the offline hint", async () => {
  let online = true;
  const net = shell({
    "GET */v1/conversations": () =>
      online ? { status: 200, body: group() } : { error: "offline" },
    "GET */v1/conversations?*": () =>
      online
        ? {
            status: 200,
            body: { items: [group()], next_cursor: null, synced_at: "2026-12-20T00:00:00.000Z" },
          }
        : { error: "offline" },
    "GET */v1/conversations/conv-group": () =>
      online ? { status: 200, body: group() } : { error: "offline" },
    "GET */v1/conversations/conv-group/messages?*": () =>
      online
        ? { status: 200, body: { items: [message()], next_cursor: null } }
        : { error: "offline" },
    "POST */v1/conversations/conv-group/read": {
      status: 200,
      body: { last_read_message_id: "1", unread_count: 0 },
    },
  });
  const app = await launch("/messages/conv-group", net);
  await app.waitFor("id:message-1");
  expect(app.texts()).toContain("到了吗");

  // Go offline and leave/re-enter the conversation: only the local cache answers.
  online = false;
  await app.setNetworkState({ kind: "none" });
  await app.waitFor("id:offline-banner");
  await app.press("id:conversation-back");
  await app.waitFor("id:conversation-conv-group");
  await app.press("id:conversation-conv-group");
  await app.waitFor("id:message-1");
  expect(app.texts()).toContain("到了吗");
  expect(app.shows("id:conversation-error")).toBe(false);
});

test("offline send queues a pending bubble and reconnect delivers exactly once", async () => {
  let online = true;
  const attempts: { opKey: string; body: string }[] = [];
  let serverMessage: Message | null = null;
  const net = shell({
    "GET */v1/conversations?*": () =>
      online
        ? {
            status: 200,
            body: { items: [group()], next_cursor: null, synced_at: "2026-12-20T00:00:00.000Z" },
          }
        : { error: "offline" },
    "GET */v1/conversations/conv-group": () =>
      online ? { status: 200, body: group() } : { error: "offline" },
    "GET */v1/conversations/conv-group/messages?*": () =>
      online
        ? {
            status: 200,
            body: {
              items: serverMessage ? [message(), serverMessage] : [message()],
              next_cursor: null,
            },
          }
        : { error: "offline" },
    "POST */v1/conversations/conv-group/read": {
      status: 200,
      body: { last_read_message_id: "1", unread_count: 0 },
    },
    "POST */v1/conversations/conv-group/messages": (request: Req) => {
      if (!online) return { error: "offline" };
      const payload = JSON.parse(request.body ?? "{}");
      const opKey = String(payload.op_key);
      const body = String(payload.body);
      attempts.push({ opKey, body });
      if (serverMessage === null) {
        serverMessage = message({
          id: "2",
          sender: ME_SUMMARY,
          body,
          created_at: "2026-12-19T09:10:00.000Z",
        });
      }
      return { status: 201, body: serverMessage };
    },
  });
  const app = await launch("/messages/conv-group", net);
  await app.waitFor("id:message-1");

  online = false;
  await app.setNetworkState({ kind: "none" });
  await app.waitFor("id:offline-banner");
  await app.type("id:message-input", "我带水了");
  await app.press("id:message-send");
  await app.waitFor("id:outbox-list");
  expect(app.texts()).toContain("发送中…");
  expect(app.texts()).toContain("我带水了");
  expect(attempts.length).toBe(0);
  expect(app.value("id:message-input")).toBe("");

  online = true;
  await app.setNetworkState({ kind: "wifi" });
  await app.waitFor("id:message-2");
  await app.waitUntil(() => !app.shows("id:outbox-list"));
  expect(attempts.length).toBe(1);
  expect(attempts[0]?.opKey.length).toBeGreaterThan(0);
  expect(app.texts().filter((text) => text === "我带水了").length).toBe(1);
});

test("web local store host supports offline cache, queue and reconnect delivery", async () => {
  const userId = `u-web-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
  const meSummary = { user_id: userId, nickname: "林默", avatar_url: null };
  let online = true;
  const attempts: string[] = [];
  let serverMessage: Message | null = null;
  const net = shell({
    "GET */v1/auth/get-session": {
      status: 200,
      body: { user: { id: userId, email: "linmo@example.com", nickname: "林默" } },
    },
    "GET */v1/conversations?*": () =>
      online
        ? {
            status: 200,
            body: { items: [group()], next_cursor: null, synced_at: "2026-12-20T00:00:00.000Z" },
          }
        : { error: "offline" },
    "GET */v1/conversations/conv-group": () =>
      online ? { status: 200, body: group() } : { error: "offline" },
    "GET */v1/conversations/conv-group/messages?*": () =>
      online
        ? {
            status: 200,
            body: {
              items: serverMessage ? [message(), serverMessage] : [message()],
              next_cursor: null,
            },
          }
        : { error: "offline" },
    "POST */v1/conversations/conv-group/read": {
      status: 200,
      body: { last_read_message_id: "1", unread_count: 0 },
    },
    "POST */v1/conversations/conv-group/messages": (request: Req) => {
      if (!online) return { error: "offline" };
      const payload = JSON.parse(request.body ?? "{}");
      const opKey = String(payload.op_key);
      const body = String(payload.body);
      attempts.push(opKey);
      if (serverMessage === null) {
        serverMessage = message({
          id: "2",
          sender: meSummary,
          body,
          created_at: "2026-12-19T09:10:00.000Z",
        });
      }
      return { status: 201, body: serverMessage };
    },
  });
  const fakeIdb = createFakeIdbHost();
  const databaseName = `gomate-local:${userId}`;
  const app = await launch("/messages/conv-group", net, {
    store: "web",
    handlers: fakeIdb.handlers,
  });
  await app.waitFor("id:message-1");
  expect(fakeIdb.databaseNames()).toEqual([databaseName]);
  expect(fakeIdb.storedKeys(databaseName, "conversations")).toEqual(["conv-group"]);
  expect(fakeIdb.calls[0]?.name).toBe("idb.open");

  online = false;
  await app.setNetworkState({ kind: "none" });
  await app.waitFor("id:offline-banner");
  await app.type("id:message-input", "web queued message");
  await app.press("id:message-send");
  await app.waitFor("id:outbox-list");
  expect(app.texts()).toContain("发送中…");
  expect(attempts.length).toBe(0);
  expect(fakeIdb.calls.some((call) => call.name === "idb.batch")).toBe(true);

  online = true;
  await app.setNetworkState({ kind: "wifi" });
  await app.waitFor("id:message-2");
  await app.waitUntil(() => !app.shows("id:outbox-list"));
  expect(attempts.length).toBe(1);
  expect(app.texts().filter((text) => text === "web queued message").length).toBe(1);
  expect(fakeIdb.databaseNames()).toEqual([databaseName]);
});

test("permanent send failure shows a failed bubble with retry and discard", async () => {
  let reject = true;
  const attempts: string[] = [];
  const net = shell({
    "GET */v1/conversations?*": {
      status: 200,
      body: { items: [group()], next_cursor: null, synced_at: "2026-12-20T00:00:00.000Z" },
    },
    "GET */v1/conversations/conv-group": { status: 200, body: group() },
    "GET */v1/conversations/conv-group/messages?*": {
      status: 200,
      body: { items: [message()], next_cursor: null },
    },
    "POST */v1/conversations/conv-group/read": {
      status: 200,
      body: { last_read_message_id: "1", unread_count: 0 },
    },
    "POST */v1/conversations/conv-group/messages": (request: Req) => {
      const payload = JSON.parse(request.body ?? "{}");
      attempts.push(String(payload.op_key));
      if (reject) return problem(409, "stale_membership");
      return {
        status: 201,
        body: message({
          id: "3",
          sender: ME_SUMMARY,
          body: String(payload.body),
          created_at: "2026-12-19T09:12:00.000Z",
        }),
      };
    },
  });
  const app = await launch("/messages/conv-group", net);
  await app.waitFor("id:message-1");
  await app.type("id:message-input", "带伞了吗");
  await app.press("id:message-send");
  await app.waitFor("id:outbox-list");
  await app.waitUntil(() => app.texts().includes("消息未确认送达"));
  expect(app.texts()).toContain("重试本条");
  expect(app.texts()).toContain("丢弃");

  // Retry succeeds with the same op_key; the failed bubble disappears.
  reject = false;
  await app.press("重试本条");
  await app.waitFor("id:message-3");
  await app.waitUntil(() => !app.shows("id:outbox-list"));
  expect(attempts.length).toBe(2);
  expect(attempts[0]).toBe(attempts[1]);
});

test("discard removes a failed queued message without sending it", async () => {
  let calls = 0;
  const net = shell({
    "GET */v1/conversations?*": {
      status: 200,
      body: { items: [group()], next_cursor: null, synced_at: "2026-12-20T00:00:00.000Z" },
    },
    "GET */v1/conversations/conv-group": { status: 200, body: group() },
    "GET */v1/conversations/conv-group/messages?*": {
      status: 200,
      body: { items: [message()], next_cursor: null },
    },
    "POST */v1/conversations/conv-group/read": {
      status: 200,
      body: { last_read_message_id: "1", unread_count: 0 },
    },
    "POST */v1/conversations/conv-group/messages": () => {
      calls += 1;
      return problem(403, "group_read_only");
    },
  });
  const app = await launch("/messages/conv-group", net);
  await app.waitFor("id:message-1");
  await app.type("id:message-input", "还能发吗");
  await app.press("id:message-send");
  await app.waitFor("id:outbox-list");
  await app.waitUntil(() => app.texts().includes("消息未确认送达"));
  await app.press("丢弃");
  await app.waitUntil(() => !app.shows("id:outbox-list"));
  expect(calls).toBe(1);
  expect(app.texts()).not.toContain("还能发吗");
});

test("logout with unsent messages asks for confirmation", async () => {
  let online = true;
  const net = shell({
    "GET */v1/auth/get-session": () =>
      online ? { status: 200, body: SESSION } : { error: "offline" },
    "GET */v1/me/unread": () => (online ? { status: 200, body: unread() } : { error: "offline" }),
    "GET */v1/me": () =>
      online
        ? {
            status: 200,
            body: {
              user_id: "u-1",
              name: "linmo",
              nickname: "林默",
              email: "linmo@example.com",
              email_verified: false,
              avatar_url: null,
              bio: null,
              gender: null,
              role: "member",
              status: "active",
              created_at: "2026-12-19T08:00:00.000Z",
            },
          }
        : { error: "offline" },
    "GET */v1/conversations?*": {
      status: 200,
      body: { items: [group()], next_cursor: null, synced_at: "2026-12-20T00:00:00.000Z" },
    },
    "GET */v1/conversations/conv-group": { status: 200, body: group() },
    "GET */v1/conversations/conv-group/messages?*": {
      status: 200,
      body: { items: [message()], next_cursor: null },
    },
    "POST */v1/conversations/conv-group/read": {
      status: 200,
      body: { last_read_message_id: "1", unread_count: 0 },
    },
    "POST */v1/conversations/conv-group/messages": () => ({ error: "offline" }),
    "POST */v1/auth/sign-out": { status: 200, body: {} },
  });
  const app = await launch("/me", net);
  await app.waitFor("id:sign-out");
  // Cache the conversation online, then queue one unsent message offline.
  await app.press("id:nav-messages");
  await app.waitFor("id:conversation-conv-group");
  await app.press("id:conversation-conv-group");
  await app.waitFor("id:message-1");
  online = false;
  await app.setNetworkState({ kind: "none" });
  await app.waitFor("id:offline-banner");
  await app.type("id:message-input", "等我一下");
  await app.press("id:message-send");
  await app.waitFor("id:outbox-list");
  await app.press("id:nav-me");
  await app.waitFor("id:sign-out");
  await app.press("id:sign-out");
  await app.waitFor("id:confirm-dialog");
  expect(app.shows("id:confirm-title")).toBe(true);
  expect(app.texts()).toContain("有未发送消息");
  expect(app.texts()).toContain("还有 1 条消息尚未发送。退出登录会清除本机缓存和待发送消息。");
  await app.press("id:confirm-cancel");
  await app.waitUntil(() => !app.shows("id:confirm-dialog"));
});

test("web local store host deletes the user database on logout", async () => {
  const fakeIdb = createFakeIdbHost();
  const net = shell({
    "GET */v1/me": {
      status: 200,
      body: {
        user_id: "u-1",
        name: "linmo",
        nickname: "林默",
        email: "linmo@example.com",
        email_verified: false,
        avatar_url: null,
        bio: null,
        gender: null,
        role: "member",
        status: "active",
        created_at: "2026-12-19T08:00:00.000Z",
      },
    },
    "POST */v1/auth/sign-out": { status: 200, body: {} },
  });
  const app = await launch("/me", net, { store: "web", handlers: fakeIdb.handlers });
  await app.waitFor("id:sign-out");
  const databaseName = "gomate-local:u-1";
  expect(fakeIdb.databaseNames()).toEqual([databaseName]);
  // The app reports the healthy IndexedDB path through `localStore.mark`.
  expect(fakeIdb.marks).toEqual([{ state: "idb", reason: "idb" }]);
  await app.press("id:sign-out");
  await app.waitFor("id:confirm-action");
  await app.press("id:confirm-action");
  await app.waitFor("id:require-login");
  await app.waitUntil(() => fakeIdb.databaseNames().length === 0);
  expect(fakeIdb.calls.some((call) => call.name === "idb.destroy")).toBe(true);
});

test("leaving an activity drops its cached conversation and fails its pending outbox", async () => {
  let left = false;
  let offline = false;
  const net = shell({
    "GET */v1/activities/act-1": () => ({
      status: 200,
      body: activity(left ? FORMER_VIEWER : MEMBER_VIEWER),
    }),
    "POST */v1/activities/act-1/leave": () => {
      left = true;
      return { status: 200, body: activity(FORMER_VIEWER) };
    },
    "GET */v1/conversations?*": () =>
      offline
        ? { error: "offline" }
        : left
          ? {
              status: 200,
              body: { items: [], next_cursor: null, synced_at: "2026-12-20T00:00:00.000Z" },
            }
          : {
              status: 200,
              body: { items: [group()], next_cursor: null, synced_at: "2026-12-20T00:00:00.000Z" },
            },
    "GET */v1/conversations/conv-group": () =>
      left ? problem(403, "not_a_member") : { status: 200, body: group() },
    "GET */v1/conversations/conv-group/messages?*": () =>
      left
        ? problem(403, "not_a_member")
        : { status: 200, body: { items: [message()], next_cursor: null } },
    "POST */v1/conversations/conv-group/read": {
      status: 200,
      body: { last_read_message_id: "1", unread_count: 0 },
    },
    // Transient server error keeps the queued message pending through the leave.
    "POST */v1/conversations/conv-group/messages": {
      status: 503,
      body: {
        type: "urn:gomate:problem:service_unavailable",
        title: "unavailable",
        status: 503,
        code: "service_unavailable",
      },
    },
  });
  const app = await launch("/activities/act-1", net);
  await app.waitFor("id:enter-group");
  await app.press("id:enter-group");
  await app.waitFor("id:message-1");

  // Queue one message offline, then come back online while sends still fail.
  await app.setNetworkState({ kind: "none" });
  await app.waitFor("id:offline-banner");
  await app.type("id:message-input", "退出前的消息");
  await app.press("id:message-send");
  await app.waitFor("id:outbox-list");
  await app.setNetworkState({ kind: "wifi" });
  await app.waitUntil(() => !app.shows("id:offline-banner"));
  // Let the reconnect poll settle before leaving.
  await app.wait(500);

  await app.press("id:conversation-back");
  await app.waitFor("id:leave");
  await app.press("id:leave");
  await app.waitFor("id:confirm-action");
  await app.press("id:confirm-action");
  await app.waitFor("id:notice");
  expect(app.texts()).toContain("已退出活动");

  // Offline, the message list must no longer show the left activity's chat.
  offline = true;
  await app.setNetworkState({ kind: "none" });
  await app.waitFor("id:offline-banner");
  await app.press("id:nav-messages");
  await app.waitFor("id:messages-error");
  expect(app.shows("id:conversation-conv-group")).toBe(false);
});

test("explicit refresh and foreground return prune conversations missing from the snapshot", async () => {
  const gone = makeGroupConversation("conv-gone", {
    activity_id: "act-2",
    activity: {
      id: "act-2",
      title: "另一场活动",
      lifecycle: "confirmed",
      starts_at: "2026-12-27T08:30:00.000Z",
      timezone: "Asia/Shanghai",
    },
    peer: null,
    membership: { join_no: 1, after_message_id: "0", role: "member" },
    last_read_message_id: "1",
    last_message: {
      id: "3",
      kind: "text",
      preview: "还在吗",
      sender_nickname: "小满",
      created_at: "2026-12-19T10:00:00.000Z",
    },
    updated_at: "2026-12-19T10:00:00.000Z",
  });
  let items: Conversation[] = [group(), gone];
  const listRequests: string[] = [];
  const net = shell({
    "GET */v1/me": {
      status: 200,
      body: {
        user_id: "u-1",
        name: "linmo",
        nickname: "林默",
        email: "linmo@example.com",
        email_verified: false,
        avatar_url: null,
        bio: null,
        gender: null,
        role: "member",
        status: "active",
        created_at: "2026-12-19T08:00:00.000Z",
      },
    },
    "GET */v1/conversations?*": (request: Req) => {
      listRequests.push(request.url);
      return {
        status: 200,
        body: { items, next_cursor: null, synced_at: "2026-12-20T00:00:00.000Z" },
      };
    },
  });
  const app = await launch("/messages", net);
  await app.waitFor("id:conversation-conv-group");
  await app.waitFor("id:conversation-conv-gone");
  expect(listRequests[0]).not.toContain("updated_since");

  // Returning to the messages screen is an explicit refresh: full snapshot.
  items = [group()];
  await app.press("id:nav-me");
  await app.waitFor("id:sign-out");
  await app.press("id:nav-messages");
  await app.waitUntil(() => !app.shows("id:conversation-conv-gone"));
  expect(app.shows("id:conversation-conv-group")).toBe(true);
  expect(listRequests[listRequests.length - 1]).not.toContain("updated_since");

  // Coming back to the foreground also refreshes as a full snapshot.
  items = [];
  await app.setLifecycle("inactive");
  await app.setLifecycle("background");
  await app.setLifecycle("active");
  await app.waitUntil(() => !app.shows("id:conversation-conv-group"));
  await app.waitFor("id:messages-empty");
  expect(listRequests[listRequests.length - 1]).not.toContain("updated_since");
});
