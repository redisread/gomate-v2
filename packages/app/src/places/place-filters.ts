import { activityTypeLabel, PLACE_COPY } from "../core/messages";
import type { Tag } from "../core/types";

export {
  commonDiscoverTags,
  discoverTagEmoji,
  groupDiscoverTags,
  selectedDiscoverTags,
  toggleDiscoverTagId,
} from "./discover-filters";

/** Activity types a place can be suitable for (the API's location enum). */
export const PLACE_FILTER_TYPES = ["travel", "citywalk", "hiking", "food_and_drink"] as const;
export type PlaceFilterType = (typeof PLACE_FILTER_TYPES)[number];

export const PLACE_SEARCH_MAX_LENGTH = 50;

export interface PlaceFilterState {
  q: string;
  type: PlaceFilterType | null;
  tagIds: string[];
  hasOpen: boolean;
}

export function isPlaceFilterType(value: string | null | undefined): value is PlaceFilterType {
  return (
    value !== null &&
    value !== undefined &&
    (PLACE_FILTER_TYPES as readonly string[]).includes(value)
  );
}

/** Search text as sent to the route and API: trimmed and capped at 50 characters. */
export function normalizePlaceSearchQuery(raw: string): string {
  return raw.trim().slice(0, PLACE_SEARCH_MAX_LENGTH);
}

/** Tag ids in selection order, trimming blanks and dropping duplicates. */
export function normalizePlaceTagIds(ids: readonly string[]): string[] {
  const unique: string[] = [];
  for (const raw of ids) {
    const id = raw.trim();
    if (id.length > 0 && !unique.includes(id)) unique.push(id);
  }
  return unique;
}

export function parsePlaceTagIds(raw: string | null): string[] {
  if (raw === null) return [];
  return normalizePlaceTagIds(raw.split(","));
}

export function normalizePlaceFilters(input: {
  q?: string;
  type?: string | null;
  tagIds?: readonly string[];
  hasOpen?: boolean;
}): PlaceFilterState {
  return {
    q: normalizePlaceSearchQuery(input.q ?? ""),
    type: isPlaceFilterType(input.type) ? input.type : null,
    tagIds: normalizePlaceTagIds(input.tagIds ?? []),
    hasOpen: input.hasOpen === true,
  };
}

export function parsePlaceFilters(raw: {
  q: string | null;
  type: string | null;
  tagIds: string | null;
  open: string | null;
}): PlaceFilterState {
  return normalizePlaceFilters({
    q: raw.q ?? "",
    type: raw.type,
    tagIds: parsePlaceTagIds(raw.tagIds),
    hasOpen: raw.open === "1",
  });
}

/** Whether any search or filter condition is active. */
export function hasPlaceFilters(state: PlaceFilterState): boolean {
  return state.q.length > 0 || state.type !== null || state.tagIds.length > 0 || state.hasOpen;
}

/** Unique activity-type labels for a place's suitable types, in API order. */
export function placeSuitableLabels(types: readonly string[] | undefined): string[] {
  const seen = new Set<string>();
  const labels: string[] = [];
  for (const type of types ?? []) {
    const label = activityTypeLabel(type);
    if (seen.has(label)) continue;
    seen.add(label);
    labels.push(label);
  }
  return labels;
}

/** "适合 城市漫步 · 美食" for a place, or null when it has no suitable types. */
export function placeSuitableText(types: readonly string[] | undefined): string | null {
  const labels = placeSuitableLabels(types);
  return labels.length > 0 ? `${PLACE_COPY.suitablePrefix}${labels.join(" · ")}` : null;
}

/** Tags shown on a place card: two on compact rows, three on full cards. */
export function placeCardTags(
  tags: readonly Tag[] | undefined,
  limit = 3,
): {
  visible: Tag[];
  extra: number;
} {
  const list = tags ?? [];
  return { visible: list.slice(0, limit), extra: Math.max(0, list.length - limit) };
}
