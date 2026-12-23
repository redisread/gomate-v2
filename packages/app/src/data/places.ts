/**
 * Places loaders (P01/P02): list with filters/pagination, place detail, and
 * the activity list shown on a place.
 */

import { signal } from "nsh";
import { ApiError } from "@gomate/api-client";
import type { ActivityListParams, LocationListParams } from "../api";
import type { Route } from "../routes";
import type { ActivityPublic, City, LocationPublic, Paged } from "../types";
import { createLatest } from "./latest";
import { createPagedListLoader } from "./paged-list";

export interface PlacesLoaderDeps {
  route: () => Route;
  catalog: { ensureCities(): Promise<City[]> };
  currentCityId: () => string | null;
  listLocations: (
    params: LocationListParams,
    signal?: AbortSignal,
  ) => Promise<Paged<LocationPublic>>;
  errorText: (error: unknown) => string;
  pageLimit: number;
}

export function createPlacesLoader(deps: PlacesLoaderDeps) {
  return createPagedListLoader<"places", LocationPublic>({
    route: deps.route,
    routeName: "places",
    cityId: (cur) => cur.cityId,
    catalog: deps.catalog,
    currentCityId: deps.currentCityId,
    errorText: deps.errorText,
    fetchPage: (cur, { cityId, cursor }, signal) =>
      deps.listLocations(
        {
          cityId,
          q: cur.q,
          type: cur.type,
          tagIds: cur.tagIds,
          hasOpen: cur.hasOpen,
          cursor,
          limit: deps.pageLimit,
        },
        signal,
      ),
  });
}

export interface PlaceDetailDeps {
  listActivities: (
    params: ActivityListParams,
    signal?: AbortSignal,
  ) => Promise<Paged<ActivityPublic>>;
  getLocation: (id: string, signal?: AbortSignal) => Promise<LocationPublic>;
  placeShown: (id: string) => boolean;
  errorText: (error: unknown) => string;
  pageLimit: number;
}

export function createPlaceLoader(deps: PlaceDetailDeps) {
  const detail = signal<LocationPublic | null>(null);
  const loading = signal(false);
  const error = signal<string | null>(null);
  const activities = signal<ActivityPublic[]>([]);
  const activitiesCursor = signal<string | null>(null);
  const activitiesLoading = signal(false);
  const activitiesError = signal<string | null>(null);
  const latestPlace = createLatest();
  const latestActivities = createLatest();

  async function loadPlaceActivities(id: string, reset: boolean): Promise<void> {
    activitiesLoading.set(true);
    if (reset) {
      activitiesError.set(null);
      activities.set([]);
      activitiesCursor.set(null);
    } else {
      activitiesError.set(null);
    }
    const result = await latestActivities.run(async (runSignal) => {
      return await deps.listActivities(
        {
          locationId: id,
          cursor: reset ? null : activitiesCursor(),
          limit: deps.pageLimit,
        },
        runSignal,
      );
    });
    if (result.status === "superseded") return;
    if (result.status === "error") {
      if (deps.placeShown(id)) activitiesError.set(deps.errorText(result.error));
    } else if (deps.placeShown(id)) {
      const page = result.value;
      if (reset) {
        activities.set(page.items);
      } else {
        const seen = new Set(activities().map((item) => item.id));
        activities.set([...activities(), ...page.items.filter((item) => !seen.has(item.id))]);
      }
      activitiesCursor.set(page.next_cursor);
    }
    activitiesLoading.set(false);
  }

  async function loadPlace(id: string): Promise<void> {
    loading.set(true);
    error.set(null);
    detail.set(null);
    activities.set([]);
    activitiesCursor.set(null);
    activitiesError.set(null);
    activitiesLoading.set(false);
    const result = await latestPlace.run(
      async (runSignal) => await deps.getLocation(id, runSignal),
    );
    if (result.status === "superseded") return;
    if (!deps.placeShown(id)) return;
    if (result.status === "error") {
      error.set(
        result.error instanceof ApiError && result.error.code === "not_found"
          ? "地点不存在或已不可见"
          : deps.errorText(result.error),
      );
    } else {
      detail.set(result.value);
      void loadPlaceActivities(id, true);
    }
    loading.set(false);
  }

  return {
    detail,
    loading,
    error,
    activities,
    activitiesCursor,
    activitiesLoading,
    activitiesError,
    loadPlace,
    loadPlaceActivities,
  };
}
