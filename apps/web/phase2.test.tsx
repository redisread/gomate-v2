import { expect, open, test } from "nsh/test";
import type {
  ActivityDetail,
  ActivityPublic,
  ActivityViewer,
  LocationPublic,
} from "@gomate/app/types";

// Not about appearance: pin the campaign clock outside the Christmas window so
// the suite stays deterministic while the real wall clock is inside it.
const OFF_CAMPAIGN_NOW = Date.parse("2026-06-01T04:00:00.000Z");

const ORIGIN = "https://gomate.test";
const CITY = { id: "city-sz", name: "深圳市" };
const TAG_1 = { id: "tag-1", name: "古建" };
const TAG_2 = { id: "tag-2", name: "摄影" };

type Req = { method: string; url: string; body?: string | null };
type Net = NonNullable<NonNullable<Parameters<typeof open>[1]>["network"]>;

const SESSION = {
  user: { id: "u-1", email: "linmo@example.com", nickname: "林默" },
};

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
    open_activity_count: 2,
    ...overrides,
  };
}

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
    going_count: 1,
    spots_left: 4,
    recruitment_open: true,
    lifecycle: "pending_confirmation",
    plan_revision: 1,
    confirmed_at: null,
    cancelled_at: null,
    host: { nickname: "林默", avatar_url: null },
    created_at: "2026-12-19T08:00:00.000Z",
    updated_at: "2026-12-19T08:00:00.000Z",
    ...overrides,
  };
}

function viewer(overrides: Partial<ActivityViewer> = {}): ActivityViewer {
  return {
    role: "host",
    joined: true,
    membership: null,
    conversation_id: "conv-1",
    left_reason: null,
    can_join: false,
    can_leave: false,
    can_confirm: true,
    can_edit: true,
    can_cancel: true,
    can_remove_members: true,
    can_read_group: true,
    can_ask_host: false,
    can_view_members: true,
    ...overrides,
  };
}

function detail(overrides: Partial<ActivityDetail> = {}): ActivityDetail {
  return { ...activity(), viewer: viewer(), ...overrides };
}

function profile(overrides: Record<string, unknown> = {}) {
  return {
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
    ...overrides,
  };
}

function shell(overrides: Record<string, unknown> = {}) {
  return {
    "GET */v1/auth/get-session": { status: 200, body: SESSION },
    "GET */v1/cities": { status: 200, body: { items: [CITY] } },
    "GET */v1/tags": { status: 200, body: { items: [TAG_1, TAG_2] } },
    "GET */v1/me/unread": {
      status: 200,
      body: { total: 0, direct: 0, activity_group: 0, notices: 0 },
    },
    "GET */v1/conversations?*": { status: 200, body: { items: [], next_cursor: null } },
    "GET */v1/notices?*": {
      status: 200,
      body: { items: [], next_cursor: null, unread_count: 0 },
    },
    "GET */v1/locations?*": {
      status: 200,
      body: {
        items: [
          location(),
          location({ id: "loc-2", name: "深圳湾公园", address: "深圳市南山区滨海大道" }),
        ],
        next_cursor: null,
      },
    },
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
    host: { params: { api_base: ORIGIN, start, now: OFF_CAMPAIGN_NOW } },
    network,
    ...(options.manualClock ? { clock: {} } : {}),
  });
}

function problem(status: number, code: string, extra: Record<string, unknown> = {}) {
  return {
    status,
    body: {
      type: `urn:gomate:problem:${code}`,
      title: code,
      status,
      code,
      ...extra,
    },
  };
}

type App = Awaited<ReturnType<typeof launch>>;

async function fillPublishBasics(app: App) {
  await app.type("id:publish-title", "  南头古城巷弄散步  ");
  await app.press("id:publish-location");
  await app.waitFor("id:location-option-loc-1");
  await app.press("id:location-option-loc-1");
  await app.press("id:location-apply");
  await app.waitUntil(() => !app.shows("id:location-dialog"));
  await app.press("id:publish-type-citywalk");
  await app.type("id:publish-start-date", "2026-12-26");
  await app.type("id:publish-start-time", "16:30");
  await app.type("id:publish-end-date", "2026-12-26");
  await app.type("id:publish-end-time", "18:00");
  await app.type("id:publish-capacity", "5");
}

