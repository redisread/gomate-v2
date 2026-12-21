import { expect, test } from "nsh/test";
import type { ActivityPublic, LocationPublic, Paged } from "@gomate/app/types";
import {
  GUEST_COVER_PALETTES,
  GUEST_RECENT_KEY,
  GUEST_RECENT_MAX,
  coverInitial,
  coverPalette,
  drawPlace,
  fetchAllPages,
  hashPlaceId,
  hotActivities,
  hotPlaces,
  normalizeRecent,
  placeCoverSrc,
  readRecent,
  writeRecent,
  type GuestRecentStorage,
} from "@gomate/app/guest-home";
import { hostCredit } from "@gomate/app/messages";

function place(id: string, overrides: Partial<LocationPublic> = {}): LocationPublic {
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
    ...overrides,
  };
}

function activity(id: string, overrides: Partial<ActivityPublic> = {}): ActivityPublic {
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
    going_count: 1,
    spots_left: 4,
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

function memoryStorage(initial: Record<string, string> = {}): GuestRecentStorage & {
  data: Record<string, string>;
} {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => (key in data ? (data[key] ?? null) : null),
    setItem: (key, value) => {
      data[key] = value;
    },
  };
}

test("drawPlace picks equally likely indexes from the candidates with the injected rng", () => {
  const pool = [place("a"), place("b"), place("c")];
  expect(drawPlace([], [])).toBe(null);
  expect(drawPlace(pool, [], () => 0)?.place.id).toBe("a");
  expect(drawPlace(pool, [], () => 0.3333)?.place.id).toBe("a");
  expect(drawPlace(pool, [], () => 1 / 3)?.place.id).toBe("b");
  expect(drawPlace(pool, [], () => 0.6666)?.place.id).toBe("b");
  expect(drawPlace(pool, [], () => 2 / 3)?.place.id).toBe("c");
  expect(drawPlace(pool, [], () => 0.999999)?.place.id).toBe("c");
  // Out-of-range rng values are clamped instead of indexing past the array.
  expect(drawPlace(pool, [], () => 1)?.place.id).toBe("c");
  expect(drawPlace(pool, [], () => -1)?.place.id).toBe("a");
  expect(drawPlace(pool, [], () => Number.NaN)?.place.id).toBe("a");
});

test("drawPlace avoids recently drawn places and reports how many were skipped", () => {
  const pool = [place("a"), place("b"), place("c")];
  const first = drawPlace(pool, ["a"], () => 0);
  expect(first?.place.id).toBe("b");
  expect(first?.avoided).toBe(1);
  expect(first?.recent).toEqual(["a", "b"]);

  const second = drawPlace(pool, ["a", "b"], () => 0.5);
  expect(second?.place.id).toBe("c");
  expect(second?.avoided).toBe(2);
  expect(second?.recent).toEqual(["a", "b", "c"]);

  // Ids not in the pool do not count as avoided pool places.
  const foreign = drawPlace(pool, ["somewhere-else"], () => 0);
  expect(foreign?.place.id).toBe("a");
  expect(foreign?.avoided).toBe(0);
  expect(foreign?.recent).toEqual(["somewhere-else", "a"]);
});

test("drawPlace falls back to the whole pool when everything was drawn recently", () => {
  const pool = [place("a"), place("b")];
  const all = drawPlace(pool, ["a", "b"], () => 0);
  expect(all?.place.id).toBe("a");
  expect(all?.avoided).toBe(0);
  expect(all?.recent).toEqual(["b", "a"]);
});

test("the recent list dedupes with the newest last and keeps at most 10", () => {
  expect(normalizeRecent(["a", "b", "a"])).toEqual(["b", "a"]);
  expect(normalizeRecent([])).toEqual([]);
  const many = Array.from({ length: 12 }, (_, i) => `loc-${i}`);
  const kept = normalizeRecent(many);
  expect(kept).toEqual(many.slice(-GUEST_RECENT_MAX));
  expect(GUEST_RECENT_MAX).toBe(10);
  expect(normalizeRecent([...kept, kept[0]!])).toEqual([...kept.slice(1), kept[0]!]);
});

test("recent storage reads/writes JSON and degrades safely when unavailable or corrupt", () => {
  const storage = memoryStorage();
  expect(readRecent(storage)).toEqual([]);
  writeRecent(["a", "b", "a"], storage);
  expect(storage.data[GUEST_RECENT_KEY]).toBe(JSON.stringify(["b", "a"]));
  expect(readRecent(storage)).toEqual(["b", "a"]);

  expect(readRecent(memoryStorage({ [GUEST_RECENT_KEY]: "{not json" }))).toBe(null);
  expect(readRecent(memoryStorage({ [GUEST_RECENT_KEY]: '{"ids":["a"]}' }))).toBe(null);
  expect(readRecent(memoryStorage({ [GUEST_RECENT_KEY]: '["a", 2]' }))).toBe(null);
  expect(readRecent(null)).toBe(null);

  const throwing: GuestRecentStorage = {
    getItem: () => {
      throw new Error("blocked");
    },
    setItem: () => {
      throw new Error("quota");
    },
  };
  expect(readRecent(throwing)).toBe(null);
  expect(() => writeRecent(["a"], throwing)).not.toThrow();
  // Missing global sessionStorage (headless/node) must not throw either.
  expect(() => readRecent()).not.toThrow();
  expect(() => writeRecent(["a"])).not.toThrow();
});

