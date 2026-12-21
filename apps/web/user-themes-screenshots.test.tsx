import { expect, open, test } from "nsh/test";
import type { ActivityDetail, ActivityPublic, LocationPublic } from "@gomate/app/types";

/**
 * Screenshot and layout evidence for task #60 (user themes).
 * Run with `nsh test --target web --filter user-themes-screenshots` to draw
 * real PNGs into the gitignored apps/web/.nsh/web-screenshots directory
 * (390 and 1280 widths).
 */

const ORIGIN = "https://gomate.test";
const SUMMER_TIME = Date.parse("2026-06-01T04:00:00.000Z");
const SHOT_DIR = ".nsh/web-screenshots";

const CITY_SZ = { id: "city-sz", name: "深圳" };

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
    bio: "周末爱逛老城区，喜欢拍照和速写。",
    gender: null,
    role: "member",
    status: "active",
    created_at: "2026-12-19T08:00:00.000Z",
    appearance: { theme: "warm", mode: "system", festive_decorations: true },
    ...overrides,
  };
}

const LOCATIONS: LocationPublic[] = [
  {
    id: "loc-1",
    region_id: "region-sz",
    name: "南头古城",
    description: "街巷里是城墙遗迹、老屋和小店。",
    address: "深圳市南山区南头街道",
    suitable_activity_types: ["citywalk", "food_and_drink"],
    tags: [],
    images: [],
    open_activity_count: 2,
  },
  {
    id: "loc-2",
    region_id: "region-sz",
    name: "深圳湾公园",
    description: "沿着海滨栈道走到红树林。",
    address: "深圳市南山区滨海大道",
    suitable_activity_types: ["hiking"],
    tags: [],
    images: [],
    open_activity_count: 1,
  },
];

function activity(overrides: Partial<ActivityPublic> = {}): ActivityPublic {
  return {
    id: "act-1",
    title: "南头古城巷弄散步",
    description: "从南门牌坊走到中山公园，约 2 公里。",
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
    ...overrides,
  };
}

const ACTIVITIES: ActivityPublic[] = [
  activity(),
  activity({
    id: "act-2",
    title: "深圳湾日落骑行",
    description: "沿着海边骑到红树林，看日落再回程。",
    type: "hiking",
    primary_location: {
      id: "loc-2",
      name: "深圳湾公园",
      address: "深圳市南山区滨海大道",
      cover_image: null,
    },
    going_count: 2,
    spots_left: 4,
    host: { nickname: "阿墨", avatar_url: null },
  }),
];

type Req = { method: string; url: string; body?: string | null };
type Net = NonNullable<NonNullable<Parameters<typeof open>[1]>["network"]>;

function guestNetwork(): Net {
  return {
    "GET */v1/auth/get-session": { status: 200, body: null },
    "GET */v1/cities": { status: 200, body: { items: [CITY_SZ] } },
    "GET */v1/tags": { status: 200, body: { items: [] } },
    "GET */v1/locations?*": { status: 200, body: { items: LOCATIONS, next_cursor: null } },
    "GET */v1/activities?*": { status: 200, body: { items: ACTIVITIES, next_cursor: null } },
    [`GET */v1/locations/${LOCATIONS[0]!.id}`]: { status: 200, body: LOCATIONS[0] },
    [`GET */v1/activities/${ACTIVITIES[0]!.id}`]: {
      status: 200,
      body: { ...ACTIVITIES[0], viewer: null } as ActivityDetail,
    },
  } as Net;
}

