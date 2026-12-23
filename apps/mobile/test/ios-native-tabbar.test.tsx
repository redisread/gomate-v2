import { expect, open, test } from "nsh/test";
import type { App, StubRequest, StubResponse } from "nsh/test";

/**
 * Task #92 prototype: the signed-in narrow shell's bottom tab bar becomes the
 * native `nsh/mobile` `TabBar` (UITabBar, Liquid Glass on iOS 26+) on real iOS
 * hosts; the Web, desktop and headless hosts keep the self-drawn `bottom-nav`.
 *
 * Dual-mode like `ios-simulator-screenshots.test.tsx`: headless `nsh test`
 * skips the captures and asserts the self-drawn bar; `nsh test --target ios
 * --device <UDID>` captures the real system bar into `.nsh/ios-screenshots/`.
 */

const FIXTURE = "./fixtures/ios-simulator-showcase.tsx";
const SHOT_DIR = ".nsh/ios-screenshots";
const ACCESS_TOKEN = "fixture-access-token";

const CITY = { id: "city-sz", name: "深圳" };
const TAG_1 = { id: "tag-1", name: "古建" };
const ME = {
  user_id: "u-me",
  name: "林默",
  nickname: "林默",
  email: "linmo@example.com",
  email_verified: true,
  avatar_url: null,
  bio: "周末爱逛老城区。",
  gender: null,
  role: "user",
  status: "active",
  created_at: "2026-12-19T08:00:00.000Z",
  appearance: { theme: "warm", mode: "system", festive_decorations: true },
};

const LOCATION_1 = {
  id: "loc-1",
  region_id: "region-sz",
  name: "南头古城",
  description: "街巷里是城墙遗迹、老屋和小店。",
  address: "深圳市南山区南头街道",
  suitable_activity_types: ["citywalk"],
  tags: [],
  images: [],
  open_activity_count: 1,
};

const ACTIVITY_1 = {
  id: "act-1",
  title: "南头古城巷弄散步",
  description: "从南门牌坊走到中山公园，约 2 公里。",
  type: "citywalk",
  tags: [TAG_1],
  primary_location: {
    id: "loc-1",
    name: "南头古城",
    address: "深圳市南山区南头街道",
    cover_image: null,
  },
  is_multi_stop: false,
  starts_at: "2026-12-26T06:30:00.000Z",
  ends_at: "2026-12-26T08:00:00.000Z",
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
};

const VIEWER = {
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
  can_ask_host: false,
  can_view_members: false,
};

function ok(body: unknown): StubResponse {
  return { status: 200, body };
}

function header(request: StubRequest, name: string): string | null {
  const headers = request.headers ?? {};
  const key = Object.keys(headers).find((entry) => entry.toLowerCase() === name);
  return key ? (headers[key] ?? null) : null;
}

function network() {
  return {
    "GET */v1/me": (request: StubRequest) =>
      header(request, "authorization") === `Bearer ${ACCESS_TOKEN}`
        ? ok(ME)
        : {
            status: 401,
            body: {
              type: "urn:gomate:problem:unauthenticated",
              title: "unauthenticated",
              status: 401,
              code: "unauthenticated",
            },
          },
    "GET */v1/cities": ok({ items: [CITY] }),
    "GET */v1/tags": ok({ items: [TAG_1] }),
    "GET */v1/me/unread": ok({ total: 3, direct: 2, activity_group: 1, notices: 0 }),
    "GET */v1/me/activities?*": ok({ items: [], next_cursor: null }),
    "GET */v1/activities?*": ok({ items: [ACTIVITY_1], next_cursor: null }),
    "GET */v1/activities/act-1": ok({ ...ACTIVITY_1, viewer: VIEWER }),
    "GET */v1/locations?*": ok({ items: [LOCATION_1], next_cursor: null }),
    "GET */v1/locations/loc-1": ok(LOCATION_1),
    "GET */v1/conversations?*": ok({ items: [], next_cursor: null }),
    "GET */v1/notices?*": ok({ items: [], next_cursor: null, unread_count: 0 }),
  };
}

let canCaptureScreenshots = true;

async function capture(app: App, name: string): Promise<void> {
  if (!canCaptureScreenshots) return;
  try {
    await app.wait(500);
    await app.screenshot(`${SHOT_DIR}/${name}`);
  } catch {
    canCaptureScreenshots = false;
  }
}

function openMode(
  mode: "guest" | "signedIn",
  colorScheme: "light" | "dark" = "light",
): Promise<App> {
  return open(FIXTURE, {
    colorScheme,
    host: { params: { mode } },
    network: network(),
    storage: {},
  });
}

test("guest home keeps no bottom bar", async () => {
  const app = await openMode("guest");
  await app.waitFor("id:guest-home");
  await app.waitFor("id:guest-activity-act-1");
  expect(app.shows("id:bottom-nav")).toBe(false);
  await capture(app, "92-native-01-guest.png");
}, 120_000);

