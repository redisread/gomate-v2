import { expect, test } from "nsh/test";
import { parseRoute, routeToPath } from "@gomate/app/routes";
import {
  cityDisplayName,
  localDateTimeInput,
  localDateTimeToIso,
  tripDateLabel,
} from "@gomate/app/format";
import {
  buildActivityPatch,
  changedFieldLabels,
  draftFromActivity,
  emptyDraft,
  validateActivityDraft,
} from "@gomate/app/activity-form";
import type { ActivityDetail } from "@gomate/app/types";
import {
  activityCardStatus,
  activityTypeLabel,
  cannotJoinReason,
  errorMessage,
  lifecycleDescription,
  lifecycleLabel,
  spotsLabel,
} from "@gomate/app/messages";

test("deep links and refreshes resolve to the activity route", () => {
  expect(parseRoute("https://gomate.example/activities/act-1")).toEqual({
    name: "activity",
    id: "act-1",
  });
  expect(parseRoute("/activities/act-2/")).toEqual({ name: "activity", id: "act-2" });
  expect(routeToPath({ name: "activity", id: "act-1" })).toBe("/activities/act-1");
});

test("the root and the shell pages resolve to their routes", () => {
  expect(parseRoute("/")).toEqual({ name: "discover", cityId: null, type: null, tagIds: [] });
  expect(parseRoute("/discover?city_id=city-sz&type=citywalk&tag_ids=t1,t2")).toEqual({
    name: "discover",
    cityId: "city-sz",
    type: "citywalk",
    tagIds: ["t1", "t2"],
  });
  expect(routeToPath({ name: "discover", cityId: null, type: null, tagIds: [] })).toBe("/");
  expect(
    routeToPath({ name: "discover", cityId: "city-sz", type: "citywalk", tagIds: ["t1", "t2"] }),
  ).toBe("/discover?city_id=city-sz&type=citywalk&tag_ids=t1%2Ct2");

  expect(parseRoute("/places?city_id=city-sz")).toEqual({
    name: "places",
    cityId: "city-sz",
    q: "",
    type: null,
    tagIds: [],
    hasOpen: false,
    placeId: null,
  });
  expect(
    routeToPath({
      name: "places",
      cityId: null,
      q: "",
      type: null,
      tagIds: [],
      hasOpen: false,
      placeId: null,
    }),
  ).toBe("/places");
  expect(parseRoute("/places/loc-1")).toEqual({ name: "place", id: "loc-1" });
  expect(routeToPath({ name: "place", id: "loc-1" })).toBe("/places/loc-1");

  expect(parseRoute("/trips")).toEqual({ name: "trips" });
  expect(parseRoute("/messages")).toEqual({ name: "messages" });
  expect(parseRoute("/me")).toEqual({ name: "me" });
  expect(routeToPath({ name: "trips" })).toBe("/trips");
  expect(routeToPath({ name: "messages" })).toBe("/messages");
  expect(routeToPath({ name: "me" })).toBe("/me");

  expect(parseRoute("/about")).toEqual({ name: "about" });
  expect(parseRoute("/about/")).toEqual({ name: "about" });
  expect(parseRoute("/about?from=home#team")).toEqual({ name: "about" });
  expect(routeToPath({ name: "about" })).toBe("/about");

  expect(parseRoute("/activities/new")).toEqual({ name: "publish" });
  expect(routeToPath({ name: "publish" })).toBe("/activities/new");
  expect(parseRoute("/activities/act-1/edit")).toEqual({ name: "activity_edit", id: "act-1" });
  expect(parseRoute("/activities/act-1/edit/")).toEqual({ name: "activity_edit", id: "act-1" });
  expect(routeToPath({ name: "activity_edit", id: "act-1" })).toBe("/activities/act-1/edit");
});

