import { expect, test } from "nsh/test";
import {
  OFF_CAMPAIGN_NOW,
  baseShell,
  makeActivity,
  makeLocation,
  makeViewer,
  openTestApp,
  problem,
  type Net,
  type Req,
} from "./test-fixtures";

const CITY = { id: "city-sz", name: "深圳" };
const SESSION = {
  user: { id: "u-me", email: "linmo@example.com", name: "林默", nickname: "林默" },
};

function launch(start: string, overrides: Record<string, unknown>) {
  return openTestApp(
    start,
    baseShell(overrides, { cities: [CITY], session: SESSION }) as Net,
    { now: OFF_CAMPAIGN_NOW },
    { width: 390, height: 844 },
  );
}

test("discover error shows the retry button without silent retries, then recovers", async () => {
  let calls = 0;
  const app = await launch("/", {
    "GET */v1/activities?*": () => {
      calls += 1;
      if (calls === 1) return problem(500, "internal");
      return { status: 200, body: { items: [makeActivity()], next_cursor: null } };
    },
  });
  await app.waitFor("id:discover-error");
  expect(calls).toBe(1);
  expect(app.shows("id:discover-retry")).toBe(true);
  expect(app.shows("id:discover-empty")).toBe(false);
  await app.press("id:discover-retry");
  await app.waitFor("id:activity-card-act-1");
  expect(calls).toBe(2);
  expect(app.shows("id:discover-error")).toBe(false);
});

test("place not_found maps to the existing copy and retry reloads detail and activities", async () => {
  let placeCalls = 0;
  const loc = makeLocation({ id: "loc-1" });
  const activity = makeActivity();
  const app = await launch("/places/loc-1", {
    "GET */v1/locations/loc-1": () => {
      placeCalls += 1;
      if (placeCalls === 1) return problem(404, "not_found");
      return { status: 200, body: loc };
    },
    "GET */v1/activities?*": { status: 200, body: { items: [activity], next_cursor: null } },
  });
  await app.waitFor("id:place-error");
  expect(app.texts()).toContain("地点不存在或已不可见");
  expect(app.shows("id:place-retry")).toBe(true);
  expect(app.shows("id:place-activities-error")).toBe(false);
  await app.press("id:place-retry");
  await app.waitFor("id:place-name");
  await app.waitFor("id:activity-card-act-1");
  expect(placeCalls).toBe(2);
  expect(app.shows("id:place-error")).toBe(false);
});

test("place activities load-more failure shows retry and reset reloads the first page", async () => {
  const loc = makeLocation({ id: "loc-1", open_activity_count: 2 });
  const a1 = makeActivity({ id: "act-1" });
  const a2 = makeActivity({ id: "act-2", title: "周日早茶" });
  const cursors: Array<string | null> = [];
  let firstPageCalls = 0;
  const app = await launch("/places/loc-1", {
    "GET */v1/locations/loc-1": { status: 200, body: loc },
    "GET */v1/activities?*": (request: Req) => {
      const query = new URL(request.url).searchParams;
      const cursor = query.get("cursor");
      cursors.push(cursor);
      if (cursor === "cur-2") return problem(500, "internal");
      firstPageCalls += 1;
      if (firstPageCalls === 1) {
        return { status: 200, body: { items: [a1], next_cursor: "cur-2" } };
      }
      return { status: 200, body: { items: [a1, a2], next_cursor: null } };
    },
  });
  await app.waitFor("id:activity-card-act-1");
  await app.waitFor("id:place-load-more");
  await app.press("id:place-load-more");
  await app.waitFor("id:place-activities-error");
  expect(app.shows("id:place-activities-retry")).toBe(true);
  expect(app.shows("id:activity-card-act-1")).toBe(false);
  await app.press("id:place-activities-retry");
  await app.waitFor("id:activity-card-act-2");
  expect(cursors).toEqual([null, "cur-2", null]);
  expect(app.shows("id:place-activities-error")).toBe(false);
  expect(app.shows("id:place-load-more")).toBe(false);
});

test("activity actions invalidate cached place detail and activities for the next visit", async () => {
  let placeCalls = 0;
  let activityListCalls = 0;
  const app = await launch("/places/loc-1", {
    "GET */v1/locations/loc-1": () => {
      placeCalls += 1;
      return {
        status: 200,
        body: makeLocation({ id: "loc-1", open_activity_count: placeCalls === 1 ? 1 : 2 }),
      };
    },
    "GET */v1/activities?*": () => {
      activityListCalls += 1;
      if (activityListCalls === 1) {
        return {
          status: 200,
          body: { items: [makeActivity({ going_count: 3, spots_left: 2 })], next_cursor: null },
        };
      }
      return {
        status: 200,
        body: { items: [makeActivity({ going_count: 4, spots_left: 1 })], next_cursor: null },
      };
    },
    "GET */v1/activities/act-1": {
      status: 200,
      body: { ...makeActivity(), viewer: makeViewer() },
    },
    "POST */v1/activities/act-1/join": {
      status: 201,
      body: {
        ...makeActivity({ going_count: 4, spots_left: 1 }),
        viewer: makeViewer({ role: "member", joined: true, can_join: false, can_leave: true }),
      },
    },
  });
  await app.waitFor("id:place-name");
  await app.waitFor("id:activity-card-act-1");
  expect(placeCalls).toBe(1);
  expect(activityListCalls).toBe(1);
  expect(app.texts()).toContain("1 个活动");
  expect(app.texts()).toContain("3/5 · 还空着 2 个位");

  await app.press("id:activity-card-act-1");
  await app.waitFor("id:join");
  await app.press("id:join");
  await app.waitFor("id:joined-status");
  await app.press("id:activity-back");
  await app.waitUntil(
    () =>
      placeCalls === 2 &&
      activityListCalls === 2 &&
      app.shows("id:place-name") &&
      app.texts().includes("2 个活动") &&
      app.texts().includes("4/5 · 还空着 1 个位"),
  );
  expect(app.shows("id:place-loading")).toBe(false);
});
