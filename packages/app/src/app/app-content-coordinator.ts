import { signal } from "nsh";
import { ApiError } from "@gomate/api-client";
import {
  getActivity,
  getActivityMembers,
  getLocation,
  joinActivity,
  leaveActivity,
  listActivities,
  listLocations,
  removeActivityMember,
  confirmActivity,
  cancelActivity,
} from "./api";
import { cityDisplayName } from "../core/format";
import {
  GUEST_PAGE_LIMIT,
  drawPlace,
  fetchAllPages,
  readRecent,
  writeRecent,
} from "../guest-home/guest-home";
import type { PreferenceStorage } from "../core/preferences";
import { routeToPath, type Route, type RouteInput } from "../navigation/routes";
import type { ActivityDetail, City, LocationPublic } from "../core/types";
import type { Accessor, SignalBox } from "../screens/access";
import { loadActivityWithLocal } from "../local/local-lifecycle";
import type { CatalogStore } from "../stores/catalog";
import type { ConfirmStore } from "../stores/confirm";
import type { DiscoverStore } from "../stores/discover";
import type { MessagingStore } from "../stores/messaging";
import type { PlacesStore } from "../stores/places";

const REFRESH_ACTION_CODES = new Set([
  "plan_changed",
  "activity_full",
  "recruitment_closed",
  "activity_started",
  "activity_cancelled",
  "activity_terminal",
  "activity_locked",
  "member_not_active",
  "activity_not_leaveable",
  "removed_cannot_rejoin",
  "not_found",
  "stale_membership",
]);

export interface AppContentCoordinatorOptions {
  route: SignalBox<Route>;
  sessionReady: Accessor<boolean>;
  narrow: Accessor<boolean>;
  isGuestHome: Accessor<boolean>;
  publicPathForLogin: () => string;
  currentCityId: () => string | null;
  cities: Accessor<City[]>;
  citiesLoaded: Accessor<boolean>;
  preferredCityId: SignalBox<string | null>;
  catalog: CatalogStore["cache"];
  discover: DiscoverStore;
  places: PlacesStore;
  messaging: MessagingStore;
  confirm: ConfirmStore;
  navigation: {
    selectedActivityId: Accessor<string | null>;
    selectedPlaceId: SignalBox<string | null>;
    shareOpen: SignalBox<boolean>;
    shareError: SignalBox<string | null>;
    placeShareOpen: SignalBox<boolean>;
    placeShareError: SignalBox<string | null>;
  };
  activityCache: Record<string, ActivityDetail>;
  memberTipId: SignalBox<string | null>;
  detailNotice: SignalBox<string | null>;
  actionError: SignalBox<string | null>;
  desktopPlaces: Accessor<boolean>;
  pulseType: () => void;
  navigate: (input: RouteInput) => void;
  writeAddress: (path: string, history: "push" | "replace") => void;
  errorText: (error: unknown) => string;
  isUnauthenticated: (error: unknown) => boolean;
  storage: PreferenceStorage | null | undefined;
  sessionStorage: PreferenceStorage | null | undefined;
  writeCityPreference: (cityId: string) => void;
  closePoster: () => void;
}

