import { expect, open, test } from "nsh/test";
import type { ActivityPublic, LocationPublic, Tag } from "@gomate/app/types";
import { OFF_CAMPAIGN_NOW, ORIGIN, makeActivity, makePlace, type Req } from "./test-fixtures";

/**
 * Task #100: desktop (wide) places tab — compact row list with wrapping
 * filters and a result count, a detail pane that auto-selects a place, and
 * the selected place kept in `?place=` (deep link, refresh, back/forward,
 * filter changes). Narrow places stays the card list it was.
 *
 * Browser back/forward between two selected places (same list key → only the
 * detail pane reloads) shares `follow` → `navigate` with links; the headless
 * engine has no browser history, so that path is checked on preview with a
 * real browser (docs/design-places-desktop.md §4).
 */

const CITY_SZ = { id: "city-sz", name: "深圳" };
const TAG_WEEKEND: Tag = { id: "tag-weekend", name: "周末" };
const TAG_COFFEE: Tag = { id: "tag-coffee", name: "咖啡" };
const TAG_PHOTO: Tag = { id: "tag-photography", name: "摄影" };
const TAG_1: Tag = { id: "tag-1", name: "古建" };

function places(): LocationPublic[] {
  return [
    makePlace("loc-1", {
      name: "南头古城",
      description: "街巷里是城墙遗迹、老屋和小店。",
      address: "深圳市南山区南头街道",
      suitable_activity_types: ["citywalk", "hiking"],
      tags: [TAG_WEEKEND, TAG_COFFEE, TAG_PHOTO, TAG_1],
      open_activity_count: 2,
    }),
    makePlace("loc-2", {
      name: "深圳湾公园",
      description: "沿着海滨栈道走到红树林。",
      address: "深圳市南山区滨海大道",
      suitable_activity_types: ["hiking"],
      tags: [TAG_WEEKEND],
      open_activity_count: 0,
    }),
    makePlace("loc-3", {
      name: "蛇口老街",
      description: "海风和老街小吃。",
      address: "深圳市南山区蛇口",
      suitable_activity_types: ["food_and_drink"],
      tags: [],
      open_activity_count: 1,
    }),
  ];
}

function filtered(url: string): LocationPublic[] {
  const query = new URL(url).searchParams;
  let items = places();
  const term = (query.get("q") ?? "").trim().toLowerCase();
  if (term.length > 0) {
    items = items.filter((item) =>
      [item.name, item.description, item.address ?? ""].some((field) =>
        field.toLowerCase().includes(term),
      ),
    );
  }
  const type = query.get("type");
  if (type !== null && type.length > 0) {
    items = items.filter((item) =>
      (item.suitable_activity_types as readonly string[]).includes(type),
    );
  }
  const tagIds = (query.get("tag_ids") ?? "").split(",").filter((id) => id.length > 0);
  if (tagIds.length > 0) {
    items = items.filter((item) => tagIds.every((id) => item.tags.some((tag) => tag.id === id)));
  }
  if (query.get("has_open") === "1") items = items.filter((item) => item.open_activity_count > 0);
  return items;
}

function activitiesAt(locationId: string): ActivityPublic[] {
  if (locationId !== "loc-1") return [];
  return [
    makeActivity({
      id: "act-1",
      title: "南头古城巷弄散步",
      primary_location: {
        id: "loc-1",
        name: "南头古城",
        address: "深圳市南山区",
        cover_image: null,
      },
    }),
  ];
}

async function launch(start: string, width = 1280) {
  const listRequests: string[] = [];
  const placeRequests: string[] = [];
  const network = {
    "GET */v1/auth/get-session": {
      status: 200,
      body: { user: { id: "u-me", email: "linmo@example.com", name: "林默", nickname: "林默" } },
    },
    "GET */v1/cities": { status: 200, body: { items: [CITY_SZ] } },
    "GET */v1/tags": {
      status: 200,
      body: { items: [TAG_WEEKEND, TAG_COFFEE, TAG_PHOTO, TAG_1] },
    },
    "GET */v1/me/unread": {
      status: 200,
      body: { total: 0, direct: 0, activity_group: 0, notices: 0 },
    },
    "GET */v1/conversations?*": { status: 200, body: { items: [], next_cursor: null } },
    "GET */v1/notices?*": {
      status: 200,
      body: { items: [], next_cursor: null, unread_count: 0 },
    },
    "GET */v1/locations?*": (request: Req) => {
      listRequests.push(request.url);
      return { status: 200, body: { items: filtered(request.url), next_cursor: null } };
    },
    "GET */v1/locations/*": (request: Req) => {
      const id = request.url.split("/v1/locations/")[1]?.split("?")[0] ?? "";
      placeRequests.push(id);
      const item = places().find((entry) => entry.id === id);
      return item === undefined
        ? { status: 404, body: { code: "not_found", status: 404 } }
        : { status: 200, body: item };
    },
    "GET */v1/activities?*": (request: Req) => {
      const locationId = new URL(request.url).searchParams.get("location_id") ?? "";
      return { status: 200, body: { items: activitiesAt(locationId), next_cursor: null } };
    },
  };
  const app = await open("./oauth-test-entry.tsx", {
    platform: "web",
    width,
    height: width >= 900 ? 900 : 844,
    host: { params: { api_base: ORIGIN, start, now: OFF_CAMPAIGN_NOW } },
    network,
  });
  return { app, listRequests, placeRequests };
}

