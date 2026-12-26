import { signal } from "nsh";
import type { ActivityPublic, LocationPublic, Paged } from "../core/types";
import type { Route } from "../navigation/routes";
import {
  isPlaceFilterType,
  normalizePlaceSearchQuery,
  type PlaceFilterState,
} from "../places/place-filters";
import { toggleDiscoverTagId } from "../places/discover-filters";
import { createRequestSequence } from "./sequence";

export interface PlacesSearchOptions {
  readRoute: () => Route;
  navigate: (route: Route) => void;
  desktop: () => boolean;
}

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

export interface GuestLoadOptions {
  routeCity: () => string | null;
  citiesLoaded: () => boolean;
  ensureCities: () => Promise<{ id: string; name: string }[]>;
  resolveCityFromList: (cities: { id: string; name: string }[]) => string | null;
  fetchPlaces: (cityId: string) => Promise<LocationPublic[]>;
  fetchActivities: (cityId: string) => Promise<ActivityPublic[]>;
  errorText: (error: unknown) => string;
}

export interface PlacesStoreOptions {
  search: PlacesSearchOptions;
  pulseType?: () => void;
  resolveCity: () => Promise<string | null>;
  fetchPage: (input: {
    cityId: string;
    cursor: string | null;
    filters: PlaceFilterState;
  }) => Promise<Paged<LocationPublic>>;
  isCurrent: () => boolean;
  errorText: (error: unknown) => string;
  onCity: (cityId: string) => void;
  onComplete?: () => void;
  fetchPlace: (id: string) => Promise<LocationPublic>;
  placeIsCurrent: (id: string) => boolean;
  fetchActivitiesPage: (id: string, cursor: string | null) => Promise<Paged<ActivityPublic>>;
  isNotFound: (error: unknown) => boolean;
  guest: GuestLoadOptions;
}

