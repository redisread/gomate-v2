import { expect, test } from "nsh/test";
import * as discoverFilters from "@gomate/app/discover-filters";
import {
  commonDiscoverTags,
  discoverTagEmoji,
  groupDiscoverTags,
  hasPlaceFilters,
  isPlaceFilterType,
  normalizePlaceFilters,
  normalizePlaceSearchQuery,
  normalizePlaceTagIds,
  parsePlaceFilters,
  parsePlaceTagIds,
  placeCardTags,
  placeSuitableLabels,
  placeSuitableText,
  selectedDiscoverTags,
  toggleDiscoverTagId,
} from "@gomate/app/place-filters";
import type { Tag } from "@gomate/app/types";

const TAGS: Tag[] = [
  { id: "tag-weekend", name: "周末" },
  { id: "tag-coffee", name: "咖啡" },
  { id: "tag-photo", name: "摄影" },
  { id: "tag-1", name: "古建" },
];

test("place-filters reuses the discover tag helpers instead of copying them", () => {
  expect(groupDiscoverTags).toBe(discoverFilters.groupDiscoverTags);
  expect(commonDiscoverTags).toBe(discoverFilters.commonDiscoverTags);
  expect(selectedDiscoverTags).toBe(discoverFilters.selectedDiscoverTags);
  expect(toggleDiscoverTagId).toBe(discoverFilters.toggleDiscoverTagId);
  expect(discoverTagEmoji).toBe(discoverFilters.discoverTagEmoji);
});

test("search text is trimmed and capped at 50 characters", () => {
  expect(normalizePlaceSearchQuery("  南头 古城  ")).toBe("南头 古城");
  expect(normalizePlaceSearchQuery("   ")).toBe("");
  expect(normalizePlaceSearchQuery("字".repeat(55))).toBe("字".repeat(50));
});

test("tag ids are trimmed, deduped and keep selection order", () => {
  expect(normalizePlaceTagIds([" b ", "a", "b", "", "  ", "c"])).toEqual(["b", "a", "c"]);
  expect(parsePlaceTagIds(" t1, ,t1,t2 ,")).toEqual(["t1", "t2"]);
  expect(parsePlaceTagIds(null)).toEqual([]);
});

test("filter normalization accepts only the four place activity types and open=1", () => {
  expect(
    normalizePlaceFilters({
      q: "  南头  ",
      type: "citywalk",
      tagIds: ["t2", "t1", "t2"],
      hasOpen: true,
    }),
  ).toEqual({ q: "南头", type: "citywalk", tagIds: ["t2", "t1"], hasOpen: true });
  for (const type of ["other", "unknown", "", null, undefined]) {
    expect(normalizePlaceFilters({ type }).type).toBe(null);
  }
  for (const type of ["travel", "citywalk", "hiking", "food_and_drink"]) {
    expect(isPlaceFilterType(type)).toBe(true);
    expect(normalizePlaceFilters({ type }).type).toBe(type);
  }
  expect(isPlaceFilterType("other")).toBe(false);
  expect(parsePlaceFilters({ q: null, type: "hiking", tagIds: "a,b", open: "1" })).toEqual({
    q: "",
    type: "hiking",
    tagIds: ["a", "b"],
    hasOpen: true,
  });
  expect(parsePlaceFilters({ q: null, type: "other", tagIds: null, open: "true" })).toEqual({
    q: "",
    type: null,
    tagIds: [],
    hasOpen: false,
  });
});

test("hasPlaceFilters is true for any search or filter condition", () => {
  const empty = { q: "", type: null, tagIds: [], hasOpen: false };
  expect(hasPlaceFilters(empty)).toBe(false);
  expect(hasPlaceFilters({ ...empty, q: "南头" })).toBe(true);
  expect(hasPlaceFilters({ ...empty, type: "hiking" })).toBe(true);
  expect(hasPlaceFilters({ ...empty, tagIds: ["tag-weekend"] })).toBe(true);
  expect(hasPlaceFilters({ ...empty, hasOpen: true })).toBe(true);
});

test("suitable types render in API order without duplicates; empty hides the line", () => {
  expect(placeSuitableLabels(["citywalk", "hiking", "citywalk"])).toEqual(["城市漫步", "徒步"]);
  expect(placeSuitableText(["citywalk", "food_and_drink"])).toBe("适合 城市漫步 · 美食");
  expect(placeSuitableText([])).toBe(null);
  expect(placeSuitableText(undefined)).toBe(null);
});

test("cards show at most three tags plus the overflow count", () => {
  expect(placeCardTags(undefined)).toEqual({ visible: [], extra: 0 });
  expect(placeCardTags([])).toEqual({ visible: [], extra: 0 });
  expect(placeCardTags(TAGS.slice(0, 3))).toEqual({ visible: TAGS.slice(0, 3), extra: 0 });
  const many = placeCardTags(TAGS);
  expect(many.visible.map((tag) => tag.id)).toEqual(["tag-weekend", "tag-coffee", "tag-photo"]);
  expect(many.extra).toBe(1);
});
