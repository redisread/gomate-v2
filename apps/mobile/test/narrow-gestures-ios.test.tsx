import type { App } from "nsh/test";
import type { TouchAction } from "nsh/test";
import { expect, open, test } from "nsh/test";
import type {
  ActivityDetail,
  ActivityPublic,
  Conversation,
  LocationPublic,
  Message,
  Notice,
} from "@gomate/app/types";
import type { TabKey } from "./native-tab-support";

/**
 * Real-touch evidence for the narrow mobile gestures (#50) on the iOS
 * Simulator (and the same assertions headless): bottom-tab swipes, left-edge
 * back swipes, vertical scrolling, and no mis-trigger with a dialog open.
 * Everything is offline: a fake runtime in the fixture and fixed `network`
 * stubs below. No live API, real account, or D1 row is touched.
 */

const CITY = { id: "city-sz", name: "深圳" };
const TAG_1 = { id: "tag-1", name: "古建" };
const TAG_2 = { id: "tag-2", name: "摄影" };
const ORIGIN = "https://api.gomate.live";
const PEER = { user_id: "u-2", nickname: "小满", avatar_url: null };
const ME = {
  user_id: "u-me",
  name: "linmo",
  nickname: "林默",
  email: "linmo@example.com",
  email_verified: true,
  avatar_url: null,
  bio: null,
  gender: null,
  role: "member",
  status: "active",
  created_at: "2026-12-01T00:00:00.000Z",
};

type Net = NonNullable<NonNullable<Parameters<typeof open>[1]>["network"]>;

function activity(overrides: Partial<ActivityPublic> = {}): ActivityPublic {
  return {
    id: "act-1",
    title: "南头古城巷弄散步",
    description: "从南门牌坊走到中山公园，约 2 公里。",
    type: "citywalk",
    tags: [TAG_1],
    primary_location: {
      id: "loc-1",
      name: "南头古城",
      address: "深圳市南山区",
      cover_image: null,
    },
    is_multi_stop: false,
    starts_at: "2026-12-26T08:30:00.000Z",
    ends_at: "2026-12-26T10:00:00.000Z",
    timezone: "Asia/Shanghai",
    capacity: 5,
    going_count: 3,
    spots_left: 2,
    recruitment_open: true,
    lifecycle: "pending_confirmation",
    plan_revision: 1,
    confirmed_at: null,
    cancelled_at: null,
    host: { nickname: "阿晴", avatar_url: null },
    created_at: "2026-12-19T08:00:00.000Z",
    updated_at: "2026-12-19T08:00:00.000Z",
    ...overrides,
  };
}

function detail(overrides: Partial<ActivityDetail> = {}): ActivityDetail {
  return { ...activity(), viewer: null, ...overrides };
}

function location(overrides: Partial<LocationPublic> = {}): LocationPublic {
  return {
    id: "loc-1",
    region_id: "region-1",
    name: "南头古城",
    description: "街巷里是城墙遗迹、老屋和小店。",
    address: "深圳市南山区",
    suitable_activity_types: ["citywalk"],
    tags: [],
    images: [],
    open_activity_count: 1,
    ...overrides,
  };
}

const ACT = activity();
const LOC = location();

function groupConversation(): Conversation {
  return {
    id: "conv-group",
    kind: "activity_group",
    activity_id: "act-1",
    activity: {
      id: "act-1",
      title: "南头古城巷弄散步",
      lifecycle: "pending_confirmation",
      starts_at: "2026-12-26T08:30:00.000Z",
      timezone: "Asia/Shanghai",
    },
    peer: null,
    announcement: null,
    membership: { join_no: 1, after_message_id: "0", role: "member" },
    last_read_message_id: "0",
    first_unread_message_id: null,
    unread_count: 0,
    last_message: {
      id: "m-1",
      kind: "text",
      preview: "到了吗",
      sender_nickname: "小满",
      created_at: "2026-12-19T09:00:00.000Z",
    },
    can_send: true,
    can_change_announcement: false,
    read_only: false,
    blocked_by_me: false,
    blocked_me: false,
    created_at: "2026-12-19T08:00:00.000Z",
    updated_at: "2026-12-19T09:00:00.000Z",
  };
}

function textMessage(): Message {
  return {
    id: "m-1",
    conversation_id: "conv-group",
    kind: "text",
    sender: PEER,
    body: "到了吗",
    context_activity_id: null,
    hidden: false,
    created_at: "2026-12-19T09:00:00.000Z",
  };
}