test("places search and filter params round-trip and parse tolerantly", () => {
  expect(
    parseRoute("/places?city_id=city-sz&q=%E5%8D%97%E5%A4%B4&type=citywalk&tag_ids=t1,t2&open=1"),
  ).toEqual({
    name: "places",
    cityId: "city-sz",
    q: "南头",
    type: "citywalk",
    tagIds: ["t1", "t2"],
    hasOpen: true,
    placeId: null,
  });
  expect(
    routeToPath({
      name: "places",
      cityId: "city-sz",
      q: "南头 古城",
      type: "hiking",
      tagIds: ["t1", "t2"],
      hasOpen: true,
      placeId: null,
    }),
  ).toBe(
    "/places?city_id=city-sz&q=%E5%8D%97%E5%A4%B4%20%E5%8F%A4%E5%9F%8E&type=hiking&tag_ids=t1%2Ct2&open=1",
  );
  expect(
    routeToPath({
      name: "places",
      cityId: "city-sz",
      q: "",
      type: null,
      tagIds: [],
      hasOpen: false,
      placeId: null,
    }),
  ).toBe("/places?city_id=city-sz");
  // Unknown type is ignored, long q is capped, tags are trimmed/deduped, open only "1".
  expect(
    parseRoute(
      `/places?q=${encodeURIComponent(`  ${"字".repeat(60)}  `)}&type=other&tag_ids=%20t1,,t1,t2%20&open=0`,
    ),
  ).toEqual({
    name: "places",
    cityId: null,
    q: "字".repeat(50),
    type: null,
    tagIds: ["t1", "t2"],
    hasOpen: false,
    placeId: null,
  });
  expect(parseRoute("/places?open=true&type=travel")).toEqual({
    name: "places",
    cityId: null,
    q: "",
    type: "travel",
    tagIds: [],
    hasOpen: false,
    placeId: null,
  });
});

test("places selected place (`place`) round-trips after the filters and treats blanks as none", () => {
  const route = {
    name: "places" as const,
    cityId: "city-sz",
    q: "",
    type: null,
    tagIds: [],
    hasOpen: true,
    placeId: "loc-2",
  };
  expect(routeToPath(route)).toBe("/places?city_id=city-sz&open=1&place=loc-2");
  expect(parseRoute("/places?city_id=city-sz&open=1&place=loc-2")).toEqual(route);
  expect(parseRoute("/places?city_id=city-sz&place=")).toEqual({
    name: "places",
    cityId: "city-sz",
    q: "",
    type: null,
    tagIds: [],
    hasOpen: false,
    placeId: null,
  });
  expect(parseRoute("/places?place=%20%20")).toEqual({
    name: "places",
    cityId: null,
    q: "",
    type: null,
    tagIds: [],
    hasOpen: false,
    placeId: null,
  });
});

test("login keeps only app-relative return targets", () => {
  expect(parseRoute("/login?next=%2Factivities%2Fact-1")).toEqual({
    name: "login",
    next: "/activities/act-1",
    oauthQuery: null,
    mode: "sign-in",
  });
  expect(parseRoute("/login?next=%2Fdiscover%3Fcity_id%3Dcity-sz")).toEqual({
    name: "login",
    next: "/discover?city_id=city-sz",
    oauthQuery: null,
    mode: "sign-in",
  });
  expect(parseRoute("https://gomate.example/login?next=https%3A%2F%2Fevil.example")).toEqual({
    name: "login",
    next: "/",
    oauthQuery: null,
    mode: "sign-in",
  });
  expect(parseRoute("https://gomate.example/login?next=%2F%2Fevil.example")).toEqual({
    name: "login",
    next: "/",
    oauthQuery: null,
    mode: "sign-in",
  });
  expect(parseRoute("/login?next=%2F%5Cevil.example")).toEqual({
    name: "login",
    next: "/",
    oauthQuery: null,
    mode: "sign-in",
  });
  expect(parseRoute("/login?next=%2Flogin%3Fnext%3D%2Ftrips")).toEqual({
    name: "login",
    next: "/",
    oauthQuery: null,
    mode: "sign-in",
  });
  expect(
    routeToPath({ name: "login", next: "/activities/act-1", oauthQuery: null, mode: "sign-in" }),
  ).toBe("/login?next=%2Factivities%2Fact-1");
});