test("publish form validates each field and reviews the arrangement before submitting", async () => {
  const postBodies: unknown[] = [];
  const network = shell({
    "POST */v1/activities": (request: Req) => {
      postBodies.push(JSON.parse(request.body ?? "{}"));
      return {
        status: 201,
        body: detail({
          id: "act-new",
          title: "南头古城巷弄散步",
          description: "",
          tags: [TAG_1],
          starts_at: "2026-12-26T08:30:00.000Z",
          ends_at: "2026-12-26T10:00:00.000Z",
          capacity: 5,
          is_multi_stop: true,
        }),
      };
    },
  });
  const app = await launch("/activities/new", network);
  await app.waitFor("id:publish-title");
  expect(app.texts()).toContain("发起活动");
  expect(app.texts()).toContain("活动标题 *");
  expect(app.texts()).toContain("主地点 *");
  expect(app.texts()).toContain("起止时间 * · 深圳时间");
  expect(app.texts()).toContain("总容量（含你） *");
  expect(app.texts()).toContain("主要玩法 · 单选");
  expect(app.texts()).toContain("公共标签 · 可多选");
  expect(app.shows("id:publish-type-citywalk")).toBe(true);
  expect(app.shows("id:publish-tag-tag-1")).toBe(true);

  await app.press("id:publish-next");
  await app.waitFor("id:publish-error");
  expect(app.texts()).toContain("请填写活动标题");
  expect(app.texts()).toContain("活动标题为必填项。");

  await app.type("id:publish-title", "南头古城巷弄散步");
  await app.press("id:publish-next");
  await app.waitUntil(() => app.texts().includes("请选择主地点"));

  await app.press("id:publish-location");
  await app.waitFor("id:location-option-loc-1");
  expect(app.texts()).toContain("只选一处。途经地点写在路线说明里。");
  expect(app.texts()).toContain("深圳湾公园");
  await app.press("id:location-option-loc-2");
  await app.press("id:location-apply");
  await app.waitUntil(() => app.texts().includes("深圳 · 深圳湾公园"));

  await app.press("id:publish-next");
  await app.waitUntil(() => app.texts().includes("请选择主要玩法"));
  await app.press("id:publish-type-citywalk");

  await app.press("id:publish-next");
  await app.waitUntil(() => app.texts().includes("请填写正确的起止时间"));

  await app.type("id:publish-start-date", "2026-12-26");
  await app.type("id:publish-start-time", "16:30");
  await app.type("id:publish-end-date", "2026-12-26");
  await app.type("id:publish-end-time", "16:00");
  await app.type("id:publish-capacity", "5");
  await app.press("id:publish-next");
  await app.waitUntil(() => app.texts().includes("结束须晚于开始"));
  expect(app.texts()).toContain("修改结束时间后再继续。");

  await app.clear("id:publish-end-time");
  await app.type("id:publish-end-time", "18:00");
  await app.clear("id:publish-capacity");
  await app.type("id:publish-capacity", "1");
  await app.press("id:publish-next");
  await app.waitUntil(() => app.texts().includes("总容量需为 2–100 人"));
  await app.clear("id:publish-capacity");
  await app.type("id:publish-capacity", "5");

  await app.press("id:publish-tag-tag-1");
  await app.press("id:publish-tag-tag-2");
  await app.press("id:publish-multi-stop");
  await app.type("id:publish-description", "从南门牌坊走到中山公园。   ");

  await app.press("id:publish-next");
  await app.waitFor("id:publish-summary");
  expect(app.texts()).toContain("核对安排");
  expect(app.texts()).toContain("主地点与玩法已选 · 你计入总人数。");
  expect(app.texts()).toContain("尚未发布");
  expect(app.texts()).toContain("SAT 12 / 26 · 深圳时间");
  expect(app.texts()).toContain("16:30 — 18:00");
  expect(app.texts()).toContain("主地点\u3000深圳 · 深圳湾公园");
  expect(app.texts()).toContain("标签\u3000古建、摄影");
  expect(app.texts()).toContain("总容量 5 人");
  expect(postBodies.length).toBe(0);

  await app.press("id:publish-back");
  await app.waitFor("id:publish-title");
  await app.press("id:publish-next");
  await app.waitFor("id:publish-summary");
  await app.press("id:publish-submit");
  await app.waitFor("id:publish-success-title");
  expect(postBodies.length).toBe(1);
  const body = postBodies[0] as Record<string, unknown>;
  expect(typeof body.request_key).toBe("string");
  expect(String(body.request_key).length).toBeGreaterThan(0);
  expect(body.title).toBe("南头古城巷弄散步");
  expect(body.description).toBe("从南门牌坊走到中山公园。");
  expect(body.primary_location_id).toBe("loc-2");
  expect(body.type).toBe("citywalk");
  expect(body.tag_ids).toEqual(["tag-1", "tag-2"]);
  expect(body.starts_at).toBe("2026-12-26T08:30:00.000Z");
  expect(body.ends_at).toBe("2026-12-26T10:00:00.000Z");
  expect(body.capacity).toBe(5);
  expect(body.is_multi_stop).toBe(true);

  expect(app.texts()).toContain("活动已经发布");
  expect(app.texts()).toContain("你是第一位同行者。活动群已建立，尚未确认成行。");
  expect(app.texts()).toContain("管理这场活动");
  expect(app.texts()).toContain("查看公开详情");
});

test("publish retries reuse the request key and a conflict clears it", async () => {
  const postKeys: string[] = [];
  let calls = 0;
  const network = shell({
    "GET */v1/activities/act-new": { status: 200, body: detail({ id: "act-new" }) },
    "POST */v1/activities": (request: Req) => {
      const body = JSON.parse(request.body ?? "{}") as { request_key: string };
      postKeys.push(body.request_key);
      calls += 1;
      if (calls === 1) return problem(409, "request_key_conflict");
      if (calls === 2) return problem(503, "internal_error");
      return { status: 201, body: detail({ id: "act-new" }) };
    },
  });
  const app = await launch("/activities/new", network);
  await app.waitFor("id:publish-title");
  await fillPublishBasics(app);
  await app.press("id:publish-next");
  await app.waitFor("id:publish-summary");

  // First attempt conflicts: the key is dropped and the user can retry.
  await app.press("id:publish-submit");
  await app.waitFor("id:publish-error");
  expect(app.texts()).toContain("请求冲突，请重试");

  // Second attempt gets a fresh key and fails with a server error; a third
  // attempt with the same draft reuses that key.
  await app.press("id:publish-submit");
  await app.waitUntil(() => calls === 2 && app.texts().includes("服务暂时不可用，请稍后重试"));
  await app.press("id:publish-submit");
  await app.waitFor("id:publish-success-title");
  expect(postKeys.length).toBe(3);
  expect(postKeys[0]).not.toBe(postKeys[1]);
  expect(postKeys[1]).toBe(postKeys[2]);

  await app.press("id:publish-manage");
  await app.waitFor("id:activity-title");
});

