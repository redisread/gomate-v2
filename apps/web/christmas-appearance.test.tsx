import { expect, open, test } from "nsh/test";
import type { ActivityDetail, ActivityPublic, LocationPublic } from "@gomate/app/types";
import {
  SNOW_BORDER_WIDTH,
  SNOW_EDGE,
  SNOW_FLAKE,
  SNOW_GLOW,
  SNOW_MIN_DIAMETER,
} from "@gomate/app/appearance-snow";
import { parseRoute, routeToPath } from "@gomate/app/routes";

const ORIGIN = "https://gomate.test";
const CITY_SZ = { id: "city-sz", name: "深圳" };
const FESTIVE_TIME = Date.parse("2026-12-25T04:00:00.000Z"); // Beijing 12:00
const WINDOW_START = Date.parse("2026-12-21T16:00:00.000Z");
const WINDOW_END = Date.parse("2026-12-25T15:59:59.000Z");
const SUMMER_TIME = Date.parse("2026-06-01T04:00:00.000Z");

type Req = { method: string; url: string; body?: string | null };
type Net = NonNullable<NonNullable<Parameters<typeof open>[1]>["network"]>;

function place(id: string): LocationPublic {
  return {
    id,
    region_id: "region-1",
    name: `地点 ${id}`,
    description: `描述 ${id}`,
    address: "深圳市南山区",
    suitable_activity_types: ["citywalk"],
    tags: [],
    images: [],
    open_activity_count: 0,
  };
}

function activity(id: string): ActivityPublic {
  return {
    id,
    title: `活动 ${id}`,
    description: "描述",
    type: "citywalk",
    tags: [],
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
  };
}

const SESSION_USER = {
  id: "u-me",
  email: "linmo@example.com",
  name: "林默",
  nickname: "林默",
};

function profile(overrides: Record<string, unknown> = {}) {
  return {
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
    created_at: "2026-12-19T08:00:00.000Z",
    appearance: { theme: "warm", mode: "system", festive_decorations: true },
    ...overrides,
  };
}

function guestNetwork(): Net {
  const loc = place("loc-1");
  const act = activity("act-1");
  return {
    "GET */v1/auth/get-session": { status: 200, body: null },
    "GET */v1/cities": { status: 200, body: { items: [CITY_SZ] } },
    "GET */v1/tags": { status: 200, body: { items: [] } },
    "GET */v1/locations?*": { status: 200, body: { items: [loc], next_cursor: null } },
    "GET */v1/activities?*": { status: 200, body: { items: [act], next_cursor: null } },
    [`GET */v1/locations/${loc.id}`]: { status: 200, body: loc },
    [`GET */v1/activities/${act.id}`]: {
      status: 200,
      body: { ...act, viewer: null } as ActivityDetail,
    },
  } as Net;
}

function signedInNetwork(options: {
  me: () => unknown;
  onPatch?: (body: Record<string, unknown>) => { status: number; body: unknown };
  onMe?: () => void;
}): Net {
  return {
    "GET */v1/auth/get-session": { status: 200, body: { user: SESSION_USER } },
    "GET */v1/me": () => {
      options.onMe?.();
      return { status: 200, body: options.me() };
    },
    "PATCH */v1/me": (request: Req) => {
      const body = JSON.parse(request.body ?? "{}") as Record<string, unknown>;
      return options.onPatch?.(body) ?? { status: 200, body: options.me() };
    },
    "GET */v1/cities": { status: 200, body: { items: [CITY_SZ] } },
    "GET */v1/tags": { status: 200, body: { items: [] } },
    "GET */v1/me/unread": {
      status: 200,
      body: { total: 0, direct: 0, activity_group: 0, notices: 0 },
    },
    "GET */v1/conversations?*": { status: 200, body: { items: [], next_cursor: null } },
    "GET */v1/notices?*": {
      status: 200,
      body: { items: [], next_cursor: null, unread_count: 0 },
    },
    "GET */v1/activities?*": { status: 200, body: { items: [], next_cursor: null } },
  } as Net;
}