test("login mode=sign-up round-trips and only sign-up links carry it", () => {
  expect(parseRoute("/login?next=%2Fdiscover%3Fcity_id%3Dcity-sz&mode=sign-up")).toEqual({
    name: "login",
    next: "/discover?city_id=city-sz",
    oauthQuery: null,
    mode: "sign-up",
  });
  expect(parseRoute("/login?next=%2F&mode=sign-in")).toEqual({
    name: "login",
    next: "/",
    oauthQuery: null,
    mode: "sign-in",
  });
  expect(parseRoute("/login?next=%2F&mode=other")).toEqual({
    name: "login",
    next: "/",
    oauthQuery: null,
    mode: "sign-in",
  });
  expect(parseRoute("/login?next=%2F")).toEqual({
    name: "login",
    next: "/",
    oauthQuery: null,
    mode: "sign-in",
  });
  expect(
    routeToPath({
      name: "login",
      next: "/discover?city_id=city-sz",
      oauthQuery: null,
      mode: "sign-up",
    }),
  ).toBe("/login?next=%2Fdiscover%3Fcity_id%3Dcity-sz&mode=sign-up");
  expect(
    routeToPath({
      name: "login",
      next: "/discover?city_id=city-sz",
      oauthQuery: null,
      mode: "sign-in",
    }),
  ).toBe("/login?next=%2Fdiscover%3Fcity_id%3Dcity-sz");
  expect(routeToPath({ name: "login", next: "/", oauthQuery: "a=1", mode: "sign-in" })).toBe(
    "/login?oauth_query=a%3D1",
  );
  expect(routeToPath({ name: "login", next: "/", oauthQuery: "a=1", mode: "sign-up" })).toBe(
    "/login?oauth_query=a%3D1&mode=sign-up",
  );
});

test("unknown addresses fall back to null", () => {
  expect(parseRoute("https://gomate.example/elsewhere")).toBe(null);
  expect(parseRoute(null)).toBe(null);
  expect(parseRoute("not a url :::")).toBe(null);
});

test("UI copy follows the shared terminology table", () => {
  expect(lifecycleLabel("pending_confirmation")).toBe("待确认");
  expect(lifecycleLabel("confirmed")).toBe("已成行");
  expect(lifecycleLabel("in_progress")).toBe("进行中");
  expect(lifecycleLabel("ended")).toBe("已结束");
  expect(lifecycleLabel("cancelled")).toBe("已取消");
  expect(lifecycleLabel("unformed")).toBe("未成行");
  expect(lifecycleLabel("something_new")).toBe("活动");
  expect(lifecycleDescription("pending_confirmation")).toBe("尚未确认，到开始时再判断");
  expect(activityTypeLabel("citywalk")).toBe("城市漫步");
  expect(activityTypeLabel("travel")).toBe("旅行");
  expect(activityTypeLabel("unknown")).toBe("活动");
  expect(spotsLabel(3, 5, 2)).toBe("3/5 · 还空着 2 个位");
  expect(
    activityCardStatus({
      going_count: 5,
      capacity: 5,
      spots_left: 0,
      recruitment_open: true,
      lifecycle: "pending_confirmation",
    }),
  ).toBe("已满员 · 5/5 人");
  expect(
    activityCardStatus({
      going_count: 4,
      capacity: 5,
      spots_left: 1,
      recruitment_open: false,
      lifecycle: "confirmed",
    }),
  ).toBe("已成行 · 4/5 人");
  expect(
    cannotJoinReason({
      spots_left: 0,
      recruitment_open: true,
      lifecycle: "pending_confirmation",
      viewer: { left_reason: null },
    }),
  ).toBe("这场已满，未能加入");
  expect(
    cannotJoinReason({
      spots_left: 2,
      recruitment_open: false,
      lifecycle: "confirmed",
      viewer: { left_reason: null },
    }),
  ).toBe("招募已关闭，无法加入");
  expect(
    cannotJoinReason({
      spots_left: 2,
      recruitment_open: true,
      lifecycle: "pending_confirmation",
      viewer: { left_reason: "removed" },
    }),
  ).toBe("你已被移除，无法再次加入");
});