test("wide places: auto-selects the first place, compact rows, result count and wrapping filters", async () => {
  const { app, placeRequests } = await launch("/places?city_id=city-sz");
  await app.waitFor("id:places-split");
  await app.waitFor("id:place-name");
  expect(app.texts("id:place-name")).toEqual(["南头古城"]);
  expect(app.shows("id:places-guide")).toBe(false);
  expect(app.accessibility("id:location-card-loc-1")?.selected).toBe(true);
  expect(placeRequests).toEqual(["loc-1"]);

  // Compact rows: thumbnail + name + suitable + at most two tags (+N), no long description.
  await app.waitFor("id:location-count-loc-1");
  const card1 = app.texts("id:location-card-loc-1").join("|");
  expect(card1).toContain("南头古城");
  expect(card1).toContain("适合 城市漫步 · 徒步");
  expect(card1).toContain("2 个活动可加入");
  expect(card1).toContain("+2");
  expect(card1).not.toContain("街巷里是城墙遗迹");
  // Places without open activities carry no badge and no "暂无活动" row.
  expect(app.shows("id:location-count-loc-2")).toBe(false);
  expect(app.texts().join("|")).not.toContain("暂无活动");
  // Breadcrumbs stay narrow-only.
  expect(app.texts().join("|")).not.toContain("地点 / 地点列表");
  expect(app.texts().join("|")).not.toContain("地点 / 地点介绍");
  // Detail pane: wider column with the share entry beside the place name.
  expect(app.texts("id:place-share")).toEqual(["分享地点 ↗"]);
  await app.waitFor("id:place-activity-count");
  expect(app.texts("id:place-activity-count")).toEqual(["2 个活动"]);

  // Wide filters wrap instead of scrolling sideways, so every chip is on screen.
  await app.waitFor("id:places-type-wrap");
  await app.waitFor("id:places-tag-wrap");
  expect(app.shows("id:places-type-scroll")).toBe(false);
  expect(app.shows("id:places-tag-scroll")).toBe(false);
  expect(app.shows("id:places-type-food_and_drink")).toBe(true);
  expect(app.shows("id:places-tag-common-tag-coffee")).toBe(true);
  expect(app.shows("id:places-tags-open")).toBe(true);

  // Result count follows the active filters.
  await app.waitFor("id:places-result-count");
  expect(app.texts("id:places-result-count")).toEqual(["共 3 个地点"]);
  await app.press("id:places-type-hiking");
  await app.waitUntil(() => app.texts("id:places-result-count").join("") === "找到 2 个地点");
  expect(app.shows("id:location-card-loc-3")).toBe(false);
  await app.press("id:places-type-hiking");
  await app.waitUntil(() => app.texts("id:places-result-count").join("") === "共 3 个地点");
});

test("wide places: filter changes keep a still-matching selection and fall back to the first result otherwise", async () => {
  const { app } = await launch("/places?city_id=city-sz");
  await app.waitFor("id:place-name");
  await app.press("id:location-card-loc-2");
  await app.waitUntil(() => app.accessibility("id:location-card-loc-2")?.selected === true);
  await app.waitUntil(() => app.texts("id:place-name").join("") === "深圳湾公园");
  await app.waitFor("id:place-empty");
  expect(app.texts("id:place-activity-count")).toEqual(["0 个活动"]);
  // The wide empty-activities card drops the narrow-only "other places" button.
  expect(app.shows("id:place-see-places")).toBe(false);
  expect(app.shows("id:place-see-all")).toBe(true);

  // hiking still includes loc-2 -> selection and detail pane stay put.
  await app.press("id:places-type-hiking");
  await app.waitUntil(() => app.texts("id:places-result-count").join("") === "找到 2 个地点");
  expect(app.accessibility("id:location-card-loc-2")?.selected).toBe(true);
  expect(app.texts("id:place-name")).toEqual(["深圳湾公园"]);
  expect(app.shows("id:location-card-loc-3")).toBe(false);

  // open-only drops loc-2 -> falls back to the first remaining place (loc-1).
  await app.press("id:places-open-only");
  await app.waitUntil(() => app.texts("id:places-result-count").join("") === "找到 1 个地点");
  await app.waitUntil(() => app.texts("id:place-name").join("") === "南头古城");
  expect(app.accessibility("id:location-card-loc-1")?.selected).toBe(true);
  expect(app.shows("id:location-card-loc-2")).toBe(false);

  // A search with no match empties the list and clears the selection (guide shows).
  await app.type("id:places-search", "不存在的地方");
  await app.submit("id:places-search");
  await app.waitFor("id:places-empty-filtered");
  await app.waitUntil(() => app.shows("id:places-guide"));
  expect(app.shows("id:place-name")).toBe(false);

  // Clearing brings the full list back and selects the first place again.
  await app.press("id:places-empty-clear");
  await app.waitUntil(() => app.shows("id:location-card-loc-3"));
  await app.waitFor("id:place-name");
  await app.waitUntil(() => app.accessibility("id:location-card-loc-1")?.selected === true);
  expect(app.texts("id:place-name")).toEqual(["南头古城"]);
});

