import { activityTypeLabel } from "../core/messages";
import type { Tag } from "../core/types";

/** Emoji shown on each discover activity-type chip; unknown types use a sparkle. */
export const DISCOVER_TYPE_EMOJI: Readonly<Record<string, string>> = {
  travel: "🧳",
  citywalk: "🚶",
  hiking: "🥾",
  food_and_drink: "🍜",
  other: "✨",
};

export function discoverTypeEmoji(value: string): string {
  return DISCOVER_TYPE_EMOJI[value] ?? "✨";
}

/** Tags shown inline on discover, in this order, when the API has them. */
export const DISCOVER_COMMON_TAG_NAMES: readonly string[] = [
  "周末",
  "咖啡",
  "看日落",
  "亲子",
  "城市漫游",
  "摄影",
  "自然",
  "山野",
];

export type DiscoverTagGroupId = "outdoor" | "city" | "social" | "more";

export interface DiscoverTagMeta {
  emoji: string;
  group: DiscoverTagGroupId;
}

export interface DiscoverTagGroupDef {
  id: DiscoverTagGroupId;
  title: string;
  emoji: string;
  names: readonly string[];
}

export const DISCOVER_TAG_GROUPS: readonly DiscoverTagGroupDef[] = [
  {
    id: "outdoor",
    title: "山野户外",
    emoji: "🌿",
    names: ["山野", "徒步", "海岸", "看日落", "自然", "挑战"],
  },
  {
    id: "city",
    title: "城市慢逛",
    emoji: "🏙",
    names: ["城市漫游", "老城漫步", "咖啡", "夜景", "摄影", "购物"],
  },
  {
    id: "social",
    title: "轻松相聚",
    emoji: "🎈",
    names: ["亲子", "休闲", "周末", "适合初次参加", "美食"],
  },
  { id: "more", title: "更多标签", emoji: "✨", names: [] },
];

const TAG_NAME_META: Readonly<Record<string, DiscoverTagMeta>> = {
  山野: { emoji: "⛰", group: "outdoor" },
  徒步: { emoji: "🥾", group: "outdoor" },
  海岸: { emoji: "🌊", group: "outdoor" },
  看日落: { emoji: "🌇", group: "outdoor" },
  自然: { emoji: "🌿", group: "outdoor" },
  挑战: { emoji: "🔥", group: "outdoor" },
  城市漫游: { emoji: "🚶", group: "city" },
  老城漫步: { emoji: "🏘", group: "city" },
  咖啡: { emoji: "☕", group: "city" },
  夜景: { emoji: "🌃", group: "city" },
  摄影: { emoji: "📷", group: "city" },
  购物: { emoji: "🛍", group: "city" },
  亲子: { emoji: "👨‍👩‍👧", group: "social" },
  休闲: { emoji: "🍃", group: "social" },
  周末: { emoji: "🎉", group: "social" },
  适合初次参加: { emoji: "👋", group: "social" },
  美食: { emoji: "🍜", group: "social" },
};

/** Known seeded ids mapped to their canonical tag name (ids win over names). */
const TAG_ID_CANONICAL_NAMES: Readonly<Record<string, string>> = {
  "tag-challenge": "挑战",
  "tag-city-walk": "城市漫游",
  "tag-coast": "海岸",
  "tag-coffee": "咖啡",
  "tag-family-friendly": "亲子",
  "tag-food": "美食",
  "tag-hiking": "徒步",
  "tag-leisure": "休闲",
  "tag-mountain": "山野",
  "tag-nature": "自然",
  "tag-night-view": "夜景",
  "tag-photography": "摄影",
  "tag-shopping": "购物",
  "tag-weekend": "周末",
  "c22e2fde-4165-4595-afaa-69839523a491": "看日落",
  "f9abf0d9-c3fd-478e-9599-a928ead57c86": "适合初次参加",
  "75a3cc5e-90c2-4660-b412-8776fe2fec63": "老城漫步",
};

export const UNKNOWN_TAG_META: DiscoverTagMeta = { emoji: "🏷", group: "more" };

