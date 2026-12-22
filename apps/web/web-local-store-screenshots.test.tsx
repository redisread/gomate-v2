import { expect, open, test } from "nsh/test";
import type { Conversation, Message } from "@gomate/app/types";
import { makeGroupConversation, makeMessage } from "./local-store-fixtures";

/**
 * Screenshot evidence for the Web local-store host (task #76, PR 3). The entry
 * uses `createWebLocalStoreHost`: IndexedDB when the platform provides it,
 * memory fallback otherwise. Run with
 * `nsh test --target web --filter web-local-store-screenshots`
 * to draw PNGs into apps/web/.nsh/web-screenshots.
 */
const ORIGIN = "https://gomate.test";
const SHOT_DIR = ".nsh/web-screenshots";
const SYNCED_AT = "2026-12-20T00:00:00.000Z";
const CITY = { id: "city-sz", name: "深圳市" };
const TAG_1 = { id: "tag-1", name: "古建" };
const PEER = { user_id: "u-2", nickname: "小满", avatar_url: null };

type Req = { method: string; url: string; body?: string | null };
type Net = NonNullable<NonNullable<Parameters<typeof open>[1]>["network"]>;
type App = Awaited<ReturnType<typeof open>>;

let canCapture = true;
async function capture(app: App, name: string): Promise<void> {
  if (!canCapture) return;
  try {
    await app.wait(300);
    await app.screenshot(`${SHOT_DIR}/${name}`);
  } catch {
    canCapture = false;
  }
}

function unread() {
  return { total: 0, direct: 0, activity_group: 0, notices: 0 };
}

function group(): Conversation {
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
  });
}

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

test("web-local-store-screenshots: offline readable, queued pending, recovered", async () => {
  const userId = `u-web-shot-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
  const meSummary = { user_id: userId, nickname: "林默", avatar_url: null };
  let online = true;
  const attempts: string[] = [];
  const messages: Message[] = [message()];
  const net: Net = {
    "GET */v1/auth/get-session": {
      status: 200,
      body: { user: { id: userId, email: "linmo@example.com", nickname: "林默" } },
    },
    "GET */v1/me/unread": { status: 200, body: unread() },
    "GET */v1/me": {
      status: 200,
      body: {
        user_id: userId,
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
    "GET */v1/cities": { status: 200, body: { items: [CITY] } },
    "GET */v1/tags": { status: 200, body: { items: [TAG_1] } },
    "GET */v1/conversations?*": () =>
      online
        ? { status: 200, body: { items: [group()], next_cursor: null, synced_at: SYNCED_AT } }
        : { error: "offline" },
    "GET */v1/conversations/conv-group": () =>
      online ? { status: 200, body: group() } : { error: "offline" },
    "GET */v1/conversations/conv-group/messages?*": () =>
      online ? { status: 200, body: { items: messages, next_cursor: null } } : { error: "offline" },
    "POST */v1/conversations/conv-group/read": {
      status: 200,
      body: { last_read_message_id: "1", unread_count: 0 },
    },
    "POST */v1/conversations/conv-group/messages": (request: Req) => {
      const payload = JSON.parse(request.body ?? "{}");
      const opKey = String(payload.op_key);
      const body = String(payload.body);
      attempts.push(opKey);
      if (!online) return { error: "offline" };
      const id = String(messages.length + 1);
      const sent = message({
        id,
        sender: meSummary,
        body,
        created_at: "2026-12-19T09:10:00.000Z",
      });
      if (!messages.some((item) => item.body === body)) messages.push(sent);
      return { status: 201, body: sent };
    },
  };
  const app = await open("./local-app-test-entry.tsx", {
    platform: "web",
    width: 390,
    height: 844,
    host: {
      params: {
        api_base: ORIGIN,
        start: "/messages/conv-group",
        networkOverride: true,
        store: "web",
      },
    },
    network: net,
  });
  await app.waitFor("id:message-1");

  online = false;
  await app.host.send("online", false);
  await app.waitFor("id:offline-banner");
  await capture(app, "web-01-offline-readable.png");

  await app.type("id:message-input", "Web 本地队列消息");
  await app.press("id:message-send");
  await app.waitFor("id:outbox-list");
  expect(app.texts()).toContain("发送中…");
  await capture(app, "web-02-offline-queued.png");

  online = true;
  await app.host.send("online", true);
  await app.waitFor("id:message-2");
  await app.waitUntil(() => !app.shows("id:outbox-list"));
  expect(attempts.length).toBe(1);
  expect(app.texts().filter((text) => text === "Web 本地队列消息").length).toBe(1);
  await capture(app, "web-03-recovered.png");
}, 180_000);