test("wide places: ?place= deep link selects that place and an unknown id falls back to the first", async () => {
  const deep = await launch("/places?city_id=city-sz&place=loc-3");
  await deep.app.waitFor("id:place-name");
  expect(deep.app.texts("id:place-name")).toEqual(["蛇口老街"]);
  expect(deep.app.accessibility("id:location-card-loc-3")?.selected).toBe(true);
  expect(deep.app.shows("id:places-guide")).toBe(false);
  expect(deep.app.shows("id:location-card-loc-1")).toBe(true);

  const unknown = await launch("/places?city_id=city-sz&place=loc-missing");
  await unknown.app.waitFor("id:place-name");
  await unknown.app.waitUntil(() => unknown.app.texts("id:place-name").join("") === "南头古城");
  expect(unknown.app.accessibility("id:location-card-loc-1")?.selected).toBe(true);
  expect(unknown.app.shows("id:place-error")).toBe(false);
  expect(unknown.app.shows("id:places-guide")).toBe(false);
});

test("wide places: selection keeps one detail at a time and re-pressing it loads nothing", async () => {
  const { app, listRequests, placeRequests } = await launch("/places?city_id=city-sz");
  await app.waitFor("id:place-name");
  await app.waitUntil(() => app.texts("id:place-name").join("") === "南头古城");
  expect(listRequests.length).toBe(1);

  await app.press("id:location-card-loc-2");
  await app.waitUntil(() => app.texts("id:place-name").join("") === "深圳湾公园");
  expect(app.accessibility("id:location-card-loc-2")?.selected).toBe(true);
  expect(app.accessibility("id:location-card-loc-1")?.selected).toBe(false);
  // Selecting a place never refetches the list.
  expect(listRequests.length).toBe(1);

  // Pressing the already-selected row changes nothing and loads no detail again.
  await app.press("id:location-card-loc-2");
  await app.waitUntil(() => app.texts("id:place-name").join("") === "深圳湾公园");
  expect(placeRequests).toEqual(["loc-1", "loc-2"]);
  expect(listRequests.length).toBe(1);

  // The detail pane stays on the selected place when its activity list is empty.
  expect(app.shows("id:place-empty")).toBe(true);
  expect(app.shows("id:place-see-places")).toBe(false);
  expect(app.shows("id:place-see-all")).toBe(true);
});

test("narrow places stays a full card list without auto-selection", async () => {
  const { app } = await launch("/places?city_id=city-sz", 390);
  await app.waitFor("id:location-card-loc-1");
  expect(app.shows("id:places-split")).toBe(false);
  expect(app.shows("id:place-name")).toBe(false);
  expect(app.shows("id:places-type-scroll")).toBe(true);
  expect(app.shows("id:places-type-wrap")).toBe(false);
  expect(app.shows("id:places-result-count")).toBe(false);
  expect(app.texts()).toContain("地点 / 地点列表");
  // Narrow cards keep the full description, all tags (+overflow) and "暂无活动".
  const card1 = app.texts("id:location-card-loc-1").join("|");
  expect(card1).toContain("街巷里是城墙遗迹");
  expect(card1).toContain("+1");
  expect(app.texts("id:location-card-loc-2").join("|")).toContain("暂无活动");

  await app.press("id:location-card-loc-1");
  await app.waitFor("id:place-name");
  expect(app.shows("id:place-back")).toBe(true);
  expect(app.texts()).toContain("地点 / 地点介绍");
  expect(app.shows("id:place-share")).toBe(true);
  // Narrow keeps the full place detail with the activity list under it.
  await app.waitFor("id:activity-card-act-1");
  await app.press("id:place-back");
  await app.waitUntil(() => app.shows("id:places-scroll"));
  await app.press("id:location-card-loc-2");
  await app.waitFor("id:place-empty");
  expect(app.shows("id:place-see-places")).toBe(true);
  expect(app.shows("id:place-see-all")).toBe(true);
});