function notice(): Notice {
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
  };
}

function shell(overrides: Record<string, unknown> = {}): Net {
  return {
    "GET */v1/auth/get-session": { status: 200, body: null },
    "GET */v1/me": { status: 200, body: ME },
    "GET */v1/me/unread": {
      status: 200,
      body: { total: 0, direct: 0, activity_group: 0, notices: 0 },
    },
    "GET */v1/cities": { status: 200, body: { items: [CITY] } },
    "GET */v1/tags": { status: 200, body: { items: [TAG_1, TAG_2] } },
    "GET */v1/activities?*": { status: 200, body: { items: [ACT], next_cursor: null } },
    "GET */v1/activities/act-1": { status: 200, body: detail() },
    "GET */v1/activities/act-1/members": { status: 200, body: { items: [] } },
    "GET */v1/me/activities?*": { status: 200, body: { items: [], next_cursor: null } },
    "GET */v1/locations?*": { status: 200, body: { items: [LOC], next_cursor: null } },
    "GET */v1/locations/loc-1": { status: 200, body: LOC },
    "GET */v1/conversations?*": { status: 200, body: { items: [], next_cursor: null } },
    "GET */v1/notices?*": { status: 200, body: { items: [], next_cursor: null, unread_count: 0 } },
    ...overrides,
  };
}

const fixture = "./fixtures/narrow-gestures-showcase.tsx";
const shotDir = ".nsh/ios-screenshots";
const SURFACE = "id:narrow-swipe-surface";
// The fixture's box-none strip at the left edge: its middle is x = 18, so a
// drag from it puts a real finger down inside the edge-swipe zone.
const EDGE = "id:edge-swipe-anchor";
let canCaptureScreenshots = true;

async function capture(app: App, name: string): Promise<void> {
  if (!canCaptureScreenshots) return;
  try {
    await app.wait(400);
    await app.screenshot(`${shotDir}/${name}`);
  } catch {
    // Headless runs draw nothing and reject screenshot(): skip later captures,
    // keep running the assertions.
    canCaptureScreenshots = false;
  }
}

async function launch(
  start: string,
  network: Net,
  options: { signedIn?: boolean } = {},
): Promise<App> {
  const app = await open(fixture, {
    platform: "ios",
    colorScheme: "light",
    host: { params: { api_base: ORIGIN, start, signedIn: options.signedIn ?? true } },
    network,
    storage: {},
  });
  try {
    app.layoutTree();
    headless = true;
  } catch {
    headless = false;
  }
  await app.wait(300);
  return app;
}

/** A real finger drag across the content (middle of the swipe surface). */
async function dragTab(app: App, dx: number) {
  await app.wait(250);
  await app.drag(SURFACE, { x: dx });
}

// Headless runs take raw touches at coordinates via `app.touch`; a real
// device/simulator does not support `app.touch` and instead drives the
// fixture's left-edge anchor with `app.drag`. `layoutTree()` only exists
// headless, so it tells the two apart.
let headless = false;

/**
 * Asserts the bottom bar marks `tab` as selected. Headless reads the
 * self-drawn bar's `accessibilityState.selected`; on the real simulator the
 * native `UITabBar` items have no testIDs and are not in the app's
 * accessibility tree (the page waits above prove which tab is showing), so it
 * checks the native bar is on screen.
 */
function expectSelected(app: App, tab: TabKey): void {
  if (headless) {
    expect(app.accessibility(`id:nav-${tab}`)?.selected).toBe(true);
    return;
  }
  expect(app.shows("id:bottom-nav")).toBe(true);
}

/** A real finger drag starting at the left edge moving right. */
async function edgeBack(app: App, target: string) {
  await app.wait(250);
  if (!headless) {
    await app.drag(EDGE, { x: 240 });
    return;
  }
  const actions: TouchAction[] = [{ type: "down", target, position: { x: 6, y: 200 } }];
  for (const x of [76, 146, 216, 286]) {
    actions.push({ type: "move", position: { x, y: 201 } });
  }
  actions.push({ type: "up" });
  await app.touch([{ id: 1, actions }]);
}

