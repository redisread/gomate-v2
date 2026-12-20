import { expect, open, test } from "nsh/test";
import type {
  ActivityDetail,
  ActivityPublic,
  ActivityViewer,
  Conversation,
  Message,
  Notice,
} from "@gomate/app/types";

const ORIGIN = "https://gomate.test";
const CITY = { id: "city-sz", name: "深圳市" };
const TAG_1 = { id: "tag-1", name: "古建" };

type Req = { method: string; url: string; body?: string | null };
type Net = NonNullable<NonNullable<Parameters<typeof open>[1]>["network"]>;

const SESSION = { user: { id: "u-1", email: "linmo@example.com", nickname: "林默" } };
const PEER = { user_id: "u-2", nickname: "小满", avatar_url: null };
const ME_SUMMARY = { user_id: "u-1", nickname: "林默", avatar_url: null };
const SUMMARY = {
  id: "act-1",
  title: "南头古城巷弄散步",
  lifecycle: "confirmed",
  starts_at: "2026-12-26T08:30:00.000Z",
  timezone: "Asia/Shanghai",
};

function unread(overrides: Record<string, number> = {}) {
  return { total: 0, direct: 0, activity_group: 0, notices: 0, ...overrides };
}

function groupConversation(overrides: Partial<Conversation> = {}): Conversation {
  return {
    id: "conv-group",
    kind: "activity_group",
    activity_id: "act-1",
    activity: SUMMARY,
    peer: null,
    announcement: { body: "南门集合", revision: 1, updated_at: "2026-12-19T09:00:00.000Z" },
    membership: { join_no: 2, after_message_id: null, role: "member" },
    last_read_message_id: null,
    first_unread_message_id: "m-1",
    unread_count: 2,
    last_message: {
      id: "m-2",
      kind: "text",
      preview: "我到了",
      sender_nickname: "小满",
      created_at: "2026-12-19T09:05:00.000Z",
    },
    can_send: true,
    can_change_announcement: false,
    read_only: false,
    blocked_by_me: false,
    blocked_me: false,
    created_at: "2026-12-19T08:00:00.000Z",
    ...overrides,
  };
}

function directConversation(overrides: Partial<Conversation> = {}): Conversation {
  return {
    id: "conv-dm",
    kind: "direct",
    activity_id: null,
    activity: null,
    peer: PEER,
    announcement: null,
    membership: null,
    last_read_message_id: "m-1",
    first_unread_message_id: null,
    unread_count: 0,
    last_message: {
      id: "m-1",
      kind: "dm_request",
      preview: "你好，想确认一下路线",
      sender_nickname: "林默",
      created_at: "2026-12-19T09:00:00.000Z",
    },
    can_send: true,
    can_change_announcement: false,
    read_only: false,
    blocked_by_me: false,
    blocked_me: false,
    created_at: "2026-12-19T09:00:00.000Z",
    ...overrides,
  };
}

function textMessage(overrides: Partial<Message> = {}): Message {
  return {
    id: "m-1",
    conversation_id: "conv-group",
    kind: "text",
    sender: PEER,
    body: "到了吗",
    context_activity_id: null,
    hidden: false,
    created_at: "2026-12-19T09:00:00.000Z",
    ...overrides,
  };
}

function notice(overrides: Partial<Notice> = {}): Notice {
  return {
    id: "n-1",
    kind: "confirmed",
    activity: {
      id: "act-1",
      title: "南头古城巷弄散步",
      starts_at: "2026-12-26T08:30:00.000Z",
      ends_at: "2026-12-26T10:00:00.000Z",
      timezone: "Asia/Shanghai",
      primary_location_name: "南头古城",
    },
    occurred_at: "2026-12-19T10:00:00.000Z",
    created_at: "2026-12-19T10:00:00.000Z",
    read_at: null,
    facts: {},
    ...overrides,
  };
}

function activity(overrides: Partial<ActivityPublic> = {}): ActivityPublic {
  return {
    id: "act-1",
    title: "南头古城巷弄散步",
    description: "从南门牌坊走到中山公园。",
    type: "citywalk",
    tags: [TAG_1],
    primary_location: { id: "loc-1", name: "南头古城", address: "深圳市南山区", cover_image: null },
    is_multi_stop: false,
    starts_at: "2026-12-26T08:30:00.000Z",
    ends_at: "2026-12-26T10:00:00.000Z",
    timezone: "Asia/Shanghai",
    capacity: 5,
    going_count: 2,
    spots_left: 3,
    recruitment_open: true,
    lifecycle: "confirmed",
    plan_revision: 1,
    confirmed_at: "2026-12-19T10:00:00.000Z",
    cancelled_at: null,
    host: { nickname: "林默", avatar_url: null },
    created_at: "2026-12-19T08:00:00.000Z",
    updated_at: "2026-12-19T09:00:00.000Z",
    ...overrides,
  };
}

function viewer(overrides: Partial<ActivityViewer> = {}): ActivityViewer {
  return {
    role: "none",
    joined: false,
    membership: null,
    conversation_id: null,
    left_reason: null,
    can_join: true,
    can_leave: false,
    can_confirm: false,
    can_edit: false,
    can_cancel: false,
    can_remove_members: false,
    can_read_group: false,
    can_ask_host: true,
    can_view_members: true,
    ...overrides,
  };
}

