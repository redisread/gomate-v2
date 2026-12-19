import { expect, test } from "nsh/test";
import { parseRoute, routeToPath } from "@gomate/app/routes";
import { errorMessage, lifecycleLabel, spotsLabel } from "@gomate/app/messages";

test("deep links and refreshes resolve to the activity route", () => {
  expect(parseRoute("https://gomate.example/activities/act-1")).toEqual({
    name: "activity",
    id: "act-1",
  });
  expect(parseRoute("/activities/act-2/")).toEqual({ name: "activity", id: "act-2" });
  expect(routeToPath({ name: "activity", id: "act-1" })).toBe("/activities/act-1");
});

test("login keeps only app-relative return targets", () => {
  expect(parseRoute("/login?next=%2Factivities%2Fact-1")).toEqual({
    name: "login",
    next: "/activities/act-1",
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
  expect(routeToPath({ name: "login", next: "/activities/act-1", oauthQuery: null })).toBe(
    "/login?next=%2Factivities%2Fact-1",
  );
});

test("unknown addresses and the root fall back to home or null", () => {
  expect(parseRoute("/")).toEqual({ name: "home" });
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
  expect(spotsLabel(3, 5, 2)).toBe("3/5 · 还空着 2 个位");
});

test("problem codes map to Chinese messages without exposing API titles", () => {
  expect(errorMessage("invalid_credentials")).toBe("邮箱或密码不正确");
  expect(errorMessage("activity_full")).toBe("这场已满，未能加入");
  expect(errorMessage("plan_changed")).toBe("活动安排有更新，已刷新最新信息，请确认后再加入");
  expect(errorMessage("recruitment_closed")).toBe("招募已关闭，无法加入");
  expect(errorMessage("unknown_future_code")).toBe("操作未成功，请稍后重试");
});