test("publish requires sign-in and returns to the publish form afterwards", async () => {
  let signedIn = false;
  const network = shell({
    "GET */v1/auth/get-session": () => ({
      status: 200,
      body: signedIn ? SESSION : null,
    }),
    "POST */v1/auth/sign-in/email": () => {
      signedIn = true;
      return { status: 200, body: { token: "test", user: SESSION.user } };
    },
  });
  const app = await launch("/activities/new", network);
  await app.waitFor("id:require-login");
  expect(app.texts()).toContain("登录后发起活动。");
  await app.press("id:require-login");
  await app.waitFor("id:login-title");
  await app.type("id:email", "linmo@example.com");
  await app.type("id:password", "secret123");
  await app.press("id:sign-in");
  await app.waitFor("id:publish-title");
  expect(app.texts()).toContain("发起活动");
});

test("edit form locks place and schedule after members join and patches only changed fields", async () => {
  const original = detail({
    going_count: 3,
    spots_left: 2,
    plan_revision: 4,
    viewer: viewer({ can_edit: true }),
  });
  const updated = detail({
    ...original,
    title: "南头古城巷弄散步（夜游）",
    description: "从南门牌坊走到中山公园，约 2 公里。带手电。",
    going_count: 3,
    spots_left: 2,
    plan_revision: 5,
  });
  const patchBodies: unknown[] = [];
  let patched = false;
  const network = shell({
    "GET */v1/activities/act-1": () => ({ status: 200, body: patched ? updated : original }),
    "PATCH */v1/activities/act-1": (request: Req) => {
      patchBodies.push(JSON.parse(request.body ?? "{}"));
      patched = true;
      return { status: 200, body: updated };
    },
  });
  const app = await launch("/activities/act-1/edit", network);
  await app.waitFor("id:edit-title");
  expect(app.value("id:edit-title")).toBe("南头古城巷弄散步");
  expect(app.shows("id:edit-start-date")).toBe(false);
  expect(app.shows("id:edit-location")).toBe(true);
  expect(app.texts()).toContain("主地点 · 已有报名，已锁定");
  expect(app.texts()).toContain("起止时间 · 已有报名，已锁定");
  expect(app.texts()).toContain("深圳 · 南头古城");
  expect(app.texts()).toContain("2026-12-26 16:30 — 2026-12-26 18:00");
  expect(app.texts()).toContain("已有报名记录，主地点和时间已锁定。");

  await app.press("id:edit-next");
  await app.waitFor("id:edit-error");
  expect(app.texts()).toContain("没有修改任何内容");

  await app.type("id:edit-title", "（夜游）");
  await app.type("id:edit-description", "带手电。");
  await app.press("id:edit-next");
  await app.waitFor("id:edit-diff");
  expect(app.texts()).toContain("核对这次修改");
  expect(app.texts()).toContain("将修改：活动标题、路线与说明");
  expect(app.texts()).toContain("原路线说明");
  expect(app.texts()).toContain("新路线说明");
  expect(app.texts()).toContain("从南门牌坊走到中山公园，约 2 公里。");
  expect(app.texts()).toContain("从南门牌坊走到中山公园，约 2 公里。带手电。");
  expect(patchBodies.length).toBe(0);

  await app.press("id:edit-back");
  await app.waitFor("id:edit-title");
  expect(app.value("id:edit-title")).toBe("南头古城巷弄散步（夜游）");
  await app.press("id:edit-next");
  await app.waitFor("id:edit-diff");
  await app.press("id:edit-save");
  await app.waitFor("id:activity-title");
  expect(patchBodies).toEqual([
    {
      plan_revision: 4,
      title: "南头古城巷弄散步（夜游）",
      description: "从南门牌坊走到中山公园，约 2 公里。带手电。",
    },
  ]);
  await app.waitFor("id:notice");
  expect(app.texts()).toContain("活动已更新");
  expect(app.texts()).toContain("南头古城巷弄散步（夜游）");
});

test("edit refreshes on plan_changed and reports locked and capacity errors", async () => {
  let revision = 2;
  const base = detail({ going_count: 1, plan_revision: 1 });
  let patchCalls = 0;
  const network = shell({
    "GET */v1/activities/act-1": () => ({
      status: 200,
      body: detail({ ...base, plan_revision: revision }),
    }),
    "PATCH */v1/activities/act-1": (request: Req) => {
      patchCalls += 1;
      const body = JSON.parse(request.body ?? "{}") as { plan_revision: number; title?: string };
      if (patchCalls === 1) {
        revision = 2;
        return problem(409, "plan_changed", { current_plan_revision: 2 });
      }
      if (body.plan_revision !== 2)
        return problem(409, "plan_changed", { current_plan_revision: 2 });
      return {
        status: 200,
        body: detail({ ...base, title: body.title ?? base.title, plan_revision: 3 }),
      };
    },
  });
  const app = await launch("/activities/act-1/edit", network);
  await app.waitFor("id:edit-title");
  await app.type("id:edit-title", "（更新）");
  await app.press("id:edit-next");
  await app.waitFor("id:edit-diff");
  await app.press("id:edit-save");
  await app.waitFor("id:edit-error");
  expect(app.texts()).toContain("活动安排有更新");
  expect(app.texts()).toContain("已为你刷新最新信息，请核对后再保存。");
  await app.press("id:edit-reload");
  await app.waitUntil(() => !app.shows("id:edit-error"));
  await app.press("id:edit-save");
  await app.waitFor("id:activity-title");
  expect(patchCalls).toBe(2);

  // capacity_below_going uses the current going count in the copy.
  let capCalls = 0;
  const capNetwork = shell({
    "GET */v1/activities/act-2": {
      status: 200,
      body: detail({ id: "act-2", going_count: 4, plan_revision: 2 }),
    },
    "PATCH */v1/activities/act-2": () => {
      capCalls += 1;
      if (capCalls === 1) return problem(409, "capacity_below_going");
      return problem(409, "activity_locked");
    },
  });
  const capApp = await launch("/activities/act-2/edit", capNetwork);
  await capApp.waitFor("id:edit-title");
  expect(capApp.shows("id:edit-start-date")).toBe(false);
  await capApp.clear("id:edit-capacity");
  await capApp.type("id:edit-capacity", "4");
  await capApp.press("id:edit-next");
  await capApp.waitFor("id:edit-diff");
  await capApp.press("id:edit-save");
  await capApp.waitFor("id:edit-error");
  expect(capApp.texts()).toContain("容量不能少于 4 人");
  expect(capApp.texts()).toContain("当前已有 4 人参加，含发起人。请调整容量后再保存。");
  await capApp.press("id:edit-reload");
  await capApp.waitUntil(() => !capApp.shows("id:edit-error"));
  await capApp.press("id:edit-save");
  await capApp.waitFor("id:edit-error");
  expect(capApp.texts()).toContain("未能保存修改");
  expect(capApp.texts()).toContain("已有报名记录，主地点和时间已锁定。");
});