test("ios gestures A: tab swipes walk all five tabs both ways and stop at both ends", async () => {
  const app = await launch("/", shell());
  await app.waitFor("id:discover-scroll");
  expectSelected(app, "discover");

  // Starts on the activity card in the middle of the list: the pan cancels
  // the card press and switches to 地点 instead of opening the activity.
  await dragTab(app, -160);
  await app.waitFor("id:places-scroll");
  expect(app.shows("id:activity-title")).toBe(false);
  expectSelected(app, "places");
  await capture(app, "01-tab-places.png");

  await dragTab(app, -160);
  await app.waitFor("id:trips-scroll");
  expectSelected(app, "trips");

  await dragTab(app, -160);
  await app.waitFor("id:messages-scroll");
  expectSelected(app, "messages");

  await dragTab(app, -160);
  await app.waitFor("id:me-scroll");
  expectSelected(app, "me");
  await capture(app, "02-tab-me.png");

  // Left swipe on 我的 (the last tab) does not wrap.
  await dragTab(app, -160);
  await app.wait(250);
  expect(app.shows("id:me-scroll")).toBe(true);
  expectSelected(app, "me");

  // Right swipes walk back to 发现.
  await dragTab(app, 160);
  await app.waitFor("id:messages-scroll");
  await dragTab(app, 160);
  await app.waitFor("id:trips-scroll");
  await dragTab(app, 160);
  await app.waitFor("id:places-scroll");
  await dragTab(app, 160);
  await app.waitFor("id:discover-scroll");
  expectSelected(app, "discover");

  // Right swipe on 发现 (the first tab) does not wrap.
  await dragTab(app, 160);
  await app.wait(250);
  expect(app.shows("id:discover-scroll")).toBe(true);
  expect(app.shows("id:me-scroll")).toBe(false);
  expectSelected(app, "discover");
}, 120_000);

test("ios gestures A: signed-out swipe keeps the selected tab until login, then returns to it", async () => {
  const app = await launch("/places", shell(), { signedIn: false });
  await app.waitFor("id:places-scroll");

  await dragTab(app, -160);
  await app.waitFor("id:guest-trips");
  expectSelected(app, "trips");
  expect(app.shows("id:login-page")).toBe(false);
  await app.press("id:require-login");
  await app.waitFor("id:login-page");
  expect(app.shows("id:places-scroll")).toBe(false);
  expect(app.shows("id:bottom-nav")).toBe(false);
  await capture(app, "03-signed-out-login.png");

  await app.type("id:email", "linmo@example.com");
  await app.type("id:password", "secret123");
  await app.press("id:sign-in");
  await app.waitFor("id:trips-scroll");
  expectSelected(app, "trips");
}, 120_000);

test("ios gestures A: vertical drag scrolls the list and filter chips still work", async () => {
  const many = [ACT];
  for (const id of ["act-2", "act-3", "act-4", "act-5", "act-6"]) {
    many.push(activity({ id, title: `南头古城散步 ${id}` }));
  }
  const app = await launch(
    "/",
    shell({ "GET */v1/activities?*": { status: 200, body: { items: many, next_cursor: null } } }),
  );
  await app.waitFor("id:discover-scroll");
  await app.waitFor("id:activity-card-act-1");
  const before = app.layout("id:activity-card-act-1");
  expect(before).not.toBeNull();

  await app.drag("id:discover-scroll", { y: -260 });
  await app.wait(300);
  const after = app.layout("id:activity-card-act-1");
  expect(after).not.toBeNull();
  expect(after!.y).toBeLessThan(before!.y - 40);
  expect(app.shows("id:activity-title")).toBe(false);
  expectSelected(app, "discover");
  await capture(app, "04-list-scrolled.png");

  // A tap on a filter chip still filters after scrolling.
  await app.press("id:filter-type-citywalk");
  await app.waitUntil(() => app.accessibility("id:filter-type-citywalk")?.selected === true);
  expect(app.shows("id:discover-scroll")).toBe(true);
  expectSelected(app, "discover");
}, 120_000);

test("ios gestures A: an open dialog does not switch tabs while dragged", async () => {
  const app = await launch("/", shell());
  await app.waitFor("id:discover-scroll");
  await app.press("id:city-switch");
  await app.waitFor("id:city-dialog");
  await app.drag("id:city-dialog-title", { x: -160 });
  await app.wait(250);
  await app.drag("id:city-dialog-title", { x: 160 });
  await app.wait(250);
  expect(app.shows("id:city-dialog")).toBe(true);
  expect(app.shows("id:discover-scroll")).toBe(true);
  expectSelected(app, "discover");
  await capture(app, "05-dialog-open.png");
}, 120_000);

