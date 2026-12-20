import { expect, open, test } from "nsh/test";
import type { Conversation } from "@gomate/app/types";

const ORIGIN = "https://gomate.test";
const CITY = { id: "city-sz", name: "深圳市" };
const TAG_1 = { id: "tag-1", name: "古建" };

type Net = NonNullable<NonNullable<Parameters<typeof open>[1]>["network"]>;
type App = Awaited<ReturnType<typeof launch>>;

interface TreeNode {
  type?: string | null;
  children?: TreeNode[] | null;
}

const SESSION = { user: { id: "u-1", email: "linmo@example.com", nickname: "林默" } };

function directConversation(
  peer: Conversation["peer"],
  overrides: Partial<Conversation> = {},
): Conversation {
  return {
    id: "conv-dm",
    kind: "direct",
    activity_id: null,
    activity: null,
    peer,
    announcement: null,
    membership: null,
    last_read_message_id: "m-1",
    first_unread_message_id: null,
    unread_count: 0,
    last_message: null,
    can_send: true,
    can_change_announcement: false,
    read_only: false,
    blocked_by_me: false,
    blocked_me: false,
    created_at: "2026-12-19T09:00:00.000Z",
    ...overrides,
  };
}

function profile(overrides: Record<string, unknown> = {}) {
  return {
    user_id: "u-1",
    name: "linmo",
    nickname: "林默",
    email: "linmo@example.com",
    email_verified: true,
    avatar_url: null,
    bio: null,
    gender: null,
    role: "user",
    status: "active",
    created_at: "2026-12-19T08:00:00.000Z",
    ...overrides,
  };
}

function shell(overrides: Record<string, unknown> = {}) {
  return {
    "GET */v1/auth/get-session": { status: 200, body: SESSION },
    "GET */v1/me/unread": {
      status: 200,
      body: { total: 0, direct: 0, activity_group: 0, notices: 0 },
    },
    "GET */v1/cities": { status: 200, body: { items: [CITY] } },
    "GET */v1/tags": { status: 200, body: { items: [TAG_1] } },
    "GET */v1/conversations?*": { status: 200, body: { items: [], next_cursor: null } },
    "GET */v1/notices?*": { status: 200, body: { items: [], next_cursor: null, unread_count: 0 } },
    ...overrides,
  };
}

async function launch(start: string, network: Net, width = 390) {
  return open("./oauth-test-entry.tsx", {
    platform: "web",
    width,
    height: 844,
    host: { params: { api_base: ORIGIN, start } },
    network,
  });
}

function imageCount(app: App): number {
  let count = 0;
  const walk = (nodes: TreeNode[]) => {
    for (const node of nodes) {
      if (node.type === "image") count += 1;
      if (Array.isArray(node.children)) walk(node.children);
    }
  };
  walk(app.layoutTree() as unknown as TreeNode[]);
  return count;
}

test("avatar_url null: the avatar renders the generated image with the initial fallback", async () => {
  const peer = { user_id: "u-2", nickname: "小满", avatar_url: null };
  const network = shell({
    "GET */v1/conversations?*": {
      status: 200,
      body: { items: [directConversation(peer)], next_cursor: null },
    },
  });
  const app = await launch("/messages", network);
  await app.waitFor("id:conversation-conv-dm");
  // The image slot is present (headless images never finish loading, so the
  // initial fallback stays on screen).
  expect(imageCount(app)).toBe(1);
  expect(app.texts()).toContain("小");
  expect(app.texts()).toContain("与小满的私聊");
});

test("explicit avatar_url keeps the image slot and the initial fallback", async () => {
  const peer = {
    user_id: "u-2",
    nickname: "小满",
    avatar_url: "https://cdn.example.com/avatars/xiaoman.svg",
  };
  const network = shell({
    "GET */v1/conversations?*": {
      status: 200,
      body: { items: [directConversation(peer)], next_cursor: null },
    },
  });
  const app = await launch("/messages", network);
  await app.waitFor("id:conversation-conv-dm");
  expect(imageCount(app)).toBe(1);
  expect(app.texts()).toContain("小");
});

test("failed avatar image keeps the initial fallback", async () => {
  const peer = { user_id: "u-2", nickname: "小满", avatar_url: null };
  const network = shell({
    "GET */v1/conversations?*": {
      status: 200,
      body: { items: [directConversation(peer)], next_cursor: null },
    },
  });
  const app = await launch("/messages", network);
  await app.waitFor("id:conversation-conv-dm");
  await app.failImages(`${ORIGIN}/v1/avatars/*`);
  expect(app.texts()).toContain("小");
});

test("peer without user id shows the initial fallback and renders no image", async () => {
  const network = shell({
    "GET */v1/conversations?*": {
      status: 200,
      body: { items: [directConversation(null)], next_cursor: null },
    },
  });
  const app = await launch("/messages", network);
  await app.waitFor("id:conversation-conv-dm");
  expect(imageCount(app)).toBe(0);
  expect(app.texts()).toContain("对");
});

test("self avatar (me page and wide sidebar) uses the generated image with the initial fallback", async () => {
  const network = shell({
    "GET */v1/me": { status: 200, body: profile() },
  });
  const app = await launch("/me", network, 1280);
  await app.waitFor("id:profile-form");
  // Me card + wide sidebar account.
  expect(imageCount(app)).toBe(2);
  expect(app.texts()).toContain("林");
  expect(app.texts()).toContain("林默");
});

test("self avatar falls back to the initial without an image on narrow me page when no session id", async () => {
  const network = shell({
    "GET */v1/auth/get-session": {
      status: 200,
      body: { user: { email: "linmo@example.com", nickname: "林默" } },
    },
    "GET */v1/me": { status: 200, body: profile({ user_id: null }) },
  });
  const app = await launch("/me", network, 390);
  await app.waitFor("id:profile-form");
  expect(imageCount(app)).toBe(0);
  expect(app.texts()).toContain("林");
});