test("edit entry rejects non-hosts and activities that are no longer editable", async () => {
  const nonHost = await launch(
    "/activities/act-1/edit",
    shell({
      "GET */v1/activities/act-1": {
        status: 200,
        body: detail({ viewer: viewer({ role: "member", can_edit: false, joined: true }) }),
      },
    }),
  );
  await nonHost.waitFor("id:edit-load-error");
  expect(nonHost.texts()).toContain("只有发起人可以编辑活动。");
  await nonHost.press("id:edit-back-activity");
  await nonHost.waitFor("id:activity-title");

  const confirmed = await launch(
    "/activities/act-1/edit",
    shell({
      "GET */v1/activities/act-1": {
        status: 200,
        body: detail({
          lifecycle: "confirmed",
          confirmed_at: "2026-12-19T09:00:00.000Z",
          viewer: viewer({ can_edit: false }),
        }),
      },
    }),
  );
  await confirmed.waitFor("id:edit-load-error");
  expect(confirmed.texts()).toContain("活动已确认成行，不能再编辑安排。");
});

test("my trips filters by when and role, paginates with a cursor, and keeps cancelled hosted activities", async () => {
  const hostedPending = detail({
    id: "trip-1",
    title: "我发起的待确认活动",
    starts_at: "2026-12-12T08:30:00.000Z",
    ends_at: "2026-12-12T10:00:00.000Z",
    viewer: viewer({ role: "host", can_edit: true }),
  });
  const joinedConfirmed = detail({
    id: "trip-2",
    title: "已加入的成行活动",
    lifecycle: "confirmed",
    confirmed_at: "2026-12-19T09:00:00.000Z",
    going_count: 3,
    viewer: viewer({
      role: "member",
      joined: true,
      can_edit: false,
      can_confirm: false,
      can_cancel: false,
      can_remove_members: false,
    }),
  });
  const hostedCancelled = detail({
    id: "trip-3",
    title: "已取消的发起活动",
    lifecycle: "cancelled",
    cancelled_at: "2026-12-19T09:00:00.000Z",
    viewer: viewer({ role: "host", can_edit: false }),
  });
  const pastItem = detail({
    id: "trip-4",
    title: "过去的散步",
    lifecycle: "ended",
    viewer: viewer({ role: "member", can_edit: false, can_confirm: false }),
  });
  const requests: string[] = [];
  let pastCalls = 0;
  const network = shell({
    "GET */v1/activities/trip-4": { status: 200, body: pastItem },
    "GET */v1/me/activities?*": (request: Req) => {
      requests.push(request.url);
      const query = new URL(request.url).searchParams;
      const when = query.get("when");
      const role = query.get("role");
      if (when === "past") {
        pastCalls += 1;
        if (pastCalls === 1) return problem(500, "internal_error");
        return { status: 200, body: { items: [pastItem], next_cursor: null } };
      }
      if (role === "hosted") {
        return {
          status: 200,
          body: { items: [hostedPending, hostedCancelled], next_cursor: null },
        };
      }
      if (role === "joined") {
        return { status: 200, body: { items: [joinedConfirmed], next_cursor: null } };
      }
      if (query.get("cursor") === "trip-cur-2") {
        return { status: 200, body: { items: [hostedCancelled], next_cursor: "trip-cur-3" } };
      }
      if (query.get("cursor") === "trip-cur-3") {
        return { status: 200, body: { items: [], next_cursor: null } };
      }
      return {
        status: 200,
        body: { items: [hostedPending, joinedConfirmed], next_cursor: "trip-cur-2" },
      };
    },
  });
  const app = await launch("/trips", network);
  await app.waitFor("id:trip-item-trip-1");
  expect(app.texts()).toContain("行程 / 我的行程");
  expect(app.texts()).toContain("我的行程");
  expect(app.texts()).toContain("我发起的 · 待确认成行");
  expect(app.texts()).toContain("已加入");
  expect(app.texts()).toContain("12 / 12 SAT");
  expect(app.texts()).toContain("16:30 — 18:00 · 南头古城");
  expect(app.texts()).toContain("查看活动安排 →");

  const first = new URL(requests[0] ?? "").searchParams;
  expect(first.get("when")).toBe("upcoming");
  expect(first.get("role")).toBe(null);
  expect(first.get("limit")).toBe("20");

  await app.waitFor("id:trips-load-more");
  await app.press("id:trips-load-more");
  await app.waitFor("id:trip-item-trip-3");
  expect(app.texts()).toContain("我发起的 · 已取消");
  expect(new URL(requests[1] ?? "").searchParams.get("cursor")).toBe("trip-cur-2");
  await app.waitFor("id:trips-load-more");
  await app.press("id:trips-load-more");
  await app.waitFor("id:trips-end");
  expect(app.shows("id:trips-load-more")).toBe(false);

  await app.press("id:trips-filter-hosted");
  await app.waitUntil(
    () =>
      new URL(requests[requests.length - 1] ?? "").searchParams.get("role") === "hosted" &&
      app.shows("id:trip-item-trip-1") &&
      app.shows("id:trip-item-trip-3") &&
      !app.shows("id:trip-item-trip-2"),
  );
  await app.press("id:trips-filter-joined");
  await app.waitUntil(
    () =>
      new URL(requests[requests.length - 1] ?? "").searchParams.get("role") === "joined" &&
      app.shows("id:trip-item-trip-2") &&
      !app.shows("id:trip-item-trip-1"),
  );
  await app.press("id:trips-filter-all");
  await app.waitUntil(
    () =>
      new URL(requests[requests.length - 1] ?? "").searchParams.get("role") === null &&
      app.shows("id:trip-item-trip-1") &&
      app.shows("id:trip-item-trip-2"),
  );

  // Past tab shows an error with retry, then the history list.
  await app.press("id:trips-tab-past");
  await app.waitFor("id:trips-error");
  expect(app.texts()).toContain("服务暂时不可用，请稍后重试");
  await app.press("id:trips-retry");
  await app.waitFor("id:trip-item-trip-4");
  expect(app.texts()).toContain("行程 / 历史行程");
  expect(app.texts()).toContain("已加入 · 已结束");
  expect(new URL(requests[requests.length - 1] ?? "").searchParams.get("when")).toBe("past");

  await app.press("id:trip-item-trip-4");
  await app.waitFor("id:activity-title");
});

