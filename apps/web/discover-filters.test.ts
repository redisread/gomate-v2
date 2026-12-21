import { expect, test } from "nsh/test";
import {
  commonDiscoverTags,
  DISCOVER_COMMON_TAG_NAMES,
  DISCOVER_TAG_GROUPS,
  discoverActiveFilterLabel,
  discoverTagCanonicalName,
  discoverTagEmoji,
  discoverTagGroupId,
  discoverTagMeta,
  discoverTagSheetConfirmLabel,
  discoverTypeEmoji,
  groupDiscoverTags,
  sameDiscoverTagIdSet,
  selectedDiscoverTags,
  toggleDiscoverTagId,
} from "@gomate/app/discover-filters";

const TAGS = [
  { id: "tag-challenge", name: "挑战" },
  { id: "tag-city-walk", name: "城市漫游" },
  { id: "tag-coast", name: "海岸" },
  { id: "tag-coffee", name: "咖啡" },
  { id: "tag-family-friendly", name: "亲子" },
  { id: "tag-food", name: "美食" },
  { id: "tag-hiking", name: "徒步" },
  { id: "tag-leisure", name: "休闲" },
  { id: "tag-mountain", name: "山野" },
  { id: "tag-nature", name: "自然" },
  { id: "tag-night-view", name: "夜景" },
  { id: "tag-photography", name: "摄影" },
  { id: "tag-shopping", name: "购物" },
  { id: "tag-weekend", name: "周末" },
  { id: "c22e2fde-4165-4595-afaa-69839523a491", name: "看日落" },
  { id: "f9abf0d9-c3fd-478e-9599-a928ead57c86", name: "适合初次参加" },
  { id: "75a3cc5e-90c2-4660-b412-8776fe2fec63", name: "老城漫步" },
];

test("discover activity types have the configured emoji and a sparkle fallback", () => {
  expect(discoverTypeEmoji("travel")).toBe("🧳");
  expect(discoverTypeEmoji("citywalk")).toBe("🚶");
  expect(discoverTypeEmoji("hiking")).toBe("🥾");
  expect(discoverTypeEmoji("food_and_drink")).toBe("🍜");
  expect(discoverTypeEmoji("other")).toBe("✨");
  expect(discoverTypeEmoji("unexpected")).toBe("✨");
});

test("known tag ids and names resolve to their group and emoji; unknown falls to 更多标签", () => {
  expect(discoverTagMeta({ id: "tag-photography", name: "任何名字" })).toEqual({
    emoji: "📷",
    group: "city",
  });
  expect(discoverTagMeta({ id: "tag-1", name: "摄影" })).toEqual({ emoji: "📷", group: "city" });
  expect(discoverTagMeta({ id: "c22e2fde-4165-4595-afaa-69839523a491", name: "旧名" })).toEqual({
    emoji: "🌇",
    group: "outdoor",
  });
  expect(discoverTagMeta({ id: "tag-1", name: "古建" })).toEqual({ emoji: "🏷", group: "more" });
  expect(discoverTagEmoji({ id: "tag-unknown", name: "古建" })).toBe("🏷");
  expect(discoverTagGroupId({ id: "tag-unknown", name: "古建" })).toBe("more");
  expect(discoverTagCanonicalName({ id: "tag-family-friendly", name: "亲子" })).toBe("亲子");
  expect(discoverTagCanonicalName({ id: "tag-unknown", name: " 古建 " })).toBe("古建");
});

test("all seeded tags land in the configured groups and unknown tags land in 更多标签", () => {
  const groups = groupDiscoverTags([
    ...TAGS,
    { id: "tag-unknown", name: "古建" },
    { id: "tag-unknown-2", name: "夜跑" },
  ]);
  expect(groups.map((group) => group.id)).toEqual(["outdoor", "city", "social", "more"]);
  expect(groups.map((group) => group.title)).toEqual([
    "山野户外",
    "城市慢逛",
    "轻松相聚",
    "更多标签",
  ]);
  expect(groups[0]!.tags.map((tag) => tag.name)).toEqual([
    "挑战",
    "海岸",
    "徒步",
    "山野",
    "自然",
    "看日落",
  ]);
  expect(groups[1]!.tags.map((tag) => tag.name)).toEqual([
    "城市漫游",
    "咖啡",
    "夜景",
    "摄影",
    "购物",
    "老城漫步",
  ]);
  expect(groups[2]!.tags.map((tag) => tag.name)).toEqual([
    "亲子",
    "美食",
    "休闲",
    "周末",
    "适合初次参加",
  ]);
  expect(groups[3]!.tags.map((tag) => tag.name)).toEqual(["古建", "夜跑"]);
  // Empty groups are omitted from the sheet.
  expect(groupDiscoverTags([{ id: "tag-1", name: "古建" }]).map((group) => group.id)).toEqual([
    "more",
  ]);
});

