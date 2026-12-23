/**
 * Discover list loader (D01/D01W).
 */

import type { ActivityListParams } from "../api";
import type { Route } from "../routes";
import type { ActivityPublic, City, Paged } from "../types";
import { createPagedListLoader } from "./paged-list";

export interface DiscoverCatalog {
  ensureCities(): Promise<City[]>;
  ensureTags(): Promise<void> | void;
}

export interface DiscoverLoaderDeps {
  route: () => Route;
  catalog: DiscoverCatalog;
  currentCityId: () => string | null;
  listActivities: (
    params: ActivityListParams,
    signal?: AbortSignal,
  ) => Promise<Paged<ActivityPublic>>;
  errorText: (error: unknown) => string;
  pageLimit: number;
}

export function createDiscoverLoader(deps: DiscoverLoaderDeps) {
  return createPagedListLoader<"discover", ActivityPublic>({
    route: deps.route,
    routeName: "discover",
    cityId: (cur) => cur.cityId,
    catalog: deps.catalog,
    currentCityId: deps.currentCityId,
    errorText: deps.errorText,
    onLoaded: () => void deps.catalog.ensureTags(),
    fetchPage: (cur, { cityId, cursor }, signal) =>
      deps.listActivities(
        {
          cityId,
          type: cur.type,
          tagIds: cur.tagIds,
          cursor,
          limit: deps.pageLimit,
        },
        signal,
      ),
  });
}