test("ios gestures A: horizontal tag row scrolls without switching tabs", async () => {
  const commonTags = [
    { id: "tag-weekend", name: "周末" },
    { id: "tag-coffee", name: "咖啡" },
    { id: "tag-sunset", name: "看日落" },
    { id: "tag-family", name: "亲子" },
    { id: "tag-city", name: "城市漫游" },
    { id: "tag-photo", name: "摄影" },
    { id: "tag-nature", name: "自然" },
    { id: "tag-mountain", name: "山野" },
  ];
  const app = await launch(
    "/",
    shell({ "GET */v1/tags": { status: 200, body: { items: commonTags } } }),
  );
  await app.waitFor("id:discover-scroll");
  await app.waitFor("id:filter-common-tag-tag-weekend");
  const tagBefore = app.layout("id:filter-common-tag-tag-weekend");
  expect(tagBefore).not.toBeNull();
  expect(app.layout("id:filter-common-tag-tag-mountain")!.clipped).toBe(true);

  await app.wait(250);
  await app.drag("id:discover-tag-scroll", { x: -160 });
  await app.wait(350);
  expect(app.shows("id:discover-scroll")).toBe(true);
  expectSelected(app, "discover");
  const tagAfter = app.layout("id:filter-common-tag-tag-weekend");
  expect(tagAfter).not.toBeNull();
  expect(tagAfter!.x).toBeLessThan(tagBefore!.x - 20);
}, 120_000);

test("ios gestures A: the tag sheet blocks tab swipes until closed", async () => {
  const app = await launch("/", shell());
  await app.waitFor("id:discover-scroll");
  await app.waitFor("id:filter-tags-open");
  await app.press("id:filter-tags-open");
  await app.waitFor("id:tag-sheet");
  const sheetScroll = app.layout("id:tag-sheet-scroll");
  const firstOption = app.layout("id:tag-option-tag-1");
  expect(sheetScroll).not.toBeNull();
  expect(sheetScroll!.height).toBeGreaterThan(60);
  expect(firstOption).not.toBeNull();
  expect(firstOption!.height).toBeGreaterThan(20);
  await app.drag("id:tag-sheet-title", { x: -160 });
  await app.wait(250);
  await app.drag("id:tag-sheet-title", { x: 160 });
  await app.wait(250);
  expect(app.shows("id:tag-sheet")).toBe(true);
  expect(app.shows("id:discover-scroll")).toBe(true);
  expectSelected(app, "discover");
  await capture(app, "05b-tag-sheet-open.png");
  await app.press("id:tag-sheet-close");
  await app.waitUntil(() => !app.shows("id:tag-sheet"));
  await dragTab(app, -160);
  await app.waitFor("id:places-scroll");
  expectSelected(app, "places");
}, 120_000);

test("ios gestures B: activity edge swipe back keeps discover filters", async () => {
  const app = await launch("/?type=citywalk&tag_ids=tag-1", shell());
  await app.waitFor("id:discover-scroll");
  await app.waitFor("id:filter-tag-tag-1");
  expect(app.accessibility("id:filter-type-citywalk")?.selected).toBe(true);
  expect(app.accessibility("id:filter-tag-tag-1")?.selected).toBe(true);

  await app.press("id:activity-card-act-1");
  await app.waitFor("id:activity-title");

  // Away from the left edge a rightward drag does nothing.
  await app.drag("id:activity-scroll", { x: 160 });
  await app.wait(250);
  expect(app.shows("id:activity-title")).toBe(true);

  await edgeBack(app, "id:activity-scroll");
  await app.waitFor("id:discover-scroll");
  expect(app.shows("id:activity-title")).toBe(false);
  expectSelected(app, "discover");
  expect(app.accessibility("id:filter-type-citywalk")?.selected).toBe(true);
  expect(app.accessibility("id:filter-tag-tag-1")?.selected).toBe(true);
  await capture(app, "06-activity-back-filters.png");
}, 120_000);