test("my trips empty state offers discover and publish, and publish opens from trips", async () => {
  const network = shell({
    "GET */v1/me/activities?*": { status: 200, body: { items: [], next_cursor: null } },
  });
  const app = await launch("/trips", network);
  await app.waitFor("id:trips-empty");
  expect(app.texts()).toContain("还没有约");
  expect(app.texts()).toContain("加入或发起一场活动后，会出现在这里。");
  expect(app.shows("id:trips-empty-discover")).toBe(true);

  await app.press("id:trips-tab-past");
  await app.waitUntil(() => app.texts().includes("还没有历史行程"));
  expect(app.texts()).toContain("参加过的活动会留在这里，方便回看当时的安排。");
  expect(app.shows("id:trips-empty-publish")).toBe(false);

  await app.press("id:trips-tab-upcoming");
  await app.waitUntil(() => app.texts().includes("还没有约"));
  await app.press("id:trips-empty-publish");
  await app.waitFor("id:publish-title");
  expect(app.texts()).toContain("发起活动");
});

test("me is a read-only profile and the narrow edit page validates, saves with a toast, and confirms discards", async () => {
  let current = profile({ bio: null });
  const patchBodies: unknown[] = [];
  const network = shell({
    "GET */v1/me": () => ({ status: 200, body: current }),
    "PATCH */v1/me": (request: Req) => {
      const body = JSON.parse(request.body ?? "{}") as Record<string, unknown>;
      patchBodies.push(body);
      current = profile({
        nickname: typeof body.nickname === "string" ? body.nickname : current.nickname,
        bio: typeof body.bio === "string" ? body.bio : null,
      });
      return { status: 200, body: current };
    },
  });
  const app = await launch("/me", network, { manualClock: true });
  await app.waitFor("id:me-account-card");
  expect(app.texts()).not.toContain("我的 / 个人中心");
  expect(app.shows("id:me-status")).toBe(false);
  expect(app.accessibility("id:me-nickname")?.level).toBe(1);
  expect(app.texts()).toContain("林默");
  expect(app.texts()).toContain("写一句简介，让同行的人更快认识你");
  expect(app.texts()).toContain("linmo@example.com");
  expect(app.shows("id:me-edit-profile")).toBe(true);
  expect(app.shows("id:profile-form")).toBe(false);
  expect(app.shows("id:profile-edit-page")).toBe(false);

  // Entering the edit page copies the profile into a draft and disables Save until dirty.
  await app.press("id:me-edit-profile");
  await app.waitFor("id:profile-edit-page");
  expect(app.shows("id:shell-narrow")).toBe(false);
  expect(app.shows("id:bottom-nav")).toBe(false);
  expect(app.shows("id:profile-edit-dialog")).toBe(false);
  expect(app.value("id:profile-nickname")).toBe("林默");
  expect(app.value("id:profile-bio")).toBe("");
  expect(app.texts()).toContain("2/30");
  expect(app.texts()).toContain("0/200");
  expect(app.texts()).toContain("昵称会显示在你的行程和消息里；简介会显示在这个页面。");
  expect(app.enabled("id:profile-edit-save")).toBe(false);
  expect(app.accessibility("id:profile-edit-save")?.disabled).toBe(true);

  // Dirty is compared with the entry snapshot: restoring the value disables Save again.
  await app.clear("id:profile-nickname");
  expect(app.enabled("id:profile-edit-save")).toBe(true);
  await app.type("id:profile-nickname", "林默");
  expect(app.enabled("id:profile-edit-save")).toBe(false);

  // Empty / too-long nickname and too-long bio stay in the edit page.
  await app.clear("id:profile-nickname");
  await app.press("id:profile-edit-save");
  await app.waitFor("id:profile-error");
  expect(app.texts()).toContain("昵称不能为空");
  await app.type("id:profile-nickname", "字".repeat(31));
  await app.waitUntil(() => app.texts().includes("31/30"));
  await app.press("id:profile-edit-save");
  await app.waitUntil(() => app.texts().includes("昵称不能超过 30 字"));
  await app.clear("id:profile-nickname");
  await app.type("id:profile-nickname", "林默");
  await app.clear("id:profile-bio");
  await app.type("id:profile-bio", "字".repeat(201));
  await app.waitUntil(() => app.texts().includes("201/200"));
  await app.press("id:profile-edit-save");
  await app.waitUntil(() => app.texts().includes("简介不能超过 200 字"));
  expect(patchBodies.length).toBe(0);

  // Save sends only { nickname, bio } (no gender), returns to read-only and shows a short toast.
  await app.clear("id:profile-bio");
  await app.type("id:profile-bio", "喜欢城市漫步");
  await app.waitUntil(() => app.texts().includes("6/200"));
  expect(app.enabled("id:profile-edit-save")).toBe(true);
  await app.press("id:profile-edit-save");
  await app.waitUntil(() => !app.shows("id:profile-edit-page") && app.shows("id:profile-notice"));
  expect(patchBodies).toEqual([{ nickname: "林默", bio: "喜欢城市漫步" }]);
  expect(app.texts()).toContain("资料已保存");
  expect(app.texts()).toContain("喜欢城市漫步");
  expect(app.shows("id:shell-narrow")).toBe(true);
  expect(app.shows("id:bottom-nav")).toBe(true);
  await app.clock!.runFor(2500);
  await app.waitUntil(() => !app.shows("id:profile-notice"));

  // Cancel without changes exits immediately without a request.
  await app.press("id:me-edit-profile");
  await app.waitFor("id:profile-edit-page");
  await app.press("id:profile-edit-cancel");
  await app.waitUntil(() => !app.shows("id:profile-edit-page") && app.shows("id:me-account-card"));
  expect(app.shows("id:confirm-title")).toBe(false);

  // Cancel with changes asks first: Continue keeps the draft; Discard drops it.
  await app.press("id:me-edit-profile");
  await app.waitFor("id:profile-edit-page");
  await app.clear("id:profile-bio");
  await app.type("id:profile-bio", "新简介");
  await app.press("id:profile-edit-cancel");
  await app.waitFor("id:confirm-title");
  expect(app.texts()).toContain("放弃修改？");
  expect(app.texts()).toContain("你修改的昵称或简介还没有保存。");
  expect(app.texts()).toContain("放弃修改");
  expect(app.texts()).toContain("继续编辑");
  await app.press("id:confirm-cancel");
  await app.waitUntil(() => !app.shows("id:confirm-title"));
  expect(app.shows("id:profile-edit-page")).toBe(true);
  expect(app.value("id:profile-bio")).toBe("新简介");
  await app.press("id:profile-edit-cancel");
  await app.waitFor("id:confirm-title");
  await app.press("id:confirm-action");
  await app.waitUntil(() => !app.shows("id:profile-edit-page") && !app.shows("id:confirm-title"));
  expect(app.texts()).toContain("喜欢城市漫步");
  expect(patchBodies.length).toBe(1);

  // A blank bio saves as null and the read-only page falls back to the empty-bio hint.
  await app.press("id:me-edit-profile");
  await app.waitFor("id:profile-edit-page");
  await app.clear("id:profile-bio");
  await app.press("id:profile-edit-save");
  await app.waitUntil(() => patchBodies.length === 2 && !app.shows("id:profile-edit-page"));
  expect(patchBodies[1]).toEqual({ nickname: "林默", bio: null });
  expect(app.texts()).toContain("写一句简介，让同行的人更快认识你");
});