test("format helpers present city names and convert form time in the activity timezone", () => {
  expect(cityDisplayName("深圳市")).toBe("深圳");
  expect(cityDisplayName("深圳")).toBe("深圳");
  expect(cityDisplayName(" 深圳市 ")).toBe("深圳");
  expect(localDateTimeToIso("2026-12-26", "16:30", "Asia/Shanghai")).toBe(
    "2026-12-26T08:30:00.000Z",
  );
  expect(localDateTimeToIso("2026-12-26", "16:30", "UTC")).toBe("2026-12-26T16:30:00.000Z");
  expect(localDateTimeToIso("2026-02-30", "16:30", "Asia/Shanghai")).toBe(null);
  expect(localDateTimeToIso("2026-12-26", "24:00", "Asia/Shanghai")).toBe(null);
  expect(localDateTimeInput("2026-12-26T08:30:00.000Z", "Asia/Shanghai")).toEqual({
    date: "2026-12-26",
    time: "16:30",
  });
  expect(tripDateLabel("2026-12-12T08:30:00.000Z", "Asia/Shanghai")).toBe("12 / 12 SAT");
});

test("activity draft validation and edit diff follow contract §3.2", () => {
  const base = {
    ...emptyDraft(),
    title: "  南头古城巷弄散步  ",
    locationId: "loc-1",
    type: "citywalk",
    startDate: "2026-12-26",
    startTime: "16:30",
    endDate: "2026-12-26",
    endTime: "18:00",
    capacity: "5",
  };
  const now = Date.parse("2026-12-19T08:00:00.000Z");
  const ok = validateActivityDraft(base, "Asia/Shanghai", now);
  expect(ok.ok).toBe(true);
  if (ok.ok) {
    expect(ok.value.title).toBe("南头古城巷弄散步");
    expect(ok.value.starts_at).toBe("2026-12-26T08:30:00.000Z");
    expect(ok.value.ends_at).toBe("2026-12-26T10:00:00.000Z");
    expect(ok.value.capacity).toBe(5);
  }

  const cases: Array<[Record<string, unknown>, string]> = [
    [{ title: "   " }, "请填写活动标题"],
    [{ title: "字".repeat(61) }, "活动标题不能超过 60 字"],
    [{ locationId: null }, "请选择主地点"],
    [{ type: "" }, "请选择主要玩法"],
    [{ endTime: "16:00" }, "结束须晚于开始"],
    [{ startDate: "2026-12-01" }, "开始时间须晚于现在"],
    [{ startDate: "2026-13-01" }, "请填写正确的起止时间"],
    [{ capacity: "1" }, "总容量需为 2–100 人"],
    [{ capacity: "101" }, "总容量需为 2–100 人"],
    [{ capacity: "4.5" }, "总容量需为 2–100 人"],
    [{ description: "字".repeat(2001) }, "路线与说明不能超过 2000 字"],
  ];
  for (const [patch, title] of cases) {
    const result = validateActivityDraft({ ...base, ...patch }, "Asia/Shanghai", now);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.title).toBe(title);
  }

  const original: ActivityDetail = {
    id: "act-1",
    title: "南头古城巷弄散步",
    description: "从南门牌坊走到中山公园，约 2 公里。",
    type: "citywalk",
    tags: [{ id: "tag-1", name: "古建" }],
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
    plan_revision: 3,
    confirmed_at: null,
    cancelled_at: null,
    host: { nickname: "阿晴", avatar_url: null },
    created_at: "2026-12-19T08:00:00.000Z",
    updated_at: "2026-12-19T08:00:00.000Z",
    viewer: null,
  };
  const loaded = draftFromActivity(original);
  expect(loaded.startDate).toBe("2026-12-26");
  expect(loaded.startTime).toBe("16:30");
  expect(loaded.capacity).toBe("5");
  const unchanged = validateActivityDraft(loaded, original.timezone, now);
  expect(unchanged.ok).toBe(true);
  if (unchanged.ok) {
    expect(changedFieldLabels(original, unchanged.value)).toEqual([]);
    expect(buildActivityPatch(original, unchanged.value)).toEqual({ plan_revision: 3 });
  }
  const edited = validateActivityDraft(
    { ...loaded, title: "南头古城夜游", capacity: "6", tagIds: ["tag-1", "tag-2"] },
    original.timezone,
    now,
  );
  expect(edited.ok).toBe(true);
  if (edited.ok) {
    expect(changedFieldLabels(original, edited.value)).toEqual(["活动标题", "标签", "总容量"]);
    expect(buildActivityPatch(original, edited.value)).toEqual({
      plan_revision: 3,
      title: "南头古城夜游",
      tag_ids: ["tag-1", "tag-2"],
      capacity: 6,
    });
  }
});