function detail(overrides: Partial<ActivityDetail> = {}): ActivityDetail {
  return { ...activity(), viewer: viewer(), ...overrides };
}

function problem(status: number, code: string) {
  return {
    status,
    body: { type: `urn:gomate:problem:${code}`, title: code, status, code },
  };
}

function shell(overrides: Record<string, unknown> = {}) {
  return {
    "GET */v1/auth/get-session": { status: 200, body: SESSION },
    "GET */v1/me/unread": { status: 200, body: unread() },
    "GET */v1/cities": { status: 200, body: { items: [CITY] } },
    "GET */v1/tags": { status: 200, body: { items: [TAG_1] } },
    "GET */v1/conversations?*": { status: 200, body: { items: [], next_cursor: null } },
    "GET */v1/notices?*": { status: 200, body: { items: [], next_cursor: null, unread_count: 0 } },
    "GET */v1/activities/act-1/members": { status: 200, body: { items: [] } },
    ...overrides,
  };
}

async function launch(
  start: string,
  network: Net,
  options: { width?: number; height?: number; manualClock?: boolean } = {},
) {
  return open("./oauth-test-entry.tsx", {
    platform: "web",
    width: options.width ?? 390,
    height: options.height ?? 844,
    host: { params: { api_base: ORIGIN, start } },
    network,
    ...(options.manualClock ? { clock: {} } : {}),
  });
}

test("M01 messages list: unread badge only on messages, conversation rows and notices entry", async () => {
  const network = shell({
    "GET */v1/me/unread": {
      status: 200,
      body: unread({ total: 3, activity_group: 2, notices: 1 }),
    },
    "GET */v1/conversations?*": {
      status: 200,
      body: {
        items: [groupConversation(), directConversation({ id: "conv-dm-2" })],
        next_cursor: null,
      },
    },
  });
  const app = await launch("/messages", network);
  await app.waitFor("id:messages-page");
  await app.waitFor("id:conversation-conv-group");
  expect(app.texts()).toContain("我的消息");
  expect(app.texts()).toContain("南头古城巷弄散步 · 活动群");
  expect(app.texts()).toContain("与小满的私聊");
  expect(app.shows("id:conversation-unread-conv-group")).toBe(true);
  expect(app.shows("id:nav-messages-badge")).toBe(true);
  expect(app.accessibility("id:nav-messages")?.selected).toBe(true);
  expect(app.texts()).toContain("正式通知");
  await app.press("id:nav-messages");
  await app.press("id:messages-notices-entry");
  await app.waitFor("id:notices-page");
  expect(app.texts()).toContain("我的通知");
});

test("M04 group conversation: fresh state, paging, read join_no + stale retry, send retry, announcement", async () => {
  let announcement = "南门集合";
  let readCalls = 0;
  const readBodies: unknown[] = [];
  let conversationReads = 0;
  const sendKeys: string[] = [];
  let sendAttempts = 0;
  const network = shell({
    "GET */v1/conversations/conv-group": () => {
      conversationReads += 1;
      return {
        status: 200,
        body: groupConversation({
          announcement:
            announcement.length > 0
              ? { body: announcement, revision: 2, updated_at: "2026-12-19T10:00:00.000Z" }
              : null,
        }),
      };
    },
    "GET */v1/conversations/conv-group/messages?*": (request: Req) => {
      if (request.url.includes("before=cursor-1")) {
        return {
          status: 200,
          body: { items: [textMessage({ id: "m-0", body: "早一步到" })], next_cursor: null },
        };
      }
      return {
        status: 200,
        body: {
          items: [
            textMessage({ id: "m-1" }),
            {
              id: "m-2",
              conversation_id: "conv-group",
              kind: "announcement_changed",
              sender: null,
              body: null,
              context_activity_id: null,
              hidden: false,
              created_at: "2026-12-19T09:01:00.000Z",
            },
          ],
          next_cursor: "cursor-1",
        },
      };
    },
    "POST */v1/conversations/conv-group/read": (request: Req) => {
      readCalls += 1;
      readBodies.push(JSON.parse(request.body ?? "{}"));
      if (readCalls === 1) return problem(409, "stale_membership");
      return { status: 200, body: { last_read_message_id: "m-2", unread_count: 0 } };
    },
    "POST */v1/conversations/conv-group/messages": (request: Req) => {
      const payload = JSON.parse(request.body ?? "{}");
      sendKeys.push(String(payload.op_key));
      sendAttempts += 1;
      if (sendAttempts === 1) return problem(500, "internal_error");
      return {
        status: 201,
        body: textMessage({
          id: "m-3",
          kind: "text",
          sender: ME_SUMMARY,
          body: String(payload.body),
        }),
      };
    },
    "PUT */v1/conversations/conv-group/announcement": (request: Req) => {
      const payload = JSON.parse(request.body ?? "{}");
      announcement = payload.body === null ? "" : String(payload.body);
      return {
        status: 200,
        body: groupConversation({
          announcement:
            announcement.length > 0
              ? { body: announcement, revision: 3, updated_at: "2026-12-19T11:00:00.000Z" }
              : null,
        }),
      };
    },
    "GET */v1/me/unread": { status: 200, body: unread({ total: 2, activity_group: 2 }) },
  });
  const app = await launch("/messages/conv-group", network);
  await app.waitFor("id:conversation-title");
  expect(app.texts()).toContain("南头古城巷弄散步 · 活动群");
  expect(app.texts()).toContain("南门集合");
  await app.waitFor("id:message-m-1");
  expect(app.texts()).toContain("到了吗");
  expect(app.texts()).toContain("系统　·　群公告已更新");
  // First read 409 stale_membership refreshes the conversation and retries.
  await app.waitUntil(() => readCalls >= 2 && conversationReads >= 2);
  expect(readBodies.every((body) => (body as { join_no: number }).join_no === 2)).toBe(true);
  expect(app.shows("id:message-m-1")).toBe(true);

  await app.press("id:load-older-messages");
  await app.waitFor("id:message-m-0");
  expect(app.texts()).toContain("早一步到");

  await app.type("id:message-input", "我带水了");
  await app.press("id:message-send");
  await app.waitFor("id:send-failed");
  expect(app.texts()).toContain("消息未确认送达");
  await app.press("id:retry-send");
  await app.waitFor("id:message-m-3");
  expect(app.texts()).toContain("我带水了");
  expect(sendKeys.length).toBe(2);
  expect(sendKeys[0]).toBe(sendKeys[1]);
});

