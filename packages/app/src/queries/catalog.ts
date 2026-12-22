import { infiniteQueryOptions, queryOptions } from "tanstack-query-nsh";
import { getLocation, listActivities } from "../api";
import type { ActivityPublic, LocationPublic, Paged } from "../types";

const CATALOG_PAGE_LIMIT = 20;
const PLACE_STALE_TIME_MS = 30_000;

export function discoverQueryKey(
  cityId: string | null,
  filters: { type: string | null; tagIds: string[] },
) {
  return ["discover", cityId, filters.type, [...filters.tagIds]] as const;
}

export function placeQueryKey(id: string | null) {
  return ["place", id] as const;
}

export function placeActivitiesQueryKey(id: string | null) {
  return ["place", id, "activities"] as const;
}

/** Pages flattened in order, dropping duplicate ids from later pages. */
export function uniquePageItems<T extends { id: string }>(
  pages: readonly { items: T[] }[] | undefined,
): T[] {
  if (pages === undefined) return [];
  const seen = new Set<string>();
  const items: T[] = [];
  for (const page of pages) {
    for (const item of page.items) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      items.push(item);
    }
  }
  return items;
}

export function discoverQueryOptions(params: {
  cityId: string | null;
  type: string | null;
  tagIds: string[];
  enabled: boolean;
}) {
  return infiniteQueryOptions({
    queryKey: discoverQueryKey(params.cityId, { type: params.type, tagIds: params.tagIds }),
    queryFn: async ({ pageParam, signal }): Promise<Paged<ActivityPublic>> => {
      if (params.cityId === null) throw new Error("discover query requires a city");
      return listActivities({
        cityId: params.cityId,
        type: params.type,
        tagIds: params.tagIds,
        cursor: pageParam,
        limit: CATALOG_PAGE_LIMIT,
        signal,
      });
    },
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.next_cursor,
    enabled: params.enabled && params.cityId !== null,
    // Route, city and filter changes are explicit refresh triggers: keep the
    // existing one fresh first-page read per switch instead of serving stale
    // data or refetching every cached cursor page on return.
    staleTime: 0,
    gcTime: 0,
  });
}

export function placeQueryOptions(params: { id: string | null }) {
  return queryOptions({
    queryKey: placeQueryKey(params.id),
    queryFn: async ({ signal }): Promise<LocationPublic> => {
      if (params.id === null) throw new Error("place query requires an id");
      return getLocation(params.id, { signal });
    },
    enabled: params.id !== null,
    staleTime: PLACE_STALE_TIME_MS,
  });
}

export function placeActivitiesQueryOptions(params: { placeId: string | null; enabled: boolean }) {
  return infiniteQueryOptions({
    queryKey: placeActivitiesQueryKey(params.placeId),
    queryFn: async ({ pageParam, signal }): Promise<Paged<ActivityPublic>> => {
      if (params.placeId === null) throw new Error("place activities query requires a place");
      return listActivities({
        locationId: params.placeId,
        cursor: pageParam,
        limit: CATALOG_PAGE_LIMIT,
        signal,
      });
    },
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.next_cursor,
    enabled: params.enabled && params.placeId !== null,
    staleTime: PLACE_STALE_TIME_MS,
  });
}