export type PlacesStore = ReturnType<typeof createPlacesStore>;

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
  let searchTimer: ReturnType<typeof setTimeout> | null = null;
  let guestPlacesCityId: string | null = null;
  let guestActivitiesCityId: string | null = null;
  let configured: PlacesStoreOptions | null = null;

  function clearSearchTimer(): void {
    if (searchTimer !== null) {
      clearTimeout(searchTimer);
      searchTimer = null;
    }
  }

  function hasPendingSearch(): boolean {
    return searchTimer !== null;
  }

  function filterState(options: PlacesSearchOptions): PlaceFilterState {
    const current = options.readRoute();
    return current.name === "places"
      ? { q: current.q, type: current.type, tagIds: current.tagIds, hasOpen: current.hasOpen }
      : { q: "", type: null, tagIds: [], hasOpen: false };
  }

  function applyFilters(patch: Partial<PlaceFilterState>, options: PlacesSearchOptions): void {
    const base = options.readRoute();
    if (base.name !== "places") return;
    let q = base.q;
    if (patch.q === undefined && searchTimer !== null) {
      clearSearchTimer();
      q = normalizePlaceSearchQuery(searchInput());
    }
    options.navigate({
      name: "places",
      cityId: base.cityId,
      q: patch.q !== undefined ? patch.q : q,
      type: patch.type !== undefined ? patch.type : base.type,
      tagIds: patch.tagIds !== undefined ? patch.tagIds : base.tagIds,
      hasOpen: patch.hasOpen !== undefined ? patch.hasOpen : base.hasOpen,
      placeId: options.desktop() ? base.placeId : null,
    });
  }

  function commitSearch(raw: string, options: PlacesSearchOptions): void {
    clearSearchTimer();
    const q = normalizePlaceSearchQuery(raw);
    const base = options.readRoute();
    if (base.name !== "places") {
      searchInput.set(q);
      return;
    }
    if (base.q === q) {
      searchInput.set(q);
      return;
    }
    applyFilters({ q }, options);
  }

  function changeSearch(value: string, options: PlacesSearchOptions): void {
    searchInput.set(value);
    clearSearchTimer();
    searchTimer = setTimeout(() => {
      searchTimer = null;
      commitSearch(searchInput(), options);
    }, 300);
  }

  function clearSearch(options: PlacesSearchOptions): void {
    clearSearchTimer();
    searchInput.set("");
    const current = options.readRoute();
    if (current.name !== "places" || current.q === "") return;
    applyFilters({ q: "" }, options);
  }

  function clearFilters(options: PlacesSearchOptions): void {
    clearSearchTimer();
    searchInput.set("");
    applyFilters({ q: "", type: null, tagIds: [], hasOpen: false }, options);
  }

  function toggleTagDraft(id: string): void {
    tagSheetDraft.set(toggleDiscoverTagId(tagSheetDraft(), id));
  }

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

  async function loadGuestPlaces(options: GuestLoadOptions): Promise<void> {
    const seq = guestPlacesSequence.next();
    guestPlacesLoading.set(true);
    guestPlacesError.set(null);
    try {
      const routeCity = options.routeCity();
      let cityId: string;
      let loaded: LocationPublic[];
      if (routeCity !== null && !options.citiesLoaded()) {
        const citiesTask = options.ensureCities().catch(() => []);
        cityId = routeCity;
        loaded = await options.fetchPlaces(cityId);
        if (!guestPlacesSequence.isCurrent(seq)) return;
        const resolved = options.resolveCityFromList(await citiesTask);
        if (resolved !== null && resolved !== cityId) {
          cityId = resolved;
          loaded = await options.fetchPlaces(cityId);
        }
      } else {
        cityId = options.resolveCityFromList(await options.ensureCities()) ?? "";
        if (!cityId) {
          guestPlaces.set([]);
          guestPlacesError.set("暂无可浏览的城市");
          return;
        }
        loaded = await options.fetchPlaces(cityId);
      }
      if (!guestPlacesSequence.isCurrent(seq)) return;
      if (guestPlacesCityId !== cityId) {
        guestPlaces.set([]);
        guestPlacesCityId = cityId;
        guestDrawnId.set(null);
        guestDrawnK.set(0);
        guestDrawTick.set(0);
        guestExpandedPlaces.set(false);
        guestExpandedActivities.set(false);
      }
      guestPlaces.set(loaded);
      const drawnId = guestDrawnId();
      if (drawnId !== null && !loaded.some((place) => place.id === drawnId)) {
        guestDrawnId.set(null);
        guestDrawnK.set(0);
      }
    } catch (errorValue) {
      if (guestPlacesSequence.isCurrent(seq)) guestPlacesError.set(options.errorText(errorValue));
    } finally {
      if (guestPlacesSequence.isCurrent(seq)) guestPlacesLoading.set(false);
    }
  }

  async function loadGuestActivities(options: GuestLoadOptions): Promise<void> {
    const seq = guestActivitiesSequence.next();
    guestActivitiesLoading.set(true);
    guestActivitiesError.set(null);
    try {
      const routeCity = options.routeCity();
      let cityId: string;
      let loaded: ActivityPublic[];
      if (routeCity !== null && !options.citiesLoaded()) {
        const citiesTask = options.ensureCities().catch(() => []);
        cityId = routeCity;
        loaded = await options.fetchActivities(cityId);
        if (!guestActivitiesSequence.isCurrent(seq)) return;
        const resolved = options.resolveCityFromList(await citiesTask);
        if (resolved !== null && resolved !== cityId) {
          cityId = resolved;
          loaded = await options.fetchActivities(cityId);
        }
      } else {
        cityId = options.resolveCityFromList(await options.ensureCities()) ?? "";
        if (!cityId) {
          guestActivities.set([]);
          guestActivitiesError.set("暂无可浏览的城市");
          return;
        }
        loaded = await options.fetchActivities(cityId);
      }
      if (!guestActivitiesSequence.isCurrent(seq)) return;
      if (guestActivitiesCityId !== cityId) {
        guestActivities.set([]);
        guestActivitiesCityId = cityId;
        guestExpandedActivities.set(false);
      }
      guestActivities.set(loaded);
      if (loaded.length <= 3) guestExpandedActivities.set(false);
    } catch (errorValue) {
      if (guestActivitiesSequence.isCurrent(seq)) {
        guestActivitiesError.set(options.errorText(errorValue));
      }
    } finally {
      if (guestActivitiesSequence.isCurrent(seq)) guestActivitiesLoading.set(false);
    }
  }

  function resetGuestCity(cityId: string): void {
    guestPlacesSequence.next();
    guestActivitiesSequence.next();
    guestPlaces.set([]);
    guestPlacesLoading.set(true);
    guestPlacesError.set(null);
    guestActivities.set([]);
    guestActivitiesLoading.set(true);
    guestActivitiesError.set(null);
    guestPlacesCityId = cityId;
    guestActivitiesCityId = cityId;
    guestDrawnId.set(null);
    guestDrawnK.set(0);
    guestDrawTick.set(0);
    guestExpandedActivities.set(false);
    guestExpandedPlaces.set(false);
  }

  function configure(options: PlacesStoreOptions): void {
    configured = options;
  }

  async function reload(): Promise<void> {
    const options = configured;
    if (options === null) return;
    await load({
      reset: true,
      resolveCity: options.resolveCity,
      fetchPage: (cityId, cursor) =>
        options.fetchPage({
          cityId,
          cursor,
          filters:
            options.search.readRoute().name === "places"
              ? filterState(options.search)
              : { q: "", type: null, tagIds: [], hasOpen: false },
        }),
      isCurrent: options.isCurrent,
      errorText: options.errorText,
      onCity: options.onCity,
      onComplete: options.onComplete,
    });
  }

  async function loadMore(): Promise<void> {
    const options = configured;
    if (options === null) return;
    await load({
      reset: false,
      resolveCity: options.resolveCity,
      fetchPage: (cityId, cursor) =>
        options.fetchPage({ cityId, cursor, filters: filterState(options.search) }),
      isCurrent: options.isCurrent,
      errorText: options.errorText,
      onCity: options.onCity,
      onComplete: options.onComplete,
    });
  }

  function getFilterState(): PlaceFilterState {
    const options = configured;
    if (options === null) return { q: "", type: null, tagIds: [], hasOpen: false };
    return filterState(options.search);
  }

  function applyConfiguredFilters(patch: Partial<PlaceFilterState>): void {
    configured?.search && applyFilters(patch, configured.search);
  }

  function commitConfiguredSearch(raw: string): void {
    if (configured !== null) commitSearch(raw, configured.search);
  }

  function changeConfiguredSearch(value: string): void {
    if (configured !== null) changeSearch(value, configured.search);
  }

  function clearConfiguredSearch(): void {
    if (configured !== null) clearSearch(configured.search);
  }

  function clearConfiguredFilters(): void {
    if (configured !== null) clearFilters(configured.search);
  }

  function pressType(value: string | null): void {
    const current = getFilterState();
    const next = value === null ? null : isPlaceFilterType(value) ? value : null;
    if (next === current.type) return;
    if (next !== null) configured?.pulseType?.();
    applyConfiguredFilters({ type: next });
  }

  function toggleOpenOnly(): void {
    applyConfiguredFilters({ hasOpen: !getFilterState().hasOpen });
  }

  function addTag(id: string): void {
    const current = getFilterState();
    if (current.tagIds.includes(id)) return;
    applyConfiguredFilters({ tagIds: [...current.tagIds, id] });
  }

  function removeTag(id: string): void {
    const current = getFilterState();
    applyConfiguredFilters({ tagIds: current.tagIds.filter((value) => value !== id) });
  }

  function openTagSheetConfigured(): void {
    tagSheetDraft.set([...getFilterState().tagIds]);
    tagSheetOpen.set(true);
  }

  function closeTagSheetConfigured(): void {
    tagSheetOpen.set(false);
    tagSheetDraft.set([]);
  }

  function confirmTagSheetConfigured(): void {
    const draft = [...tagSheetDraft()];
    closeTagSheetConfigured();
    applyConfiguredFilters({ tagIds: draft });
  }

  async function loadPlace(id: string): Promise<void> {
    const options = configured;
    if (options === null) return;
    resetDetail();
    await loadDetail(id, {
      isCurrent: () => options.placeIsCurrent(id),
      fetchPlace: options.fetchPlace,
      loadActivities: (placeId) => {
        void loadPlaceActivities(placeId, true);
      },
      errorText: options.errorText,
      isNotFound: options.isNotFound,
    });
  }

  async function loadPlaceActivities(id: string, reset: boolean): Promise<void> {
    const options = configured;
    if (options === null) return;
    await loadActivities({
      id,
      reset,
      isCurrent: () => options.placeIsCurrent(id),
      fetchPage: options.fetchActivitiesPage,
      errorText: options.errorText,
    });
  }

  async function loadGuestPlacesConfigured(): Promise<void> {
    if (configured !== null) await loadGuestPlaces(configured.guest);
  }

  async function loadGuestActivitiesConfigured(): Promise<void> {
    if (configured !== null) await loadGuestActivities(configured.guest);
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
    clearSearchTimer,
    hasPendingSearch,
    filterState,
    applyFilters,
    commitSearch,
    changeSearch,
    clearSearch,
    clearFilters,
    toggleTagDraft,
    loadGuestPlaces,
    loadGuestActivities,
    resetGuestCity,
    configure,
    reload,
    loadMore,
    getFilterState,
    applyConfiguredFilters,
    commitConfiguredSearch,
    changeConfiguredSearch,
    clearConfiguredSearch,
    clearConfiguredFilters,
    pressType,
    toggleOpenOnly,
    addTag,
    removeTag,
    openTagSheetConfigured,
    closeTagSheetConfigured,
    confirmTagSheetConfigured,
    loadPlace,
    loadPlaceActivities,
    loadGuestPlacesConfigured,
    loadGuestActivitiesConfigured,
  };
}