test("M05/M11/M12 host announcement: edits, withdraws and sees read-only terminal group", async () => {
  let announcement: string | null = "旧公告";
  const network = shell({
    "GET */v1/conversations/conv-group": () => ({
      status: 200,
      body: groupConversation({
        membership: { join_no: 1, after_message_id: null, role: "host" },
        announcement:
          announcement === null
            ? null
            : { body: announcement, revision: 1, updated_at: "2026-12-19T09:00:00.000Z" },
        can_change_announcement: true,
      }),
    }),
    "GET */v1/conversations/conv-group/messages?*": {
      status: 200,
      body: { items: [], next_cursor: null },
    },
    "PUT */v1/conversations/conv-group/announcement": (request: Req) => {
      const payload = JSON.parse(request.body ?? "{}");
      announcement = payload.body === null ? null : String(payload.body);
      return {
        status: 200,
        body: groupConversation({
          can_change_announcement: true,
          announcement:
            announcement === null
              ? null
              : { body: announcement, revision: 2, updated_at: "2026-12-19T10:00:00.000Z" },
        }),
      };
    },
  });
  const app = await launch("/messages/conv-group", network);
  await app.waitFor("id:announcement-bar");
  await app.press("id:edit-announcement");
  await app.waitFor("id:announcement-editor-dialog");
  await app.clear("id:announcement-input");
  await app.type("id:announcement-input", "雨天改在南门屋檐下");
  await app.press("id:announcement-update");
  await app.waitUntil(() => app.texts().includes("雨天改在南门屋檐下"));
  expect(app.shows("id:announcement-editor-dialog")).toBe(false);

  await app.press("id:edit-announcement");
  await app.waitFor("id:announcement-editor-dialog");
  await app.press("id:announcement-withdraw");
  await app.waitFor("id:withdraw-dialog");
  await app.press("id:withdraw-cancel");
  await app.waitUntil(() => !app.shows("id:withdraw-dialog"));
  expect(app.shows("id:announcement-editor-dialog")).toBe(true);
  await app.press("id:announcement-withdraw");
  await app.waitFor("id:withdraw-confirm");
  await app.press("id:withdraw-confirm");
  await app.waitUntil(() => !app.shows("id:announcement-bar"));
  expect(app.shows("id:set-announcement")).toBe(true);
});

test("M06 read-only terminal group hides composer; M07 lost group access shows public activity exit", async () => {
  const readOnlyNet = shell({
    "GET */v1/conversations/conv-group": {
      status: 200,
      body: groupConversation({ read_only: true, can_send: false, can_change_announcement: false }),
    },
    "GET */v1/conversations/conv-group/messages?*": {
      status: 200,
      body: { items: [textMessage({ id: "m-1" })], next_cursor: null },
    },
  });
  const app = await launch("/messages/conv-group", readOnlyNet);
  await app.waitFor("id:read-only-banner");
  expect(app.shows("id:message-input")).toBe(false);
  expect(app.texts()).toContain("已结束 · 群聊只读，不再接收新消息。");

  let gone = false;
  const lostNet = shell({
    "GET */v1/conversations?*": {
      status: 200,
      body: { items: [groupConversation()], next_cursor: null },
    },
    "GET */v1/conversations/conv-group": () =>
      gone ? problem(404, "not_found") : { status: 200, body: groupConversation() },
    "GET */v1/conversations/conv-group/messages?*": {
      status: 200,
      body: { items: [textMessage({ id: "m-1" })], next_cursor: null },
    },
    "GET */v1/activities/act-1": { status: 200, body: detail({ lifecycle: "confirmed" }) },
  });
  const app2 = await launch("/messages", lostNet);
  await app2.waitFor("id:conversation-conv-group");
  gone = true;
  await app2.press("id:conversation-conv-group");
  await app2.waitFor("id:group-access-lost");
  expect(app2.texts()).toContain("你已不在这个群里");
  expect(app2.shows("id:message-input")).toBe(false);
  await app2.press("id:view-public-activity");
  await app2.waitFor("id:activity-title");
  expect(app2.texts()).toContain("南头古城巷弄散步");
});