test("profile save failure keeps the draft and saving disables Save against double submits", async () => {
  let current = profile({ bio: null });
  let attempts = 0;
  const patchBodies: unknown[] = [];
  const network = shell({
    "GET */v1/me": () => ({ status: 200, body: current }),
    "PATCH */v1/me": (request: Req) => {
      attempts += 1;
      const body = JSON.parse(request.body ?? "{}") as Record<string, unknown>;
      patchBodies.push(body);
      if (attempts === 1) return problem(500, "internal_error");
      current = profile({
        nickname: typeof body.nickname === "string" ? body.nickname : current.nickname,
        bio: typeof body.bio === "string" ? body.bio : null,
      });
      return { status: 200, delay: 600, body: current };
    },
  });
  const app = await launch("/me", network, { manualClock: true });
  await app.waitFor("id:me-account-card");
  await app.press("id:me-edit-profile");
  await app.waitFor("id:profile-edit-page");
  await app.clear("id:profile-nickname");
  await app.type("id:profile-nickname", "林默二号");
  await app.press("id:profile-edit-save");
  await app.waitFor("id:profile-error");
  expect(app.texts()).toContain("服务暂时不可用，请稍后重试");
  expect(app.shows("id:profile-edit-page")).toBe(true);
  expect(app.value("id:profile-nickname")).toBe("林默二号");
  expect(app.enabled("id:profile-edit-save")).toBe(true);

  await app.press("id:profile-edit-save");
  await app.waitUntil(() => app.texts().includes("保存中…"));
  expect(app.enabled("id:profile-edit-save")).toBe(false);
  expect(app.accessibility("id:profile-edit-save")?.disabled).toBe(true);
  await app.clock!.runFor(100);
  expect(attempts).toBe(2);
  await app.clock!.runFor(500);
  await app.waitUntil(() => !app.shows("id:profile-edit-page") && app.shows("id:profile-notice"));
  expect(patchBodies[1]).toEqual({ nickname: "林默二号", bio: null });
  expect(app.texts()).toContain("林默二号");
});