test("hotActivities sorts by going_count desc, starts_at asc, id asc and takes 3", () => {
  const unsorted = [
    activity("act-5", { going_count: 1, starts_at: "2026-12-20T01:00:00.000Z" }),
    activity("act-4", { going_count: 3, starts_at: "2026-12-26T10:00:00.000Z" }),
    activity("act-3", { going_count: 3, starts_at: "2026-12-26T10:00:00.000Z" }),
    activity("act-2", { going_count: 3, starts_at: "2026-12-26T09:00:00.000Z" }),
    activity("act-1", { going_count: 5, starts_at: "2026-12-26T08:00:00.000Z" }),
  ];
  const ids = hotActivities(unsorted).map((item) => item.id);
  expect(ids).toEqual(["act-1", "act-2", "act-3"]);
  // The API order is preserved for callers that expand to the full list.
  expect(unsorted.map((item) => item.id)).toEqual(["act-5", "act-4", "act-3", "act-2", "act-1"]);
  expect(hotActivities(unsorted, 5).map((item) => item.id)).toEqual([
    "act-1",
    "act-2",
    "act-3",
    "act-4",
    "act-5",
  ]);
  // Fewer than 3 activities are shown as they are.
  expect(hotActivities([activity("only")]).map((item) => item.id)).toEqual(["only"]);
});

test("hotPlaces ranks places with open activities and fills the remaining slots in API order", () => {
  const places = [
    place("p1", { open_activity_count: 0 }),
    place("p2", { open_activity_count: 2 }),
    place("p3", { open_activity_count: 1 }),
    place("p4", { open_activity_count: 0 }),
    place("p5", { open_activity_count: 3 }),
  ];
  // Open-activity places by count desc: p5, p2, p3. API order within ties.
  expect(hotPlaces(places).map((item) => item.id)).toEqual(["p5", "p2", "p3"]);
  expect(places.map((item) => item.id)).toEqual(["p1", "p2", "p3", "p4", "p5"]);

  const sparse = [
    place("p1", { open_activity_count: 0 }),
    place("p2", { open_activity_count: 2 }),
    place("p3", { open_activity_count: 0 }),
    place("p4", { open_activity_count: 1 }),
    place("p5", { open_activity_count: 0 }),
  ];
  // p2, p4 ranked, then p1 fills the third slot (remaining places in API order).
  expect(hotPlaces(sparse).map((item) => item.id)).toEqual(["p2", "p4", "p1"]);

  const none = [place("q1"), place("q2"), place("q3"), place("q4")];
  expect(hotPlaces(none).map((item) => item.id)).toEqual(["q1", "q2", "q3"]);
  expect(hotPlaces([place("r1"), place("r2")]).map((item) => item.id)).toEqual(["r1", "r2"]);
  expect(hotPlaces([])).toEqual([]);
});

test("fetchAllPages follows cursors, dedupes ids, stops on repeated cursors and caps pages", async () => {
  const cursors: (string | null)[] = [];
  const pages: Record<string, Paged<{ id: string }>> = {
    "": { items: [{ id: "a" }, { id: "b" }], next_cursor: "c1" },
    c1: { items: [{ id: "b" }, { id: "c" }], next_cursor: "c2" },
    c2: { items: [{ id: "d" }], next_cursor: null },
  };
  const items = await fetchAllPages(async (cursor) => {
    cursors.push(cursor);
    return pages[cursor ?? ""]!;
  });
  expect(items.map((item) => item.id)).toEqual(["a", "b", "c", "d"]);
  expect(cursors).toEqual([null, "c1", "c2"]);

  let calls = 0;
  const looped = await fetchAllPages(async () => {
    calls++;
    return { items: [{ id: `x${calls}` }], next_cursor: "same" };
  });
  // null -> "same" -> "same" (repeated cursor stops before fetching it again).
  expect(calls).toBe(2);
  expect(looped.map((item) => item.id)).toEqual(["x1", "x2"]);

  let cappedCalls = 0;
  const capped = await fetchAllPages(async () => {
    cappedCalls++;
    return { items: [{ id: `n${cappedCalls}` }], next_cursor: `next-${cappedCalls}` };
  }, 3);
  expect(cappedCalls).toBe(3);
  expect(capped.map((item) => item.id)).toEqual(["n1", "n2", "n3"]);
});

test("cover placeholders are deterministic by place id and use the first character", () => {
  expect(hashPlaceId("loc-1")).toBe(hashPlaceId("loc-1"));
  expect(hashPlaceId("loc-1")).not.toBe(hashPlaceId("loc-2"));
  expect(coverPalette("loc-1")).toBe(coverPalette("loc-1"));
  expect(GUEST_COVER_PALETTES).toContain(coverPalette("loc-1"));
  expect(coverInitial("南头古城")).toBe("南");
  expect(coverInitial("  大鹏所城")).toBe("大");
  expect(coverInitial("")).toBe("?");
  expect(coverInitial("  ")).toBe("?");
  expect(coverInitial("𠮷野家")).toBe("𠮷");
});

test("placeCoverSrc takes the first non-empty cover URL from a place's images", () => {
  expect(placeCoverSrc(["https://cos.gomate.live/a.jpg", "https://cos.gomate.live/b.jpg"])).toBe(
    "https://cos.gomate.live/a.jpg",
  );
  expect(placeCoverSrc(["  https://images.unsplash.com/photo-1?w=800&q=80  "])).toBe(
    "https://images.unsplash.com/photo-1?w=800&q=80",
  );
  expect(placeCoverSrc([])).toBe(null);
  expect(placeCoverSrc([""])).toBe(null);
  expect(placeCoverSrc(["   "])).toBe(null);
  expect(placeCoverSrc(null)).toBe(null);
  expect(placeCoverSrc(undefined)).toBe(null);
});

test("hostCredit falls back to 发起人 when the host has no nickname", () => {
  expect(hostCredit("阿晴")).toBe("阿晴发起");
  expect(hostCredit(null)).toBe("发起人");
  expect(hostCredit(undefined)).toBe("发起人");
  expect(hostCredit("   ")).toBe("发起人");
});