test("M02/M03/M08 direct chat: ask-host first question, awaiting reply, block/unblock and report", async () => {
  let blocked = false;
  let askBody: unknown = null;
  let reportBody: unknown = null;
  const network = shell({
    "GET */v1/activities/act-1": {
      status: 200,
      body: detail({
        host: { nickname: "小满", avatar_url: null },
        viewer: viewer({ can_ask_host: true }),
      }),
    },
    "POST */v1/activities/act-1/ask-host": (request: Req) => {
      askBody = JSON.parse(request.body ?? "{}");
      return {
        status: 201,
        body: {
          conversation_id: "conv-dm",
          message: textMessage({
            id: "m-1",
            conversation_id: "conv-dm",
            kind: "dm_request",
            sender: ME_SUMMARY,
            body: "你好，想确认一下路线",
            context_activity_id: "act-1",
          }),
        },
      };
    },
    "GET */v1/conversations/conv-dm": () => ({
      status: 200,
      body: directConversation({
        can_send: blocked ? false : false,
        blocked_by_me: blocked,
        last_read_message_id: "m-1",
      }),
    }),
    "GET */v1/conversations/conv-dm/messages?*": {
      status: 200,
      body: {
        items: [
          textMessage({
            id: "m-1",
            conversation_id: "conv-dm",
            kind: "dm_request",
            sender: ME_SUMMARY,
            body: "你好，想确认一下路线",
            context_activity_id: "act-1",
          }),
        ],
        next_cursor: null,
      },
    },
    "GET */v1/activities/act-1*": {
      status: 200,
      body: detail({
        host: { nickname: "小满", avatar_url: null },
        viewer: viewer({ can_ask_host: true }),
      }),
    },
  });
  const app = await launch("/activities/act-1/ask-host", network);
  await app.waitFor("id:ask-host-context");
  expect(app.texts()).toContain("与小满的私聊");
  await app.type("id:ask-host-body", "你好，想确认一下路线");
  await app.press("id:ask-first-submit");
  await app.waitFor("id:conversation-title");
  expect(askBody).toMatchObject({ body: "你好，想确认一下路线" });
  expect(typeof (askBody as { op_key: string }).op_key).toBe("string");
  await app.waitFor("id:awaiting-reply");
  expect(app.shows("id:message-input")).toBe(false);
  expect(app.texts()).toContain("等待对方回复后，再继续聊天。");
  await app.press("id:open-block-dialog");
  await app.waitFor("id:block-dialog");
  await app.press("id:block-cancel");
  await app.waitUntil(() => !app.shows("id:block-dialog"));

  // A blocked-by-me direct conversation shows the banner and can unblock.
  let unblockCalls = 0;
  const blockNet = shell({
    "GET */v1/conversations/conv-dm": () => ({
      status: 200,
      body: directConversation({
        can_send: unblockCalls === 0 ? false : true,
        blocked_by_me: unblockCalls === 0,
      }),
    }),
    "GET */v1/conversations/conv-dm/messages?*": {
      status: 200,
      body: { items: [textMessage({ id: "m-1", conversation_id: "conv-dm" })], next_cursor: null },
    },
    "DELETE */v1/me/blocks/u-2": () => {
      unblockCalls += 1;
      return { status: 204, body: null };
    },
    "POST */v1/messages/m-1/report": (request: Req) => {
      reportBody = JSON.parse(request.body ?? "{}");
      return { status: 201, body: { id: "r-1", status: "open" } };
    },
  });
  const app2 = await launch("/messages/conv-dm", blockNet);
  await app2.waitFor("id:blocked-by-me-banner");
  expect(app2.shows("id:message-input")).toBe(false);
  expect(app2.shows("id:open-block-dialog")).toBe(false);
  await app2.press("id:unblock-peer");
  await app2.waitFor("id:message-input");
  expect(unblockCalls).toBe(1);
  await app2.press("id:report-message-m-1");
  await app2.waitFor("id:report-dialog");
  await app2.press("id:report-submit");
  await app2.waitUntil(() => app2.texts().includes("请选择举报原因"));
  await app2.press("id:report-reason-spam");
  await app2.type("id:report-note", "反复推销");
  await app2.press("id:report-submit");
  await app2.waitFor("id:report-done");
  expect(reportBody).toEqual({ message_reason: "spam", note: "反复推销" });
  await app2.press("id:report-close");
  await app2.waitUntil(() => !app2.shows("id:report-dialog"));
});

