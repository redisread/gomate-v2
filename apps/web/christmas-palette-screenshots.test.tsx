import { open, test } from "nsh/test";
import type { ActivityDetail, ActivityPublic, LocationPublic } from "@gomate/app/types";

/**
 * Screenshot evidence for the Christmas palette redesign (task #77).
 * Run with `nsh test --target web --filter christmas-palette-screenshots` to
 * draw PNGs into the gitignored apps/web/.nsh/web-screenshots directory.
 */

const ORIGIN = "https://gomate.test";
const FESTIVE_TIME = Date.parse("2026-12-25T04:00:00.000Z"); // Beijing 12:00
const OFF_CAMPAIGN_TIME = Date.parse("2026-06-01T04:00:00.000Z");
const SHOT_DIR = ".nsh/web-screenshots";

const CITY_SZ = { id: "city-sz", name: "深圳" };

const SESSION_USER = {
  id: "u-me",
  email: "linmo@example.com",
  name: "林默",
  nickname: "林默",
};

function profile(theme: string, mode: "light" | "dark" = "light"): Record<string, unknown> {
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
    appearance: { theme, mode, festive_decorations: true },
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
        holder.current = profile("warm");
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
    [`GET */v1/activities/${ACTIVITIES[0]!.id}`]: {
      status: 200,
      body: { ...ACTIVITIES[0], viewer: null } as ActivityDetail,
    },
    [`GET */v1/activities/${ACTIVITIES[0]!.id}/members`]: {
      status: 200,
      body: {
        items: [
          {
            user_id: "u-host",
            nickname: "阿晴",
            avatar_url: null,
            role: "host",
            joined_at: "2026-12-19T08:00:00.000Z",
            left_at: null,
            left_reason: null,
          },
        ],
      },
    },
  } as Net;
}

type App = Awaited<ReturnType<typeof open>>;
let canCapture = true;

async function capture(app: App, name: string, settleMs = 300): Promise<void> {
  if (!canCapture) return;
  try {
    await app.wait(settleMs);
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
  options: {
    now?: number;
    colorScheme?: "light" | "dark";
    storage?: Record<string, string>;
  } = {},
): Promise<App> {
  return open("./oauth-test-entry.tsx", {
    platform: "web",
    width,
    height: width >= 900 ? 900 : 844,
    host: {
      params: {
        api_base: ORIGIN,
        start,
        ...(options.now === undefined ? {} : { now: options.now }),
      },
    },
    network,
    ...(options.colorScheme === undefined ? {} : { colorScheme: options.colorScheme }),
    ...(options.storage === undefined ? {} : { storage: options.storage }),
  });
}

test("christmas-palette-screenshots: light and dark home, discover, detail and login", async () => {
  for (const width of [390, 1280]) {
    for (const scheme of ["light", "dark"] as const) {
      const storage = {
        "gm:appearance": JSON.stringify({
          theme: "warm",
          mode: scheme,
          festive_decorations: true,
        }),
      };
      const guest = await launch("/", width, guestNetwork(), {
        now: FESTIVE_TIME,
        colorScheme: scheme,
        storage,
      });
      await guest.waitFor("id:guest-home");
      await guest.waitFor("id:guest-activity-act-1");
      await guest.waitFor("id:appearance-snow");
      await capture(guest, `01-christmas-${scheme}-home-${width}.png`, 600);

      const holder = { current: profile("warm", scheme) };
      const signedIn = await launch("/discover", width, signedInNetwork(holder), {
        now: FESTIVE_TIME,
        colorScheme: scheme,
        storage,
      });
      await signedIn.waitFor("id:app-shell");
      await signedIn.waitFor("id:activity-card-act-1");
      await signedIn.waitFor("id:appearance-snow");
      await capture(signedIn, `02-christmas-${scheme}-discover-${width}.png`, 450);
      await signedIn.press("id:activity-card-act-1");
      await signedIn.waitFor("id:activity-title");
      await capture(signedIn, `03-christmas-${scheme}-detail-${width}.png`, 300);
      const login = await launch("/login", width, guestNetwork(), {
        now: FESTIVE_TIME,
        colorScheme: scheme,
        storage,
      });
      await login.waitFor("id:login-title");
      await capture(login, `04-christmas-${scheme}-login-${width}.png`, 300);
    }
  }
}, 360_000);

test("christmas-palette-screenshots: four existing themes home for shadow regression", async () => {
  for (const width of [1280, 390]) {
    for (const theme of ["warm", "forest", "sea", "sakura"]) {
      const app = await launch("/", width, guestNetwork(), {
        now: OFF_CAMPAIGN_TIME,
        colorScheme: "light",
        storage: {
          "gm:appearance": JSON.stringify({
            theme,
            mode: "light",
            festive_decorations: true,
          }),
        },
      });
      await app.waitFor("id:guest-home");
      await app.waitFor("id:guest-activity-act-1");
      await capture(app, `05-theme-${theme}-home-${width}.png`, 300);
    }
  }
}, 240_000);