test("common tags follow configuration order, intersect tags(), and hide selected ones", () => {
  expect(DISCOVER_COMMON_TAG_NAMES).toEqual([
    "周末",
    "咖啡",
    "看日落",
    "亲子",
    "城市漫游",
    "摄影",
    "自然",
    "山野",
  ]);
  const common = commonDiscoverTags(TAGS, ["tag-weekend", "tag-photography"]);
  expect(common.map((tag) => tag.name)).toEqual([
    "咖啡",
    "看日落",
    "亲子",
    "城市漫游",
    "自然",
    "山野",
  ]);
  // Only tags the API has are shown.
  expect(commonDiscoverTags([{ id: "tag-2", name: "摄影" }], []).map((tag) => tag.name)).toEqual([
    "摄影",
  ]);
  expect(
    commonDiscoverTags(
      TAGS,
      TAGS.map((tag) => tag.id),
    ),
  ).toEqual([]);
});

test("selected tags keep selection order and ignore ids not returned by the API", () => {
  const selected = selectedDiscoverTags(TAGS, ["tag-photography", "missing", "tag-coffee"]);
  expect(selected.map((tag) => tag.name)).toEqual(["摄影", "咖啡"]);
  expect(selectedDiscoverTags(TAGS, [])).toEqual([]);
});

test("toggling a tag id adds and removes without mutating the input", () => {
  const original = ["a"];
  expect(toggleDiscoverTagId(original, "b")).toEqual(["a", "b"]);
  expect(toggleDiscoverTagId(original, "a")).toEqual([]);
  expect(original).toEqual(["a"]);
});

test("tag id sets compare without order dependence", () => {
  expect(sameDiscoverTagIdSet(["a", "b"], ["b", "a"])).toBe(true);
  expect(sameDiscoverTagIdSet(["a", "b"], ["a"])).toBe(false);
  expect(sameDiscoverTagIdSet(["a", "b"], ["a", "c"])).toBe(false);
  expect(sameDiscoverTagIdSet([], [])).toBe(true);
});

test("active filter label joins type and selected tag names compactly", () => {
  expect(discoverActiveFilterLabel(null, [], TAGS)).toBeNull();
  expect(discoverActiveFilterLabel("travel", [], TAGS)).toBe("筛选：旅行");
  expect(discoverActiveFilterLabel("travel", ["tag-family-friendly"], TAGS)).toBe(
    "筛选：旅行 · 亲子",
  );
  expect(discoverActiveFilterLabel(null, ["tag-family-friendly", "tag-photography"], TAGS)).toBe(
    "筛选：亲子、摄影",
  );
  expect(discoverActiveFilterLabel(null, ["missing-a", "missing-b"], TAGS)).toBe(
    "筛选：已选 2 个标签",
  );
});

test("sheet confirm shows the loaded count only while the draft matches and the count is positive", () => {
  expect(discoverTagSheetConfirmLabel(["a", "b"], ["b", "a"], 3)).toBe("看 3 个活动");
  expect(discoverTagSheetConfirmLabel(["a"], ["a", "b"], 3)).toBe("用这些标签看看");
  expect(discoverTagSheetConfirmLabel(["a", "b"], ["a"], 3)).toBe("用这些标签看看");
  expect(discoverTagSheetConfirmLabel([], [], 0)).toBe("用这些标签看看");
  expect(discoverTagSheetConfirmLabel(["a"], ["a"], 0)).toBe("用这些标签看看");
});

test("configured groups cover every known tag name exactly once", () => {
  const groupedNames = DISCOVER_TAG_GROUPS.flatMap((group) => group.names);
  expect(groupedNames.length).toBe(17);
  expect(new Set(groupedNames).size).toBe(17);
  for (const tag of TAGS) {
    expect(groupedNames).toContain(discoverTagCanonicalName(tag));
  }
});