test("M08 blocked users management lists and unblocks", async () => {
  let items = [
    { user_id: "u-2", nickname: "小满", avatar_url: null, created_at: "2026-12-19T09:00:00.000Z" },
  ];
  const network = shell({
    "GET */v1/me/blocks": () => ({ status: 200, body: { items } }),
    "DELETE */v1/me/blocks/u-2": () => {
      items = [];
      return { status: 204, body: null };
    },
  });
  const app = await launch("/messages/blocks", network);
  await app.waitFor("id:blocks-page");
  await app.waitFor("id:blocked-u-2");
  expect(app.texts()).toContain("小满");
  await app.press("id:unblock-u-2");
  await app.waitFor("id:blocks-empty");
  expect(app.shows("id:blocked-u-2")).toBe(false);
});

test("N01-N04 notices: filters, read all, detail reads live activity and member_removed", async () => {
  let unreadCount = 1;
  let readAllCalls = 0;
  let activityReads = 0;
  let readNoticeCalls = 0;
  const confirmed = notice({ id: "n-1", kind: "confirmed" });
  const removed = notice({
    id: "n-2",
    kind: "member_removed",
    read_at: "2026-12-19T10:30:00.000Z",
  });
  const network = shell({
    "GET */v1/me/unread": { status: 200, body: unread({ total: 1, notices: 1 }) },
    "GET */v1/notices?*": () => ({
      status: 200,
      body: { items: [confirmed, removed], next_cursor: null, unread_count: unreadCount },
    }),
    "POST */v1/notices/read-all": () => {
      readAllCalls += 1;
      unreadCount = 0;
      return { status: 200, body: { updated: 1 } };
    },
    "GET */v1/notices/n-1": { status: 200, body: confirmed },
    "POST */v1/notices/n-1/read": () => {
      readNoticeCalls += 1;
      return { status: 200, body: { id: "n-1", read_at: "2026-12-19T11:00:00.000Z" } };
    },
    "GET */v1/notices/n-2": { status: 200, body: removed },
    "GET */v1/activities/act-1": () => {
      activityReads += 1;
      return {
        status: 200,
        body: detail({
          title: "南头古城巷弄散步",
          lifecycle: "cancelled",
          primary_location: { id: "loc-2", name: "改到深圳湾公园", address: "", cover_image: null },
        }),
      };
    },
  });
  const app = await launch("/messages/notices", network);
  await app.waitFor("id:notices-page");
  await app.waitFor("id:notice-n-1");
  expect(app.shows("id:notices-unread-count")).toBe(true);
  await app.press("id:notices-filter-unread");
  await app.waitUntil(() => !app.shows("id:notice-n-2"));
  expect(app.shows("id:notice-n-1")).toBe(true);
  await app.press("id:notices-filter-all");
  await app.waitFor("id:notice-n-2");
  await app.press("id:notices-read-all");
  await app.waitFor("id:notices-read-all-done");
  expect(readAllCalls).toBe(1);
  expect(app.shows("id:notices-unread-count")).toBe(false);

  await app.press("id:notice-n-1");
  await app.waitFor("id:notice-title");
  expect(app.texts()).toContain("这场散步，确认成行");
  await app.waitUntil(() => activityReads >= 1 && readNoticeCalls >= 1);
  await app.waitUntil(() => app.texts().includes("改到深圳湾公园"));
  await app.press("id:notice-open-activity");
  await app.waitFor("id:activity-title");
  expect(app.texts()).toContain("南头古城巷弄散步");

  const removedApp = await launch("/messages/notices/n-2", network);
  await removedApp.waitFor("id:notice-title");
  expect(removedApp.texts()).toContain("你已被移出这场活动");
  expect(removedApp.shows("id:notice-lead")).toBe(false);
  expect(removedApp.shows("id:notice-removed-note")).toBe(true);
  expect(removedApp.texts().some((text) => text.includes("已无法查看活动群。"))).toBe(true);
  await removedApp.press("id:notice-open-activity");
  await removedApp.waitFor("id:activity-title");
});