export function createAppContentCoordinator(options: AppContentCoordinatorOptions) {
  const {
    route,
    sessionReady,
    isGuestHome,
    publicPathForLogin,
    currentCityId,
    cities,
    citiesLoaded,
    preferredCityId,
    catalog,
    discover,
    places,
    messaging,
    confirm,
    navigation,
    activityCache,
    memberTipId,
    detailNotice,
    actionError,
    desktopPlaces,
    pulseType,
    navigate,
    writeAddress,
    errorText,
    storage,
    sessionStorage,
    writeCityPreference,
    closePoster,
  } = options;

  let placesCity: string | null = null;
  let guestRecentMemory: string[] = [];
  const cityDialogOpen = signal(false);
  const cityDraft = signal<string | null>(null);

  function guestRouteCity(): string | null {
    const cur = route();
    return cur.name === "discover" ? cur.cityId : null;
  }
  function guestCityFromRoute(): string | null {
    const cur = route();
    const list = cities();
    const routeCity = cur.name === "discover" ? cur.cityId : null;
    if (routeCity !== null && list.some((city) => city.id === routeCity)) return routeCity;
    if (list.length > 0) return list[0]?.id ?? null;
    return routeCity;
  }
  function guestCityForList(list: City[]): string | null {
    const routeCity = guestRouteCity();
    if (routeCity !== null && list.some((city) => city.id === routeCity)) return routeCity;
    return list[0]?.id ?? null;
  }
  function guestCityName(): string {
    const list = cities();
    const id = guestCityFromRoute();
    const found = list.find((city) => city.id === id);
    return cityDisplayName(found?.name ?? list[0]?.name ?? "深圳");
  }
  const guestLoadOptions = {
    routeCity: guestRouteCity,
    citiesLoaded: () => citiesLoaded(),
    ensureCities: () => catalog.ensureCities(),
    resolveCityFromList: guestCityForList,
    fetchPlaces: (cityId: string) =>
      fetchAllPages((cursor) => listLocations({ cityId, cursor, limit: GUEST_PAGE_LIMIT })),
    fetchActivities: (cityId: string) =>
      fetchAllPages((cursor) => listActivities({ cityId, cursor, limit: GUEST_PAGE_LIMIT })),
    errorText,
  };
  function loadGuestPlaces(): Promise<void> {
    return places.loadGuestPlaces(guestLoadOptions);
  }
  function loadGuestActivities(): Promise<void> {
    return places.loadGuestActivities(guestLoadOptions);
  }
  function guestDrawnPlace(): LocationPublic | null {
    const id = places.guestDrawnId();
    if (id === null) return null;
    return places.guestPlaces().find((place) => place.id === id) ?? null;
  }
  function drawGuestPlace(): void {
    if (places.guestPlacesLoading()) return;
    const pool = places.guestPlaces();
    if (pool.length === 0) return;
    const stored = readRecent(sessionStorage ?? storage);
    const result = drawPlace(pool, stored ?? guestRecentMemory);
    if (result === null) return;
    guestRecentMemory = result.recent;
    writeRecent(result.recent, sessionStorage ?? storage);
    places.guestDrawnId.set(result.place.id);
    places.guestDrawnK.set(result.avoided);
    places.guestDrawTick.set(places.guestDrawTick() + 1);
  }
  function resetGuestCityData(cityId: string): void {
    places.resetGuestCity(cityId);
  }
  function openGuestLogin(mode: "sign-in" | "sign-up"): void {
    navigate({ name: "login", next: publicPathForLogin(), mode });
  }
  function openCityDialog(): void {
    cityDraft.set(currentCityId());
    cityDialogOpen.set(true);
  }
  function applyCity(): void {
    const cityId = cityDraft();
    if (cityId === null) return;
    preferredCityId.set(cityId);
    writeCityPreference(cityId);
    cityDialogOpen.set(false);
    const cur = route();
    if (cur.name === "discover") {
      if (isGuestHome()) {
        if (cityId !== guestCityFromRoute()) resetGuestCityData(cityId);
        navigate({ name: "discover", cityId, type: null, tagIds: [] });
      } else {
        navigate({ name: "discover", cityId, type: cur.type, tagIds: cur.tagIds });
      }
    } else if (cur.name === "places") {
      navigate({
        name: "places",
        cityId,
        q: cur.q,
        type: cur.type,
        tagIds: cur.tagIds,
        hasOpen: cur.hasOpen,
      });
    } else if (cur.name !== "me") {
      navigate({ name: "discover", cityId, type: null, tagIds: [] });
    }
  }
  function selectActivity(id: string): void {
    discover.selectActivity(id);
    memberTipId.set(null);
    confirm.close();
    navigation.shareOpen.set(false);
    navigation.shareError.set(null);
    navigation.placeShareOpen.set(false);
    navigation.placeShareError.set(null);
    closePoster();
  }

  function placeShown(id: string): boolean {
    const cur = route();
    if (cur.name === "place") return cur.id === id;
    if (cur.name === "places") return navigation.selectedPlaceId() === id;
    return false;
  }
  function currentPlaceId(): string | null {
    const cur = route();
    if (cur.name === "place") return cur.id;
    if (cur.name === "places") return navigation.selectedPlaceId();
    return null;
  }
  function resetPlaceDetail(): void {
    places.resetDetail();
    navigation.placeShareOpen.set(false);
    navigation.placeShareError.set(null);
  }
  async function loadPlace(id: string): Promise<void> {
    resetPlaceDetail();
    if (route().name === "places") navigation.selectedPlaceId.set(id);
    await places.loadDetail(id, {
      isCurrent: () => placeShown(id),
      fetchPlace: getLocation,
      loadActivities: (placeId) => void loadPlaceActivities(placeId, true),
      errorText,
      isNotFound: (error) => error instanceof ApiError && error.code === "not_found",
    });
  }
  async function loadPlaceActivities(id: string, reset: boolean): Promise<void> {
    await places.loadActivities({
      id,
      reset,
      isCurrent: () => placeShown(id),
      fetchPage: (placeId, cursor) => listActivities({ locationId: placeId, cursor, limit: 20 }),
      errorText,
    });
  }
  function setPlaceSelection(id: string | null, history: "push" | "replace"): void {
    const cur = route();
    if (cur.name !== "places") return;
    const placeId = desktopPlaces() ? id : null;
    const cityId = desktopPlaces() ? (placesCity ?? cur.cityId) : cur.cityId;
    if (placeId !== cur.placeId || cityId !== cur.cityId) {
      const next = { ...cur, cityId, placeId };
      route.set(next);
      writeAddress(routeToPath(next), history);
    }
    if (id === navigation.selectedPlaceId()) return;
    closePoster();
    if (id === null) resetPlaceDetail();
    else void loadPlace(id);
  }
  function reconcilePlaceSelection(): void {
    const cur = route();
    if (cur.name !== "places" || !sessionReady()) return;
    if (!desktopPlaces()) {
      if (options.narrow() || cur.placeId !== null) setPlaceSelection(null, "replace");
      return;
    }
    if (placesCity === null || places.loading() || places.error() !== null) return;
    const requested = cur.placeId;
    if (requested !== null && places.items().some((item) => item.id === requested)) {
      setPlaceSelection(requested, "replace");
    } else if (requested !== null && places.cursor() !== null) {
      if (!places.loadingMore()) void places.loadMore();
    } else {
      setPlaceSelection(places.items()[0]?.id ?? null, "replace");
    }
  }
  function selectPlace(id: string): void {
    actionError.set(null);
    detailNotice.set(null);
    setPlaceSelection(id, "push");
  }

  function activityShown(id: string): boolean {
    const cur = route();
    if (cur.name === "activity") return cur.id === id;
    if (cur.name === "discover") return navigation.selectedActivityId() === id;
    return false;
  }
  function currentActivityId(): string | null {
    const cur = route();
    if (cur.name === "activity") return cur.id;
    if (cur.name === "discover") return navigation.selectedActivityId();
    return null;
  }
  async function loadActivity(id: string): Promise<void> {
    memberTipId.set(null);
    await discover.loadActivity(id);
  }

  places.configure({
    search: { readRoute: route, navigate, desktop: desktopPlaces },
    pulseType,
    resolveCity: async () => {
      const cur = route();
      let cityId = cur.name === "places" ? cur.cityId : null;
      if (!cityId) {
        const list = await catalog.ensureCities();
        cityId = currentCityId() ?? list[0]?.id ?? null;
      } else {
        void catalog.ensureCities().catch(() => undefined);
      }
      return cityId;
    },
    fetchPage: ({ cityId, cursor, filters }) =>
      listLocations({ ...filters, cityId, cursor, limit: 20 }),
    isCurrent: () => route().name === "places",
    errorText,
    onCity: (cityId) => {
      placesCity = cityId;
    },
    onComplete: reconcilePlaceSelection,
    fetchPlace: getLocation,
    placeIsCurrent: placeShown,
    fetchActivitiesPage: (id, cursor) => listActivities({ locationId: id, cursor, limit: 20 }),
    isNotFound: (error) => error instanceof ApiError && error.code === "not_found",
    guest: guestLoadOptions,
  });

  discover.configure({
    resolveCity: async (cityOverride) => {
      const cur = route();
      let cityId =
        cityOverride !== undefined ? cityOverride : cur.name === "discover" ? cur.cityId : null;
      if (!cityId) {
        const list = await catalog.ensureCities();
        cityId = currentCityId() ?? list[0]?.id ?? null;
      } else {
        void catalog.ensureCities().catch(() => undefined);
      }
      return cityId;
    },
    filters: () => {
      const cur = route();
      return cur.name === "discover"
        ? { type: cur.type, tagIds: cur.tagIds }
        : { type: null, tagIds: [] };
    },
    navigateFilters: (type, tagIds) => {
      const base = route();
      if (base.name !== "discover") return;
      navigate({ name: "discover", cityId: base.cityId ?? cities()[0]?.id ?? null, type, tagIds });
    },
    pulseType,
    fetchPage: ({ cursor, cityId, type, tagIds }) =>
      listActivities({ cityId, type, tagIds, cursor, limit: 20 }),
    getClient: messaging.localClientForSession,
    activityCache,
    loadWithLocal: (client, activityId, view) => loadActivityWithLocal(client, activityId, view),
    getMembers: getActivityMembers,
    isCurrent: () => route().name === "discover",
    isActivityCurrent: activityShown,
    errorText,
    onLoaded: () => void catalog.ensureTags(),
    isUnauthenticated: options.isUnauthenticated,
    onUnauthenticated: (id) =>
      navigate({ name: "login", next: `/activities/${encodeURIComponent(id)}`, mode: "sign-in" }),
    shouldRefresh: (error) => error instanceof ApiError && REFRESH_ACTION_CODES.has(error.code),
    join: (id, revision) => joinActivity(id, revision),
    leave: (id) => leaveActivity(id),
    confirm: (id, revision) => confirmActivity(id, revision),
    cancel: (id) => cancelActivity(id),
    removeMember: (id, userId) => removeActivityMember(id, userId).then(() => getActivity(id)),
    removeActivityConversations: messaging.removeActivityConversationsLocally,
    onNotice: (message) => detailNotice.set(message),
    onClearConfirm: () => confirm.close(),
    onReloadList: () => discover.reload(),
  });

  function discoverRouteForBack(): Route {
    return { name: "discover", cityId: options.currentCityId(), type: null, tagIds: [] };
  }

  function placesRouteForBack(): Route {
    return {
      name: "places",
      cityId: options.currentCityId(),
      q: "",
      type: null,
      tagIds: [],
      hasOpen: false,
      placeId: null,
    };
  }

  return {
    cityDialogOpen,
    cityDraft,
    guestCityName,
    guestDrawnPlace,
    loadGuestPlaces,
    loadGuestActivities,
    drawGuestPlace,
    openGuestLogin,
    openCityDialog,
    applyCity,
    discoverRouteForBack,
    placesRouteForBack,
    selectActivity,
    currentPlaceId,
    placeShown,
    loadPlace,
    resetPlaceDetail,
    selectPlace,
    reconcilePlaceSelection,
    currentActivityId,
    activityShown,
    loadActivity,
  };
}

export type AppContentCoordinator = ReturnType<typeof createAppContentCoordinator>;