test("ios gestures B: place edge swipe back, place→activity chain and deep links", async () => {
  const app = await launch("/places", shell());
  await app.waitFor("id:places-scroll");
  await app.press("id:location-card-loc-1");
  await app.waitFor("id:place-name");
  await app.waitFor("id:activity-card-act-1");
  await capture(app, "07-place-detail.png");

  // Into the place's activity, edge swipe goes back to the place detail first.
  await app.press("id:activity-card-act-1");
  await app.waitFor("id:activity-title");
  await edgeBack(app, "id:activity-scroll");
  await app.waitFor("id:place-name");
  expect(app.shows("id:activity-title")).toBe(false);

  await edgeBack(app, "id:place-scroll");
  await app.waitFor("id:places-scroll");
  expect(app.shows("id:place-name")).toBe(false);
  expect(app.shows("id:location-card-loc-1")).toBe(true);

  // Deep links have no source page: fall back to 发现 / 地点列表.
  const deepActivity = await launch("/activities/act-1", shell());
  await deepActivity.waitFor("id:activity-title");
  await edgeBack(deepActivity, "id:activity-scroll");
  await deepActivity.waitFor("id:discover-scroll");
  expect(deepActivity.shows("id:activity-title")).toBe(false);

  const deepPlace = await launch("/places/loc-1", shell());
  await deepPlace.waitFor("id:place-name");
  await edgeBack(deepPlace, "id:place-scroll");
  await deepPlace.waitFor("id:places-scroll");
}, 120_000);

test("ios gestures B: conversation, notices, notice and ask_host edge swipe back", async () => {
  const convNet = shell({
    "GET */v1/conversations/conv-group": { status: 200, body: groupConversation() },
    "GET */v1/conversations/conv-group/messages?*": {
      status: 200,
      body: { items: [textMessage()], next_cursor: null },
    },
    "POST */v1/conversations/conv-group/read": {
      status: 200,
      body: { last_read_message_id: "m-1", unread_count: 0 },
    },
  });
  const conv = await launch("/messages/conv-group", convNet);
  await conv.waitFor("id:conversation-back");
  // A secondary page never switches tabs on a left swipe.
  await dragTab(conv, -160);
  await conv.wait(250);
  expect(conv.shows("id:conversation-scroll")).toBe(true);
  expect(conv.shows("id:discover-scroll")).toBe(false);
  await edgeBack(conv, "id:conversation-scroll");
  await conv.waitFor("id:messages-scroll");
  expect(conv.shows("id:conversation-scroll")).toBe(false);
  await capture(conv, "08-conversation-back-messages.png");

  const notices = await launch("/messages/notices", shell());
  await notices.waitFor("id:notices-page");
  await edgeBack(notices, "id:notices-scroll");
  await notices.waitFor("id:messages-scroll");
  expect(notices.shows("id:notices-page")).toBe(false);

  const noticeNet = shell({
    "GET */v1/notices/n-1": { status: 200, body: notice() },
    "POST */v1/notices/n-1/read": {
      status: 200,
      body: { id: "n-1", read_at: "2026-12-19T10:01:00.000Z" },
    },
  });
  const noticeApp = await launch("/messages/notices/n-1", noticeNet);
  await noticeApp.waitFor("id:notice-back");
  await edgeBack(noticeApp, "id:notice-scroll");
  await noticeApp.waitFor("id:notices-page");
  expect(noticeApp.shows("id:notice-scroll")).toBe(false);

  const ask = await launch("/activities/act-1/ask-host", shell());
  await ask.waitFor("id:ask-host-page");
  await edgeBack(ask, "id:ask-host-scroll");
  await ask.waitFor("id:activity-title");
  expect(ask.shows("id:ask-host-page")).toBe(false);
  await capture(ask, "09-ask-host-back-activity.png");
}, 120_000);

test("ios gestures B: login edge swipe returns like the bottom 返回 link", async () => {
  const app = await launch("/login?next=%2Factivities%2Fact-1", shell(), { signedIn: false });
  await app.waitFor("id:login-title");
  await capture(app, "10-login.png");

  // Away from the left edge the login page does not go back.
  await app.drag("id:login-swipe-surface", { x: 160 });
  await app.wait(250);
  expect(app.shows("id:login-page")).toBe(true);

  await edgeBack(app, "id:login-swipe-surface");
  await app.waitFor("id:activity-title");
  expect(app.shows("id:login-page")).toBe(false);
  await capture(app, "11-login-back-activity.png");
}, 120_000);