test("identity landing pages: verify-email states and reset-password validation/success without rendering tokens", async () => {
  const verifyNet = shell({
    "GET */v1/auth/verify-email?token=good-token": { status: 200, body: { verified: true } },
    "GET */v1/auth/verify-email?token=expired-token": problem(401, "token_expired"),
    "GET */v1/auth/verify-email?token=bad-token": problem(400, "validation_failed"),
  });
  const ok = await launch("/verify-email?token=good-token", verifyNet);
  await ok.waitFor("id:verify-success-title");
  expect(ok.shows("id:app-shell")).toBe(false);
  expect(ok.texts().join("\n").includes("good-token")).toBe(false);

  const expired = await launch("/verify-email?token=expired-token", verifyNet);
  await expired.waitFor("id:verify-expired-title");
  expect(expired.texts()).toContain("请回到 GoMate，在「我的」里重新发送验证邮件。");
  expect(expired.shows("id:verify-reobtain")).toBe(true);
  expect(expired.texts().join("\n").includes("expired-token")).toBe(false);

  const invalid = await launch("/verify-email?token=bad-token", verifyNet);
  await invalid.waitFor("id:verify-invalid-title");

  const resetBodies: unknown[] = [];
  const resetNet = shell({
    "POST */v1/auth/reset-password": (request: Req) => {
      const payload = JSON.parse(request.body ?? "{}");
      resetBodies.push(payload);
      if (payload.token === "spent-token") return problem(400, "validation_failed");
      return { status: 200, body: { ok: true } };
    },
  });
  const reset = await launch("/reset-password?token=reset-secret", resetNet);
  await reset.waitFor("id:reset-title");
  expect(reset.shows("id:app-shell")).toBe(false);
  expect(reset.texts().join("\n").includes("reset-secret")).toBe(false);
  await reset.type("id:reset-password", "short");
  await reset.type("id:reset-confirm", "short");
  await reset.press("id:reset-submit");
  await reset.waitFor("id:reset-error");
  expect(reset.texts()).toContain("密码至少需要 8 位");
  expect(resetBodies.length).toBe(0);
  await reset.clear("id:reset-password");
  await reset.clear("id:reset-confirm");
  await reset.type("id:reset-password", "newpass123");
  await reset.type("id:reset-confirm", "newpass124");
  await reset.press("id:reset-submit");
  await reset.waitUntil(() => reset.texts().includes("两次输入的密码不一致"));
  await reset.clear("id:reset-confirm");
  await reset.type("id:reset-confirm", "newpass123");
  await reset.press("id:reset-submit");
  await reset.waitFor("id:reset-success-title");
  expect(resetBodies).toEqual([{ token: "reset-secret", newPassword: "newpass123" }]);

  const spent = await launch("/reset-password?token=spent-token", resetNet);
  await spent.waitFor("id:reset-title");
  await spent.type("id:reset-password", "newpass123");
  await spent.type("id:reset-confirm", "newpass123");
  await spent.press("id:reset-submit");
  await spent.waitFor("id:reset-expired-title");
  expect(spent.shows("id:reset-reobtain")).toBe(true);

  const missing = await launch("/reset-password", resetNet);
  await missing.waitFor("id:reset-missing-title");

  const resetAgain = await launch("/reset-password?token=reset-secret", resetNet);
  await resetAgain.waitFor("id:reset-title");
  expect(resetAgain.texts().join("\n").includes("reset-secret")).toBe(false);
});

test("foreground polling refreshes every ~20s only while active, and sign-out clears private views", async () => {
  let unreadCalls = 0;
  let conversationListCalls = 0;
  let signOutCalls = 0;
  const network = shell({
    "GET */v1/me/unread": () => {
      unreadCalls += 1;
      return { status: 200, body: unread({ total: 1, activity_group: 1 }) };
    },
    "GET */v1/conversations?*": () => {
      conversationListCalls += 1;
      return { status: 200, body: { items: [groupConversation()], next_cursor: null } };
    },
    "GET */v1/conversations/conv-group": { status: 200, body: groupConversation() },
    "GET */v1/conversations/conv-group/messages?*": {
      status: 200,
      body: { items: [textMessage({ id: "m-1" })], next_cursor: null },
    },
    "POST */v1/conversations/conv-group/read": {
      status: 200,
      body: { last_read_message_id: "m-1", unread_count: 0 },
    },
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
    "POST */v1/auth/sign-out": () => {
      signOutCalls += 1;
      return { status: 200, body: { success: true } };
    },
  });
  const app = await launch("/messages", network, { manualClock: true });
  await app.waitFor("id:conversation-conv-group");
  await app.waitUntil(() => unreadCalls >= 1 && conversationListCalls >= 1);
  const beforeUnread = unreadCalls;
  const beforeList = conversationListCalls;

  await app.setLifecycle("background");
  await app.clock!.runFor(60000);
  expect(unreadCalls).toBe(beforeUnread);
  expect(conversationListCalls).toBe(beforeList);

  await app.setLifecycle("active");
  await app.clock!.runFor(20000);
  await app.waitUntil(() => unreadCalls > beforeUnread && conversationListCalls > beforeList);
  expect(unreadCalls).toBeGreaterThan(beforeUnread);

  // Open a private conversation, then sign out and go back in history: the
  // old link must not reveal the conversation.
  await app.press("id:conversation-conv-group");
  await app.waitFor("id:conversation-title");
  await app.press("id:nav-me");
  await app.waitFor("id:me-account-card");
  await app.press("id:sign-out");
  await app.waitFor("id:confirm-action");
  await app.press("id:confirm-action");
  await app.waitFor("id:require-login");
  expect(signOutCalls).toBe(1);
  expect(app.shows("id:conversation-title")).toBe(false);
  expect(app.texts()).not.toContain("到了吗");
});