function problem(status: number, code: string) {
  return {
    status,
    body: { type: `urn:gomate:problem:${code}`, title: code, status, code },
  };
}

interface LaunchOptions {
  time?: number;
  width?: number;
  height?: number;
  storage?: Record<string, string>;
  reducedMotion?: boolean;
}

async function launch(start: string, network: Net, options: LaunchOptions = {}) {
  return open("./oauth-test-entry.tsx", {
    platform: "web",
    width: options.width ?? 390,
    height: options.height ?? 844,
    host: { params: { api_base: ORIGIN, start } },
    network,
    clock: { time: options.time ?? FESTIVE_TIME },
    ...(options.storage === undefined ? {} : { storage: options.storage }),
    reducedMotion: options.reducedMotion ?? false,
  });
}

type App = Awaited<ReturnType<typeof launch>>;

function storedAppearance(app: App): Record<string, unknown> | null {
  const raw = app.storage()["gm:appearance"];
  if (raw === undefined) return null;
  return JSON.parse(raw) as Record<string, unknown>;
}

function background(app: App, testID: string): string {
  return (app.viewStyle(`id:${testID}`)?.backgroundColor ?? "").toLowerCase();
}

function expectChristmasDecorations(app: App, visible: boolean): void {
  expect(app.shows("id:appearance-snow")).toBe(visible);
  expect(app.shows("id:festive-tree")).toBe(visible);
  expect(app.shows("id:festive-santa")).toBe(visible);
  expect(app.shows("id:festive-hat-logo")).toBe(visible);
}

test("guest home in the Christmas window shows snow, tree, Santa and hat; toggle removes them immediately and persists", async () => {
  const app = await launch("/", guestNetwork());
  await app.waitFor("id:guest-home");
  await app.waitFor("id:guest-festive-toggle");
  expectChristmasDecorations(app, true);
  expect(app.texts()).toContain("关闭节日装饰");
  expect(background(app, "guest-home")).toContain("#f5f9fc");

  await app.press("id:guest-festive-toggle");
  await app.waitUntil(() => !app.shows("id:appearance-snow"));
  expectChristmasDecorations(app, false);
  expect(app.texts()).toContain("开启节日装饰");
  expect(background(app, "guest-home")).toContain("#fbf4e5");
  await app.waitUntil(() => storedAppearance(app)?.festive_decorations === false);
  expect(storedAppearance(app)).toEqual({
    theme: "warm",
    mode: "system",
    festive_decorations: false,
  });

  // Reopening with the cached preference keeps decorations off.
  const reopened = await launch("/", guestNetwork(), { storage: app.storage() });
  await reopened.waitFor("id:guest-home");
  await reopened.waitFor("id:guest-festive-toggle");
  await reopened.waitUntil(() => !reopened.shows("id:appearance-snow"));
  expectChristmasDecorations(reopened, false);
  expect(reopened.texts()).toContain("开启节日装饰");
  await reopened.press("id:guest-festive-toggle");
  await reopened.waitUntil(() => reopened.shows("id:appearance-snow"));
  expectChristmasDecorations(reopened, true);
  expect(storedAppearance(reopened)?.festive_decorations).toBe(true);
});

test("snowflakes stay visible on the snow-white ground and the campaign uses heavy snow", async () => {
  const app = await launch("/", guestNetwork());
  await app.waitFor("id:appearance-snow");
  await app.clock!.runFor(2000);

  type TreeNode = {
    testID?: string | null;
    frame?: { width: number; height: number };
    children?: TreeNode[];
  };
  const flakes: TreeNode[] = [];
  const walk = (nodes: TreeNode[]): void => {
    for (const node of nodes) {
      if (node.testID?.startsWith("snow-flake-")) flakes.push(node);
      if (Array.isArray(node.children)) walk(node.children);
    }
  };
  walk(app.layoutTree() as unknown as TreeNode[]);
  expect(flakes.length).toBe(18);
  for (const flake of flakes) {
    expect(flake.frame?.width ?? 0).toBeGreaterThanOrEqual(SNOW_MIN_DIAMETER);
    expect(flake.frame?.height ?? 0).toBeGreaterThanOrEqual(SNOW_MIN_DIAMETER);
  }
  expect(SNOW_FLAKE).toBe("#FFFFFF");
  expect(SNOW_EDGE).toBe("#BBD8EE");
  expect(SNOW_GLOW).toBe("rgba(187, 216, 238, 0.7)");
  expect(SNOW_BORDER_WIDTH).toBeGreaterThanOrEqual(1);
});

