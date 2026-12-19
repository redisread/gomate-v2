import { expect, test } from "nsh/test";
import { parseRoute, routeToPath } from "@gomate/app/routes";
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
  });
  expect(routeToPath({ name: "places", cityId: null })).toBe("/places");
  expect(parseRoute("/places/loc-1")).toEqual({ name: "place", id: "loc-1" });
  expect(routeToPath({ name: "place", id: "loc-1" })).toBe("/places/loc-1");

  expect(parseRoute("/trips")).toEqual({ name: "trips" });
  expect(parseRoute("/messages")).toEqual({ name: "messages" });
  expect(parseRoute("/me")).toEqual({ name: "me" });
  expect(routeToPath({ name: "trips" })).toBe("/trips");
  expect(routeToPath({ name: "messages" })).toBe("/messages");
  expect(routeToPath({ name: "me" })).toBe("/me");
});

test("login keeps only app-relative return targets", () => {
  expect(parseRoute("/login?next=%2Factivities%2Fact-1")).toEqual({
    name: "login",
    next: "/activities/act-1",
    oauthQuery: null,
  });
  expect(parseRoute("/login?next=%2Fdiscover%3Fcity_id%3Dcity-sz")).toEqual({
    name: "login",
    next: "/discover?city_id=city-sz",
    oauthQuery: null,
  });
  expect(parseRoute("https://gomate.example/login?next=https%3A%2F%2Fevil.example")).toEqual({
    name: "login",
    next: "/",
    oauthQuery: null,
  });
  expect(parseRoute("https://gomate.example/login?next=%2F%2Fevil.example")).toEqual({
    name: "login",
    next: "/",
    oauthQuery: null,
  });
  expect(parseRoute("/login?next=%2F%5Cevil.example")).toEqual({
    name: "login",
    next: "/",
    oauthQuery: null,
  });
  expect(parseRoute("/login?next=%2Flogin%3Fnext%3D%2Ftrips")).toEqual({
    name: "login",
    next: "/",
    oauthQuery: null,
  });
  expect(routeToPath({ name: "login", next: "/activities/act-1", oauthQuery: null })).toBe(
    "/login?next=%2Factivities%2Fact-1",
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