test("problem codes map to Chinese messages without exposing API titles", () => {
  expect(errorMessage("invalid_credentials")).toBe("邮箱或密码不正确");
  expect(errorMessage("activity_full")).toBe("这场已满，未能加入");
  expect(errorMessage("plan_changed")).toBe("活动安排有更新，已刷新最新信息，请确认后再加入");
  expect(errorMessage("recruitment_closed")).toBe("招募已关闭，无法加入");
  expect(errorMessage("activity_started")).toBe("活动已开始，无法加入");
  expect(errorMessage("activity_cancelled")).toBe("活动已取消");
  expect(errorMessage("removed_cannot_rejoin")).toBe("你已被移除，无法再次加入");
  expect(errorMessage("city_not_open")).toBe("这个城市尚未开放");
  expect(errorMessage("unknown_future_code")).toBe("操作未成功，请稍后重试");
});

test("phase 2 conversation, notice and identity routes round-trip", () => {
  expect(parseRoute("/messages/conv-1")).toEqual({ name: "conversation", id: "conv-1" });
  expect(routeToPath({ name: "conversation", id: "conv-1" })).toBe("/messages/conv-1");
  expect(parseRoute("/messages/notices")).toEqual({ name: "notices" });
  expect(routeToPath({ name: "notices" })).toBe("/messages/notices");
  expect(parseRoute("/messages/notices/nt-1")).toEqual({ name: "notice", id: "nt-1" });
  expect(routeToPath({ name: "notice", id: "nt-1" })).toBe("/messages/notices/nt-1");
  expect(parseRoute("/activities/act-1/ask-host")).toEqual({
    name: "ask_host",
    activityId: "act-1",
  });
  expect(routeToPath({ name: "ask_host", activityId: "act-1" })).toBe("/activities/act-1/ask-host");
  // The blocks page was retired on 2026-12-20; the legacy deep link lands on the messages list.
  expect(parseRoute("/messages/blocks")).toEqual({ name: "messages" });
  expect(parseRoute("/messages/blocks/")).toEqual({ name: "messages" });
  expect(parseRoute("/verify-email?token=tok%2B1")).toEqual({
    name: "verify_email",
    token: "tok+1",
  });
  expect(routeToPath({ name: "verify_email", token: "tok+1" })).toBe("/verify-email?token=tok%2B1");
  expect(parseRoute("/verify-email")).toEqual({ name: "verify_email", token: null });
  expect(parseRoute("/reset-password?token=rt-1")).toEqual({
    name: "reset_password",
    token: "rt-1",
  });
  expect(routeToPath({ name: "reset_password", token: null })).toBe("/reset-password");
});