test("the campaign boundary timer switches decorations on at 16:00:00Z and off at the end + 1ms", async () => {
  const before = await launch("/", guestNetwork(), { time: WINDOW_START - 1000 });
  await before.waitFor("id:guest-home");
  expect(before.shows("id:appearance-snow")).toBe(false);
  expect(before.shows("id:festive-tree")).toBe(false);
  expect(background(before, "guest-home")).toContain("#fbf4e5");

  await before.clock!.runFor(1000);
  await before.waitUntil(() => before.shows("id:appearance-snow"));
  expectChristmasDecorations(before, true);
  expect(background(before, "guest-home")).toContain("#f5f9fc");

  // Start just before the inclusive end (waitFor advances the manual clock a
  // frame or two); the exact endsAt/endsAt+1ms boundary is unit-tested in
  // appearance-campaigns.test.ts.
  const atEnd = await launch("/", guestNetwork(), { time: WINDOW_END - 2000 });
  await atEnd.waitFor("id:guest-home");
  expect(atEnd.shows("id:appearance-snow")).toBe(true);
  expect(atEnd.shows("id:festive-tree")).toBe(true);

  await atEnd.clock!.runFor(2500);
  await atEnd.waitUntil(() => !atEnd.shows("id:appearance-snow"));
  expectChristmasDecorations(atEnd, false);
  expect(background(atEnd, "guest-home")).toContain("#fbf4e5");
});

test("snow layer survives background/foreground and resumes without blocking interactions", async () => {
  const app = await launch("/", guestNetwork());
  await app.waitFor("id:guest-home");
  await app.waitFor("id:appearance-snow");
  await app.setLifecycle("inactive");
  await app.setLifecycle("background");
  expect(app.shows("id:appearance-snow")).toBe(true);
  await app.setLifecycle("active");
  await app.waitFor("id:appearance-snow");
  expectChristmasDecorations(app, true);
  await app.press("id:guest-login");
  await app.waitFor("id:login-page");
});

test("reduced motion hides snow only and keeps static decorations", async () => {
  const app = await launch("/", guestNetwork(), { reducedMotion: true });
  await app.waitFor("id:guest-home");
  expect(app.shows("id:appearance-snow")).toBe(false);
  expect(app.shows("id:festive-tree")).toBe(true);
  expect(app.shows("id:festive-santa")).toBe(true);
  expect(app.shows("id:festive-hat-logo")).toBe(true);
});

test("signed-in account appearance overrides the cached preference and fetches /v1/me once on entry", async () => {
  let meCalls = 0;
  const network = signedInNetwork({
    me: () =>
      profile({
        appearance: { theme: "forest", mode: "system", festive_decorations: false },
      }),
    onMe: () => {
      meCalls += 1;
    },
  });
  const app = await launch("/discover", network, {
    storage: {
      "gm:appearance": JSON.stringify({ theme: "warm", mode: "system", festive_decorations: true }),
    },
  });
  await app.waitFor("id:app-shell");
  await app.waitUntil(() => storedAppearance(app)?.festive_decorations === false);
  expect(storedAppearance(app)).toEqual({
    theme: "forest",
    mode: "system",
    festive_decorations: false,
  });
  expect(app.shows("id:appearance-snow")).toBe(false);
  expect(app.shows("id:festive-hat-logo")).toBe(false);
  expect(meCalls).toBe(1);
});