function isHeadless(app: App): boolean {
  try {
    app.layoutTree();
    return true;
  } catch {
    return false;
  }
}

test("signed-in discover: bottom bar on the tab root, hidden on a pushed page", async () => {
  const app = await openMode("signedIn");
  const headless = isHeadless(app);
  await app.waitFor("id:app-shell");
  await app.waitFor("id:discover-summary");
  await app.waitFor("id:activity-card-act-1");
  expect(app.shows("id:bottom-nav")).toBe(true);
  // The bar sits in the layout below the content area, never over it.
  const content = app.layout("id:narrow-swipe-surface");
  const bar = app.layout("id:bottom-nav");
  expect(content !== null && bar !== null).toBe(true);
  expect((content?.y ?? 0) + (content?.height ?? 0) <= (bar?.y ?? 0) + 0.5).toBe(true);
  await capture(app, "92-native-02-discover-light.png");

  await app.press("id:activity-card-act-1");
  await app.waitFor("id:activity-title");
  // The native bar belongs to the five tab roots only; the self-drawn Web /
  // headless bar keeps its old always-on narrow-shell behavior.
  expect(app.shows("id:bottom-nav")).toBe(headless);
  await capture(app, "92-native-03-activity-pushed.png");

  await app.press("id:activity-back");
  await app.waitFor("id:discover-summary");
  expect(app.shows("id:bottom-nav")).toBe(true);
  await capture(app, "92-native-04-discover-back.png");
}, 120_000);

test("swiping tabs moves the native selection and returns to the tab root", async () => {
  const app = await openMode("signedIn");
  await app.waitFor("id:discover-summary");
  await app.waitFor("id:activity-card-act-1");

  await app.drag("id:narrow-swipe-surface", { x: -160 });
  await app.waitFor("id:places-scroll");
  expect(app.shows("id:bottom-nav")).toBe(true);
  await capture(app, "92-native-05-places.png");

  await app.drag("id:narrow-swipe-surface", { x: -160 });
  await app.waitFor("id:trips-scroll");
  await capture(app, "92-native-06-trips.png");

  await app.drag("id:narrow-swipe-surface", { x: -160 });
  await app.waitFor("id:messages-scroll");
  await capture(app, "92-native-07-messages-badge.png");

  await app.drag("id:narrow-swipe-surface", { x: -160 });
  await app.waitFor("id:me-scroll");
  await capture(app, "92-native-08-me.png");
}, 120_000);

test("dark appearance: native bottom bar follows the system look", async () => {
  const app = await openMode("signedIn");
  await app.waitFor("id:discover-summary");
  await app.waitFor("id:activity-card-act-1");
  await app.setColorScheme("dark");
  await app.wait(600);
  expect(app.shows("id:bottom-nav")).toBe(true);
  await capture(app, "92-native-09-discover-dark.png");
  await app.setColorScheme("light");
}, 120_000);

test("tapping the native tab switches pages and a pushed place hides the bar", async () => {
  const app = await openMode("signedIn");
  const headless = isHeadless(app);
  await app.waitFor("id:discover-summary");
  await app.waitFor("id:activity-card-act-1");

  // The native UITabBar takes a tap at the second tab's point (the test
  // engine cannot name its items); the self-drawn bar takes its own testID.
  if (headless) {
    await app.press("id:nav-places");
  } else {
    const bar = app.layout("id:bottom-nav");
    expect(bar !== null).toBe(true);
    await app.press("id:bottom-nav", {
      position: { x: Math.round((bar?.width ?? 0) * 0.3), y: Math.round((bar?.height ?? 0) / 2) },
    });
  }
  await app.waitFor("id:places-scroll");
  await app.waitFor("id:location-card-loc-1");
  expect(app.shows("id:bottom-nav")).toBe(true);
  if (headless) expect(app.accessibility("id:nav-places")?.selected).toBe(true);
  await capture(app, "92-native-10-places-tapped.png");

  await app.press("id:location-card-loc-1");
  await app.waitFor("id:place-name");
  expect(app.shows("id:bottom-nav")).toBe(headless);
  await capture(app, "92-native-11-place-pushed.png");

  await app.press("id:place-back");
  await app.waitFor("id:location-card-loc-1");
  expect(app.shows("id:bottom-nav")).toBe(true);

  if (headless) {
    await app.press("id:nav-messages");
  } else {
    const bar = app.layout("id:bottom-nav");
    await app.press("id:bottom-nav", {
      position: { x: Math.round((bar?.width ?? 0) * 0.7), y: Math.round((bar?.height ?? 0) / 2) },
    });
  }
  await app.waitFor("id:messages-scroll");
  await capture(app, "92-native-12-messages-tapped.png");
}, 120_000);
