import { signal } from "nsh";
import type { ActivityPublic, LocationPublic, Paged } from "../types";
import { createRequestSequence } from "./sequence";

export interface PlacesLoadOptions {
  reset: boolean;
  resolveCity: () => Promise<string | null>;
  fetchPage: (cityId: string, cursor: string | null) => Promise<Paged<LocationPublic>>;
  isCurrent: () => boolean;
  errorText: (error: unknown) => string;
  onCity: (cityId: string) => void;
  onComplete?: () => void;
}

export interface PlaceDetailLoadOptions {
  isCurrent: () => boolean;
  fetchPlace: (id: string) => Promise<LocationPublic>;
  loadActivities: (id: string) => void;
  errorText: (error: unknown) => string;
  isNotFound: (error: unknown) => boolean;
}

export interface PlaceActivitiesLoadOptions {
  id: string;
  reset: boolean;
  isCurrent: () => boolean;
  fetchPage: (id: string, cursor: string | null) => Promise<Paged<ActivityPublic>>;
  errorText: (error: unknown) => string;
}

export function createPlacesStore(initialSearch = "") {
  const items = signal<LocationPublic[]>([]);
  const cursor = signal<string | null>(null);
  const loading = signal(false);
  const loadingMore = signal(false);
  const error = signal<string | null>(null);
  const searchInput = signal(initialSearch);
  const searchFocused = signal(false);
  const tagSheetOpen = signal(false);
  const tagSheetDraft = signal<string[]>([]);
  const selectedPlaceId = signal<string | null>(null);
  const detail = signal<LocationPublic | null>(null);
  const detailLoading = signal(false);
  const detailError = signal<string | null>(null);
  const activities = signal<ActivityPublic[]>([]);
  const activitiesCursor = signal<string | null>(null);
  const activitiesLoading = signal(false);
  const activitiesError = signal<string | null>(null);

  const guestPlaces = signal<LocationPublic[]>([]);
  const guestPlacesLoading = signal(true);
  const guestPlacesError = signal<string | null>(null);
  const guestActivities = signal<ActivityPublic[]>([]);
  const guestActivitiesLoading = signal(true);
  const guestActivitiesError = signal<string | null>(null);
  const guestDrawnId = signal<string | null>(null);
  const guestDrawnK = signal(0);
  const guestDrawTick = signal(0);
  const guestExpandedActivities = signal(false);
  const guestExpandedPlaces = signal(false);

  const placesSequence = createRequestSequence();
  const detailSequence = createRequestSequence();
  const activitiesSequence = createRequestSequence();
  const guestPlacesSequence = createRequestSequence();
  const guestActivitiesSequence = createRequestSequence();

  async function load(options: PlacesLoadOptions): Promise<void> {
    const seq = placesSequence.next();
    if (options.reset) {
      loading.set(true);
      loadingMore.set(false);
      error.set(null);
      items.set([]);
      cursor.set(null);
    } else {
      loadingMore.set(true);
      error.set(null);
    }
    try {
      const cityId = await options.resolveCity();
      if (!placesSequence.isCurrent(seq) || !options.isCurrent()) return;
      if (cityId === null) {
        error.set("暂无可浏览的城市");
        return;
      }
      const nextCursor = options.reset ? null : cursor();
      const page = await options.fetchPage(cityId, nextCursor);
      if (!placesSequence.isCurrent(seq) || !options.isCurrent()) return;
      options.onCity(cityId);
      if (options.reset) {
        items.set(page.items);
      } else {
        const seen = new Set(items().map((item) => item.id));
        items.set([...items(), ...page.items.filter((item) => !seen.has(item.id))]);
      }
      cursor.set(page.next_cursor === nextCursor ? null : page.next_cursor);
    } catch (errorValue) {
      if (placesSequence.isCurrent(seq)) error.set(options.errorText(errorValue));
    } finally {
      if (placesSequence.isCurrent(seq)) {
        loading.set(false);
        loadingMore.set(false);
        if (error() === null) options.onComplete?.();
      }
    }
  }

  function resetDetail(): void {
    detailSequence.reset();
    activitiesSequence.reset();
    selectedPlaceId.set(null);
    detailLoading.set(false);
    detailError.set(null);
    detail.set(null);
    activities.set([]);
    activitiesCursor.set(null);
    activitiesError.set(null);
    activitiesLoading.set(false);
  }

  async function loadDetail(id: string, options: PlaceDetailLoadOptions): Promise<void> {
    const seq = detailSequence.next();
    detailLoading.set(true);
    try {
      const place = await options.fetchPlace(id);
      if (!detailSequence.isCurrent(seq) || !options.isCurrent()) return;
      detail.set(place);
      options.loadActivities(id);
    } catch (errorValue) {
      if (!detailSequence.isCurrent(seq) || !options.isCurrent()) return;
      detailError.set(
        options.isNotFound(errorValue) ? "地点不存在或已不可见" : options.errorText(errorValue),
      );
    } finally {
      if (detailSequence.isCurrent(seq) && options.isCurrent()) detailLoading.set(false);
    }
  }

  async function loadActivities(options: PlaceActivitiesLoadOptions): Promise<void> {
    const seq = activitiesSequence.next();
    activitiesLoading.set(true);
    if (options.reset) {
      activitiesError.set(null);
      activities.set([]);
      activitiesCursor.set(null);
    } else {
      activitiesError.set(null);
    }
    try {
      const page = await options.fetchPage(options.id, options.reset ? null : activitiesCursor());
      if (!activitiesSequence.isCurrent(seq) || !options.isCurrent()) return;
      if (options.reset) {
        activities.set(page.items);
      } else {
        const seen = new Set(activities().map((item) => item.id));
        activities.set([...activities(), ...page.items.filter((item) => !seen.has(item.id))]);
      }
      activitiesCursor.set(page.next_cursor);
    } catch (errorValue) {
      if (activitiesSequence.isCurrent(seq) && options.isCurrent()) {
        activitiesError.set(options.errorText(errorValue));
      }
    } finally {
      if (activitiesSequence.isCurrent(seq)) activitiesLoading.set(false);
    }
  }

  return {
    items,
    cursor,
    loading,
    loadingMore,
    error,
    searchInput,
    searchFocused,
    tagSheetOpen,
    tagSheetDraft,
    selectedPlaceId,
    detail,
    detailLoading,
    detailError,
    activities,
    activitiesCursor,
    activitiesLoading,
    activitiesError,
    guestPlaces,
    guestPlacesLoading,
    guestPlacesError,
    guestActivities,
    guestActivitiesLoading,
    guestActivitiesError,
    guestDrawnId,
    guestDrawnK,
    guestDrawTick,
    guestExpandedActivities,
    guestExpandedPlaces,
    placesSequence,
    detailSequence,
    activitiesSequence,
    guestPlacesSequence,
    guestActivitiesSequence,
    load,
    resetDetail,
    loadDetail,
    loadActivities,
  };
}