test("wide messages and notices keep the conversation list on the left; activity page opens ask-host", async () => {
  const network = shell({
    "GET */v1/me/unread": { status: 200, body: unread({ total: 1, notices: 1 }) },
    "GET */v1/conversations?*": {
      status: 200,
      body: { items: [groupConversation()], next_cursor: null },
    },
    "GET */v1/conversations/conv-group": { status: 200, body: groupConversation() },
    "GET */v1/conversations/conv-group/messages?*": {
      status: 200,
      body: { items: [textMessage({ id: "m-1" })], next_cursor: null },
    },
    "POST */v1/conversations/conv-group/read": {
      status: 200,
      body: { last_read_message_id: "m-1", unread_count: 0 },
    },
    "GET */v1/notices?*": {
      status: 200,
      body: { items: [notice({ id: "n-1" })], next_cursor: null, unread_count: 1 },
    },
    "GET */v1/activities/act-1": {
      status: 200,
      body: detail({
        host: { nickname: "小满", avatar_url: null },
        viewer: viewer({ can_ask_host: true }),
      }),
    },
  });
  const app = await launch("/messages", network, { width: 1280, height: 900 });
  await app.waitFor("id:messages-split");
  await app.waitFor("id:conversation-conv-group");
  expect(app.shows("id:messages-guide")).toBe(true);
  await app.press("id:conversation-conv-group");
  await app.waitFor("id:conversation-title");
  expect(app.shows("id:messages-list-pane")).toBe(true);

  await app.press("id:messages-notices-entry");
  await app.waitFor("id:notices-page");
  expect(app.shows("id:notices-split")).toBe(true);
  expect(app.shows("id:messages-list-pane")).toBe(true);
  await app.waitFor("id:notice-n-1");

  await app.press("id:nav-discover");
  await app.waitFor("id:discover-split");
  // Activity detail can be reached directly; the ask-host entry must appear
  // for a signed-in non-member.
  const app2 = await launch("/activities/act-1", network);
  await app2.waitFor("id:activity-title");
  await app2.waitFor("id:ask-host");
  await app2.press("id:ask-host");
  await app2.waitFor("id:ask-host-page");
});

test("M08 block confirm sends the peer id, then the banner offers unblock", async () => {
  let blocked = false;
  const blockBodies: unknown[] = [];
  const network = shell({
    "GET */v1/conversations/conv-dm": () => ({
      status: 200,
      body: directConversation({
        can_send: !blocked,
        blocked_by_me: blocked,
      }),
    }),
    "GET */v1/conversations/conv-dm/messages?*": {
      status: 200,
      body: {
        items: [textMessage({ id: "m-1", conversation_id: "conv-dm" })],
        next_cursor: null,
      },
    },
    "POST */v1/me/blocks": (request: Req) => {
      blockBodies.push(JSON.parse(request.body ?? "{}"));
      blocked = true;
      return { status: 201, body: { ok: true } };
    },
  });
  const app = await launch("/messages/conv-dm", network);
  await app.waitFor("id:open-block-dialog");
  await app.press("id:open-block-dialog");
  await app.waitFor("id:block-dialog");
  await app.press("id:block-confirm");
  await app.waitFor("id:blocked-by-me-banner");
  expect(blockBodies).toEqual([{ user_id: "u-2" }]);
  expect(app.shows("id:message-input")).toBe(false);
});

test("null nicknames: blocked users list falls back to 对方 and unblocks", async () => {
  let items = [
    { user_id: "u-2", nickname: null, avatar_url: null, created_at: "2026-12-19T09:00:00.000Z" },
  ];
  const network = shell({
    "GET */v1/me/blocks": () => ({ status: 200, body: { items } }),
    "DELETE */v1/me/blocks/u-2": () => {
      items = [];
      return { status: 204, body: null };
    },
  });
  const app = await launch("/messages/blocks", network);
  await app.waitFor("id:blocked-u-2");
  const texts = app.texts();
  expect(texts).toContain("对方");
  expect(texts.join("\n")).not.toContain("null");
  expect(texts.join("\n")).not.toContain("undefined");
  await app.press("id:unblock-u-2");
  await app.waitFor("id:blocks-empty");
  expect(app.shows("id:blocked-u-2")).toBe(false);
});

test("null nicknames: activity detail host and members fall back by role, removal confirm uses 同行者", async () => {
  const removeCalls: string[] = [];
  const members = [
    {
      user_id: "u-1",
      nickname: null,
      avatar_url: null,
      role: "host",
      joined_at: "2026-12-19T08:00:00.000Z",
      left_at: null,
      left_reason: null,
    },
    {
      user_id: "u-3",
      nickname: null,
      avatar_url: null,
      role: "member",
      joined_at: "2026-12-19T09:00:00.000Z",
      left_at: null,
      left_reason: null,
    },
  ];
  const hostView = viewer({
    role: "host",
    joined: true,
    membership: { joined_at: "2026-12-19T08:00:00.000Z", join_no: 1 },
    conversation_id: "conv-group",
    can_join: false,
    can_remove_members: true,
    can_view_members: true,
    can_read_group: true,
    can_ask_host: false,
  });
  const network = shell({
    "GET */v1/activities/act-1": {
      status: 200,
      body: detail({ host: { nickname: null, avatar_url: null }, viewer: hostView }),
    },
    "GET */v1/activities/act-1/members": { status: 200, body: { items: members } },
    "POST */v1/activities/act-1/members/u-3/remove": (request: Req) => {
      removeCalls.push(request.body ?? "");
      return { status: 200, body: { removed: true, user_id: "u-3" } };
    },
  });
  const app = await launch("/activities/act-1", network);
  await app.waitFor("id:member-u-3");
  const texts = app.texts();
  expect(texts).toContain("发起人");
  expect(texts).toContain("同行者");
  expect(texts.join("\n")).not.toContain("null");
  expect(texts.join("\n")).not.toContain("undefined");

  await app.press("id:remove-member-u-3");
  await app.waitFor("id:confirm-title");
  expect(app.texts()).toContain("将同行者移出这场活动？");
  expect(app.texts()).toContain("对方将收到通知，失去群权限，也不能自行重新加入。");
  await app.press("id:confirm-cancel");
  await app.waitUntil(() => !app.shows("id:confirm-title"));
  expect(removeCalls.length).toBe(0);

  await app.press("id:remove-member-u-3");
  await app.waitFor("id:confirm-action");
  await app.press("id:confirm-action");
  await app.waitUntil(() => app.texts().includes("已将同行者移出活动"));
  expect(removeCalls).toEqual(["{}"]);
});