test("wide me page uses two columns and its edit dialog shares the dirty discard rules", async () => {
  let current = profile({ bio: "周末散步" });
  const patchBodies: unknown[] = [];
  const network = shell({
    "GET */v1/me": () => ({ status: 200, body: current }),
    "PATCH */v1/me": (request: Req) => {
      const body = JSON.parse(request.body ?? "{}") as Record<string, unknown>;
      patchBodies.push(body);
      current = profile({
        nickname: typeof body.nickname === "string" ? body.nickname : current.nickname,
        bio: typeof body.bio === "string" ? body.bio : null,
      });
      return { status: 200, body: current };
    },
  });
  const app = await launch("/me", network, { width: 1280, height: 900 });
  await app.waitFor("id:me-account-card");
  expect(app.texts()).toContain("周末散步");
  expect(app.shows("id:topbar-account")).toBe(true);
  const identity = app.layout("id:me-identity-card");
  const account = app.layout("id:me-account-card");
  expect(identity).not.toBe(null);
  expect(account).not.toBe(null);
  expect(identity!.width).toBeLessThanOrEqual(265);
  expect(account!.x).toBeGreaterThanOrEqual(identity!.x + identity!.width - 0.5);

  await app.press("id:me-edit-profile");
  await app.waitFor("id:profile-edit-dialog");
  expect(app.shows("id:profile-edit-page")).toBe(false);
  expect(app.enabled("id:profile-edit-save")).toBe(false);
  expect(app.accessibility("id:profile-edit-dialog")?.role).toBe("dialog");
  await app.press("id:profile-edit-close");
  await app.waitUntil(() => !app.shows("id:profile-edit-dialog"));
  expect(app.shows("id:confirm-title")).toBe(false);

  await app.press("id:me-edit-profile");
  await app.waitFor("id:profile-edit-dialog");
  await app.clear("id:profile-bio");
  await app.type("id:profile-bio", "新简介");
  await app.press("id:profile-edit-close");
  await app.waitFor("id:confirm-title");
  expect(app.texts()).toContain("放弃修改？");
  await app.press("id:confirm-cancel");
  await app.waitUntil(() => !app.shows("id:confirm-title"));
  expect(app.shows("id:profile-edit-dialog")).toBe(true);
  expect(app.value("id:profile-bio")).toBe("新简介");
  await app.press("id:profile-edit-cancel");
  await app.waitFor("id:confirm-title");
  await app.press("id:confirm-action");
  await app.waitUntil(() => !app.shows("id:confirm-title") && !app.shows("id:profile-edit-dialog"));
  expect(app.texts()).toContain("周末散步");
  expect(patchBodies.length).toBe(0);

  await app.press("id:me-edit-profile");
  await app.waitFor("id:profile-edit-dialog");
  await app.clear("id:profile-nickname");
  await app.type("id:profile-nickname", "阿默");
  await app.press("id:profile-edit-save");
  await app.waitUntil(() => !app.shows("id:profile-edit-dialog") && app.shows("id:profile-notice"));
  expect(patchBodies).toEqual([{ nickname: "阿默", bio: "周末散步" }]);
  expect(app.texts()).toContain("阿默");
});

test("account email card sends verification, counts down 60 seconds, and reports 429 and network failures", async () => {
  const sendBodies: unknown[] = [];
  let sendCalls = 0;
  const network = shell({
    "GET */v1/me": { status: 200, body: profile() },
    "POST */v1/auth/send-verification-email": (request: Req) => {
      sendCalls += 1;
      sendBodies.push(JSON.parse(request.body ?? "{}"));
      if (sendCalls === 1) return { status: 200, delay: 500, body: { status: true } };
      if (sendCalls === 2) return { status: 200, body: { status: true } };
      if (sendCalls === 3) return problem(429, "rate_limited");
      return { error: "offline" };
    },
  });
  const app = await launch("/me", network, { manualClock: true });
  await app.waitFor("id:me-account-card");
  expect(app.texts()).toContain("未验证");
  expect(app.texts()).toContain("验证邮箱后，活动成行或取消的通知邮件才能送达。");
  expect(app.texts()).toContain("发送验证邮件");
  expect(app.enabled("id:me-send-verification")).toBe(true);

  // While sending, the link is disabled and cannot issue another request.
  await app.press("id:me-send-verification");
  await app.waitUntil(() => app.texts().includes("发送中…"));
  expect(app.enabled("id:me-send-verification")).toBe(false);
  expect(sendBodies).toEqual([{ email: "linmo@example.com" }]);
  await app.clock!.runFor(100);
  expect(sendCalls).toBe(1);

  await app.clock!.runFor(400);
  await app.waitUntil(() => app.texts().includes("已发送，请查收邮箱；没收到可以看看垃圾邮件"));
  expect(app.texts()).toContain("60 秒后可重新发送");
  expect(app.enabled("id:me-send-verification")).toBe(false);
  await app.clock!.runFor(1000);
  await app.waitUntil(() => app.texts().includes("59 秒后可重新发送"));
  expect(sendCalls).toBe(1);
  await app.clock!.runFor(59000);
  await app.waitUntil(() => app.texts().includes("重新发送验证邮件"));
  expect(app.enabled("id:me-send-verification")).toBe(true);

  // Resending succeeds and starts a new cooldown, but leaving and re-entering resets it.
  await app.press("id:me-send-verification");
  await app.waitUntil(() => app.texts().includes("60 秒后可重新发送"));
  expect(sendCalls).toBe(2);
  await app.press("id:nav-trips");
  await app.waitUntil(() => app.accessibility("id:nav-trips")?.selected === true);
  expect(app.shows("id:me-account-card")).toBe(false);
  await app.press("id:nav-me");
  await app.waitUntil(() => app.accessibility("id:nav-me")?.selected === true);
  await app.waitFor("id:me-account-card");
  expect(app.texts()).toContain("发送验证邮件");
  expect(app.texts()).not.toContain("60 秒后可重新发送");
  expect(app.enabled("id:me-send-verification")).toBe(true);

  await app.press("id:me-send-verification");
  await app.waitUntil(() => app.texts().includes("发送太频繁，请稍后再试"));
  expect(app.texts()).toContain("发送验证邮件");
  expect(app.enabled("id:me-send-verification")).toBe(true);
  await app.press("id:me-send-verification");
  await app.waitUntil(() => app.texts().includes("没发出去，请检查网络后重试"));
  expect(sendCalls).toBe(4);

  // Re-entering the page resets the cooldown, and a verified account shows no note/button.
  const resetApp = await launch(
    "/me",
    shell({
      "GET */v1/me": { status: 200, body: profile() },
      "POST */v1/auth/send-verification-email": { status: 200, body: { status: true } },
    }),
  );
  await resetApp.waitFor("id:me-account-card");
  expect(resetApp.texts()).toContain("发送验证邮件");
  expect(resetApp.enabled("id:me-send-verification")).toBe(true);

  const verified = await launch(
    "/me",
    shell({
      "GET */v1/me": { status: 200, body: profile({ email_verified: true }) },
    }),
  );
  await verified.waitFor("id:me-account-card");
  expect(verified.texts()).toContain("已验证");
  expect(verified.shows("id:me-email-note")).toBe(false);
  expect(verified.shows("id:me-send-verification")).toBe(false);
});