export function discoverTagCanonicalName(tag: Pick<Tag, "id" | "name">): string {
  const byId = TAG_ID_CANONICAL_NAMES[tag.id];
  return byId ?? tag.name.trim();
}

export function discoverTagMeta(tag: Pick<Tag, "id" | "name">): DiscoverTagMeta {
  return TAG_NAME_META[discoverTagCanonicalName(tag)] ?? UNKNOWN_TAG_META;
}

export function discoverTagEmoji(tag: Pick<Tag, "id" | "name">): string {
  return discoverTagMeta(tag).emoji;
}

export function discoverTagGroupId(tag: Pick<Tag, "id" | "name">): DiscoverTagGroupId {
  return discoverTagMeta(tag).group;
}

export interface GroupedDiscoverTags extends DiscoverTagGroupDef {
  tags: Tag[];
}

/** Tags in the sheet, grouped in display order; empty groups are omitted. */
export function groupDiscoverTags(tags: readonly Tag[]): GroupedDiscoverTags[] {
  const buckets = new Map<DiscoverTagGroupId, Tag[]>();
  for (const group of DISCOVER_TAG_GROUPS) buckets.set(group.id, []);
  for (const tag of tags) buckets.get(discoverTagGroupId(tag))!.push(tag);
  return DISCOVER_TAG_GROUPS.map((group) => ({
    ...group,
    tags: buckets.get(group.id)!,
  })).filter((group) => group.tags.length > 0);
}

/** Inline common tags in configured order, omitting already-selected ids. */
export function commonDiscoverTags(tags: readonly Tag[], selectedIds: readonly string[]): Tag[] {
  const selected = new Set(selectedIds);
  const byName = new Map<string, Tag>();
  for (const tag of tags) {
    const name = discoverTagCanonicalName(tag);
    if (!byName.has(name)) byName.set(name, tag);
  }
  const result: Tag[] = [];
  for (const name of DISCOVER_COMMON_TAG_NAMES) {
    const tag = byName.get(name);
    if (tag !== undefined && !selected.has(tag.id)) result.push(tag);
  }
  return result;
}

/** Selected tags resolved from tag ids, keeping the selection order. */
export function selectedDiscoverTags(tags: readonly Tag[], tagIds: readonly string[]): Tag[] {
  const byId = new Map(tags.map((tag) => [tag.id, tag]));
  const result: Tag[] = [];
  for (const id of tagIds) {
    const tag = byId.get(id);
    if (tag !== undefined) result.push(tag);
  }
  return result;
}

export function toggleDiscoverTagId(tagIds: readonly string[], id: string): string[] {
  return tagIds.includes(id) ? tagIds.filter((value) => value !== id) : [...tagIds, id];
}

export function sameDiscoverTagIdSet(first: readonly string[], second: readonly string[]): boolean {
  if (first.length !== second.length) return false;
  const seen = new Set(first);
  for (const id of second) {
    if (!seen.has(id)) return false;
  }
  return true;
}

/** Compact current-filter line for the discover header; null when unfiltered. */
export function discoverActiveFilterLabel(
  type: string | null,
  tagIds: readonly string[],
  tags: readonly Tag[],
): string | null {
  const parts: string[] = [];
  if (type !== null && type.length > 0) parts.push(activityTypeLabel(type));
  if (tagIds.length > 0) {
    const selected = selectedDiscoverTags(tags, tagIds);
    if (selected.length > 0) parts.push(selected.map((tag) => tag.name).join("、"));
    else parts.push(`已选 ${tagIds.length} 个标签`);
  }
  return parts.length > 0 ? `筛选：${parts.join(" · ")}` : null;
}

/**
 * Sheet confirm button copy: an activity count is only shown when the draft
 * equals what is currently applied and the loaded count is positive.
 */
export function discoverTagSheetConfirmLabel(
  draft: readonly string[],
  applied: readonly string[],
  loadedCount: number,
): string {
  if (sameDiscoverTagIdSet(draft, applied) && loadedCount > 0) {
    return `看 ${loadedCount} 个活动`;
  }
  return "用这些标签看看";
}