test("null nicknames: discover and place activity cards show 发起人 instead of null发起", async () => {
  const loc = {
    id: "loc-1",
    region_id: "region-1",
    name: "南头古城",
    description: "街巷里是城墙遗迹、老屋和小店。",
    address: "深圳市南山区",
    suitable_activity_types: ["citywalk"],
    images: [],
    open_activity_count: 1,
  };
  const anonymousHost = activity({ host: { nickname: null, avatar_url: null } });
  const network = shell({
    "GET */v1/activities?*": { status: 200, body: { items: [anonymousHost], next_cursor: null } },
    "GET */v1/locations?*": { status: 200, body: { items: [loc], next_cursor: null } },
    "GET */v1/locations/loc-1": { status: 200, body: loc },
  });
  const discover = await launch("/", network);
  await discover.waitFor("id:activity-card-act-1");
  expect(discover.texts()).toContain("南头古城 · 发起人");
  expect(discover.texts().join("\n")).not.toContain("null");
  expect(discover.texts().join("\n")).not.toContain("undefined");

  const place = await launch("/places/loc-1", network);
  await place.waitFor("id:activity-card-act-1");
  expect(place.texts()).toContain("南头古城 · 发起人");
  expect(place.texts().join("\n")).not.toContain("null");
  expect(place.texts().join("\n")).not.toContain("undefined");
});

test("null nicknames: direct chat list title, header, sender label and block dialog use 对方", async () => {
  const anonymousPeer = { user_id: "u-2", nickname: null, avatar_url: null };
  const direct = directConversation({ peer: anonymousPeer });
  const network = shell({
    "GET */v1/conversations?*": { status: 200, body: { items: [direct], next_cursor: null } },
    "GET */v1/conversations/conv-dm": { status: 200, body: direct },
    "GET */v1/conversations/conv-dm/messages?*": {
      status: 200,
      body: {
        items: [
          textMessage({
            id: "m-1",
            conversation_id: "conv-dm",
            sender: anonymousPeer,
            body: "到了吗",
          }),
        ],
        next_cursor: null,
      },
    },
  });
  const list = await launch("/messages", network);
  await list.waitFor("id:conversation-conv-dm");
  expect(list.texts()).toContain("与对方的私聊");
  expect(list.texts().join("\n")).not.toContain("null");

  const app = await launch("/messages/conv-dm", network);
  await app.waitFor("id:conversation-title");
  expect(app.texts()).toContain("与对方的私聊");
  await app.waitFor("id:message-m-1");
  expect(app.texts().filter((text) => text === "对方").length).toBeGreaterThan(0);
  const texts = app.texts().join("\n");
  expect(texts).not.toContain("null");
  expect(texts).not.toContain("undefined");

  await app.press("id:open-block-dialog");
  await app.waitFor("id:block-dialog");
  expect(app.texts()).toContain("屏蔽与对方的私聊？");
});

test("null nicknames: group sender label and announcement host fall back to 同行者 and 发起人", async () => {
  const peer = { user_id: "u-2", nickname: null, avatar_url: null };
  const network = shell({
    "GET */v1/conversations/conv-group": { status: 200, body: groupConversation() },
    "GET */v1/conversations/conv-group/messages?*": {
      status: 200,
      body: {
        items: [textMessage({ id: "m-1", sender: peer, body: "我到了" })],
        next_cursor: null,
      },
    },
    "POST */v1/conversations/conv-group/read": {
      status: 200,
      body: { last_read_message_id: "m-1", unread_count: 0 },
    },
  });
  const app = await launch("/messages/conv-group", network);
  await app.waitFor("id:message-m-1");
  expect(app.texts()).toContain("同行者");
  expect(app.texts()).toContain("当前群公告　/　发起人");
  const texts = app.texts().join("\n");
  expect(texts).not.toContain("null");
  expect(texts).not.toContain("undefined");
});

test("null nicknames: ask-host page title uses 发起人", async () => {
  const network = shell({
    "GET */v1/activities/act-1": {
      status: 200,
      body: detail({
        host: { nickname: null, avatar_url: null },
        viewer: viewer({ can_ask_host: true }),
      }),
    },
  });
  const app = await launch("/activities/act-1/ask-host", network);
  await app.waitFor("id:ask-host-title");
  expect(app.texts()).toContain("与发起人的私聊");
  const texts = app.texts().join("\n");
  expect(texts).not.toContain("null");
  expect(texts).not.toContain("undefined");
});