test("me current city opens the city dialog, stays on me, and becomes the discover default", async () => {
  const cityGz = { id: "city-gz", name: "广州市" };
  const activityRequests: string[] = [];
  const network = shell({
    "GET */v1/cities": { status: 200, body: { items: [CITY, cityGz] } },
    "GET */v1/me": { status: 200, body: profile() },
    "GET */v1/activities?*": (request: Req) => {
      activityRequests.push(request.url);
      return { status: 200, body: { items: [], next_cursor: null } };
    },
  });
  const app = await launch("/me", network);
  await app.waitFor("id:me-account-card");
  expect(app.texts()).toContain("深圳 ▾");
  await app.press("id:me-city-row");
  await app.waitFor("id:city-dialog-title");
  await app.press("id:city-option-city-gz");
  await app.press("id:city-apply");
  await app.waitUntil(() => !app.shows("id:city-dialog-title"));
  expect(app.shows("id:me-account-card")).toBe(true);
  expect(app.shows("id:me-scroll")).toBe(true);
  expect(app.texts()).toContain("广州 ▾");
  expect(activityRequests.length).toBe(0);

  await app.press("id:nav-discover");
  await app.waitUntil(() =>
    activityRequests.some((url) => new URL(url).searchParams.get("city_id") === "city-gz"),
  );
  expect(app.shows("id:discover-scroll")).toBe(true);
});

test("retired blocks UI: entries are gone and the legacy deep link lands on messages", async () => {
  const network = shell({
    "GET */v1/me": { status: 200, body: profile() },
    "GET */v1/me/blocks": { status: 200, body: { items: [] } },
  });
  const app = await launch("/me", network);
  await app.waitFor("id:me-account-card");
  expect(app.shows("id:me-blocks-row")).toBe(false);
  expect(app.texts().join("\n")).not.toContain("屏蔽名单");

  const messages = await launch("/messages", network);
  await messages.waitFor("id:messages-title");
  expect(messages.shows("id:messages-blocks-entry")).toBe(false);
  expect(messages.texts().join("\n")).not.toContain("屏蔽与举报");

  const legacy = await launch("/messages/blocks", network);
  await legacy.waitFor("id:messages-title");
  expect(legacy.shows("id:blocks-page")).toBe(false);
  expect(legacy.texts().join("\n")).not.toContain("已屏蔽的用户");
});

test("me sign-out row confirms with the new copy and signs out", async () => {
  let signOutCalls = 0;
  const network = shell({
    "GET */v1/me": { status: 200, body: profile() },
    "POST */v1/auth/sign-out": () => {
      signOutCalls += 1;
      return { status: 200, body: { success: true } };
    },
  });
  const app = await launch("/me", network);
  await app.waitFor("id:me-account-card");
  expect(app.texts()).not.toContain("退出后需重新登录才能查看行程与消息");
  await app.press("id:sign-out");
  await app.waitFor("id:confirm-title");
  expect(app.texts()).toContain("退出当前账号？");
  expect(app.texts()).toContain("退出后需重新登录才能查看行程与消息。所选城市仍保存在本设备。");
  expect(app.texts()).toContain("继续使用");
  await app.press("id:confirm-cancel");
  await app.waitUntil(() => !app.shows("id:confirm-title"));
  expect(signOutCalls).toBe(0);
  expect(app.shows("id:me-account-card")).toBe(true);

  await app.press("id:sign-out");
  await app.waitFor("id:confirm-action");
  await app.press("id:confirm-action");
  await app.waitFor("id:require-login");
  expect(signOutCalls).toBe(1);
  expect(app.shows("id:me-account-card")).toBe(false);
  expect(app.texts()).toContain("登录后查看。");
});