function signedInNetwork(holder: { current: Record<string, unknown> }): Net {
  return {
    "GET */v1/auth/get-session": { status: 200, body: { user: SESSION_USER } },
    "GET */v1/me": () => ({ status: 200, body: holder.current }),
    "PATCH */v1/me": (request: Req) => {
      const body = JSON.parse(request.body ?? "{}") as Record<string, unknown>;
      if (typeof body.appearance === "object" && body.appearance !== null) {
        holder.current = profile({ appearance: body.appearance });
      }
      return { status: 200, body: holder.current };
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
    "GET */v1/activities?*": { status: 200, body: { items: ACTIVITIES, next_cursor: null } },
    "GET */v1/activities/act-1": {
      status: 200,
      body: { ...ACTIVITIES[0], viewer: null } as ActivityDetail,
    },
    "GET */v1/locations?*": { status: 200, body: { items: LOCATIONS, next_cursor: null } },
  } as Net;
}

type App = Awaited<ReturnType<typeof open>>;
let canCapture = true;

async function capture(app: App, name: string): Promise<void> {
  if (!canCapture) return;
  try {
    await app.wait(300);
    await app.screenshot(`${SHOT_DIR}/${name}`);
  } catch {
    // Headless runs draw nothing and reject screenshot(): keep asserting.
    canCapture = false;
  }
}

function launch(
  start: string,
  width: number,
  network: Net,
  options: { storage?: Record<string, string> } = {},
): Promise<App> {
  return open("./oauth-test-entry.tsx", {
    platform: "web",
    width,
    height: width >= 900 ? 900 : 844,
    host: { params: { api_base: ORIGIN, start } },
    network,
    clock: { time: SUMMER_TIME },
    colorScheme: "light",
    ...(options.storage === undefined ? {} : { storage: options.storage }),
  });
}

test("user-themes-screenshots: appearance page four light palettes plus warm and forest dark", async () => {
  const states: { theme: string; mode: "light" | "dark"; name: string }[] = [
    { theme: "warm", mode: "light", name: "warm-light" },
    { theme: "forest", mode: "light", name: "forest-light" },
    { theme: "sea", mode: "light", name: "sea-light" },
    { theme: "sakura", mode: "light", name: "sakura-light" },
    { theme: "warm", mode: "dark", name: "warm-dark" },
    { theme: "forest", mode: "dark", name: "forest-dark" },
  ];
  for (const width of [390, 1280]) {
    for (const state of states) {
      const holder = {
        current: profile({
          appearance: {
            theme: state.theme,
            mode: state.mode,
            festive_decorations: true,
          },
        }),
      };
      const app = await launch("/me/appearance", width, signedInNetwork(holder));
      await app.waitFor("id:appearance-page");
      await app.waitFor("id:appearance-theme-warm");
      expect(app.shows(`id:appearance-theme-${state.theme}`)).toBe(true);
      expect(app.shows(`id:appearance-mode-${state.mode}`)).toBe(true);
      await capture(app, `10-appearance-${state.name}-${width}.png`);
    }
  }
}, 300_000);

test("user-themes-screenshots: signed-in discover and me across chosen palettes", async () => {
  const states: { theme: string; mode: "light" | "dark"; name: string }[] = [
    { theme: "warm", mode: "light", name: "warm-light" },
    { theme: "forest", mode: "dark", name: "forest-dark" },
    { theme: "sakura", mode: "light", name: "sakura-light" },
  ];
  for (const width of [390, 1280]) {
    for (const state of states) {
      const holder = {
        current: profile({
          appearance: {
            theme: state.theme,
            mode: state.mode,
            festive_decorations: true,
          },
        }),
      };
      const app = await launch("/discover", width, signedInNetwork(holder));
      await app.waitFor("id:app-shell");
      await app.waitFor("id:activity-card-act-1");
      await capture(app, `11-discover-${state.name}-${width}.png`);
      await app.press("id:nav-me");
      await app.waitFor("id:me-account-card");
      await capture(app, `12-me-${state.name}-${width}.png`);
    }
  }
}, 300_000);

test("user-themes-screenshots: guest home across palettes and schemes", async () => {
  const states: { theme: string; mode: "light" | "dark"; name: string }[] = [
    { theme: "warm", mode: "light", name: "warm-light" },
    { theme: "warm", mode: "dark", name: "warm-dark" },
    { theme: "forest", mode: "dark", name: "forest-dark" },
    { theme: "sakura", mode: "light", name: "sakura-light" },
  ];
  for (const width of [390, 1280]) {
    for (const state of states) {
      const app = await launch("/", width, guestNetwork(), {
        storage: {
          "gm:appearance": JSON.stringify({
            theme: state.theme,
            mode: state.mode,
            festive_decorations: true,
          }),
        },
      });
      await app.waitFor("id:guest-home");
      await app.waitFor("id:guest-activity-act-1");
      await capture(app, `13-guest-${state.name}-${width}.png`);
    }
  }
}, 300_000);