test("signed-in settings page shows campaign status and PATCHes the whole appearance object", async () => {
  let current = profile();
  const patchBodies: Record<string, unknown>[] = [];
  const network = signedInNetwork({
    me: () => current,
    onPatch: (body) => {
      patchBodies.push(body);
      const appearance = body.appearance as Record<string, unknown> | undefined;
      if (appearance !== undefined) current = profile({ appearance });
      return { status: 200, body: current };
    },
  });
  const app = await launch("/me", network);
  await app.waitFor("id:me-account-card");
  await app.waitFor("id:festive-hat-avatar");
  expect(app.shows("id:appearance-snow")).toBe(true);

  await app.press("id:me-settings-row");
  await app.waitFor("id:appearance-page");
  expect(app.texts()).toContain("设置 › 外观");
  expect(app.texts()).toContain("当前：圣诞节限定 · 至 12-25 23:59");
  expect(app.texts()).toContain("节日装饰");
  expect(app.texts()).toContain("已开启");
  expect(app.accessibility("id:appearance-festive-toggle")?.checked).toBe("true");

  await app.press("id:appearance-festive-toggle");
  await app.waitUntil(() => !app.shows("id:appearance-snow"));
  expect(app.texts()).toContain("已关闭");
  expect(app.accessibility("id:appearance-festive-toggle")?.checked).toBe("false");
  await app.waitUntil(() => patchBodies.length === 1);
  expect(patchBodies[0]).toEqual({
    appearance: { theme: "warm", mode: "system", festive_decorations: false },
  });
  await app.waitUntil(() => storedAppearance(app)?.festive_decorations === false);
  expect(storedAppearance(app)).toEqual({
    theme: "warm",
    mode: "system",
    festive_decorations: false,
  });

  // Back returns to 我的; decorations and festive colours are gone everywhere.
  await app.press("id:appearance-back");
  await app.waitFor("id:me-account-card");
  expect(app.shows("id:festive-hat-avatar")).toBe(false);
  expect(app.shows("id:appearance-snow")).toBe(false);
  expect(app.shows("id:appearance-campaign")).toBe(false);

  // Turn decorations back on: the whole object is sent again.
  await app.press("id:me-settings-row");
  await app.waitFor("id:appearance-page");
  expect(app.shows("id:appearance-snow")).toBe(false);
  await app.press("id:appearance-festive-toggle");
  await app.waitUntil(() => app.shows("id:appearance-snow"));
  await app.waitUntil(() => patchBodies.length === 2);
  expect(patchBodies[1]).toEqual({
    appearance: { theme: "warm", mode: "system", festive_decorations: true },
  });
});

test("a failed PATCH keeps the local change and shows a sync hint", async () => {
  const network = signedInNetwork({
    me: () => profile(),
    onPatch: () => problem(500, "internal_error"),
  });
  const app = await launch("/me/appearance", network);
  await app.waitFor("id:appearance-page");
  await app.waitFor("id:appearance-snow");
  await app.press("id:appearance-festive-toggle");
  await app.waitUntil(() => !app.shows("id:appearance-snow"));
  await app.waitFor("id:appearance-sync-hint");
  expect(app.texts()).toContain("已关闭");
  await app.waitUntil(() => storedAppearance(app)?.festive_decorations === false);
});

test("outside a campaign the settings page shows only the appearance section", async () => {
  const app = await launch("/me/appearance", signedInNetwork({ me: () => profile() }), {
    time: SUMMER_TIME,
  });
  await app.waitFor("id:appearance-page");
  expect(app.shows("id:appearance-campaign")).toBe(false);
  expect(app.shows("id:appearance-festive-toggle")).toBe(true);
  expect(app.texts()).toContain("已开启");
  expect(app.shows("id:appearance-snow")).toBe(false);
});

test("appearance route resolves and round-trips", () => {
  expect(parseRoute("/me/appearance")).toEqual({ name: "appearance" });
  expect(parseRoute("/me/appearance/")).toEqual({ name: "appearance" });
  expect(routeToPath({ name: "appearance" })).toBe("/me/appearance");
});
