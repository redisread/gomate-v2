/**
 * GoMate shared UI — navigation shell, discovery, places, activities,
 * authentication, messaging, profile and platform-specific flows.
 */

import {
  Clipboard,
  computed,
  createAnimatedValue,
  Easing,
  effect,
  host,
  lifecycle,
  network,
  Picker,
  platform,
  reduceMotion,
  signal,
  Text,
  untracked,
  UrlScheme,
  View,
  windowSize,
} from "nsh";
import { ApiError } from "@gomate/api-client";
import {
  apiOrigin,
  cancelActivity,
  confirmActivity,
  deleteMyAvatar,
  getActivity,
  getActivityMembers,
  getLocation,
  getMe,
  joinActivity,
  leaveActivity,
  listActivities,
  listLocations,
  patchActivity,
  patchMe,
  publishActivity,
  removeActivityMember,
  saveGeneratedAvatar,
  sendVerificationEmail,
  signOutWeb,
  uploadAvatar,
} from "./api";
import { defaultAvatarUrl, randomAvatarSeed, sessionFromProfile } from "./avatar";
import { prepareAvatarImage, type AvatarImageIssue } from "./avatar-image";
import { normalizePlaceSearchQuery } from "./place-filters";
import { cityDisplayName } from "./format";
import { EDIT_COPY, errorMessage, ME_COPY } from "./messages";
import type { DraftAccessors } from "./screens/PublishEditScreen";
import { TripsScreen } from "./screens/TripsScreen";
import { pageContent, type PageContentScreenProps } from "./screens/PageContentScreen";
import {
  renderAboutPage,
  renderGuestHome,
  renderSessionStartup,
  renderShell,
  type ShellScreenProps,
} from "./screens/ShellScreen";
import type { TabKey } from "./screens/tabs";
import { renderDialogs, type DialogsScreenProps } from "./screens/DialogsScreen";
import { messagesListContent, type MessagesScreenProps } from "./screens/MessagesScreen";
import { meContent, profileEditPage, type MeScreenProps } from "./screens/MeScreen";
import { LoginScreen, ResetPasswordScreen, VerifyEmailScreen } from "./screens/AuthScreens";
import {
  applyAppearanceTheme,
  normalizeAppearance,
  persistCachedAppearance,
  resetAppearanceTheme,
  sameAppearance,
  type AppearancePreference,
} from "./appearance";
import { SnowLayer } from "./festive";
import { setAppRuntime, type AppRuntime } from "./runtime";
import { createNarrowGestureController } from "./narrow-gesture-controller";
import { createLifecycleScheduler } from "./lifecycle-scheduler";
import { createPlatformHost, type PlatformHost, type PlatformOs } from "./platform";
import { type LocalStoreHost } from "./local-store";
import { loadActivityWithLocal } from "./local-lifecycle";
import {
  createActivityFormStore,
  createAppearanceStore,
  createAuthStore,
  createCatalogStore,
  createConfirmStore,
  createDiscoverStore,
  createMeStore,
  createMessagingStore,
  createNavigationStore,
  createPlacesStore,
  createSharingStore,
  createTripsStore,
} from "./stores";

export { PlaceCover, UserAvatar } from "./warm-ui";
import { GuestTabPrompt } from "./screens/GuestTabPrompt";
import { GUEST_PAGE_LIMIT, drawPlace, fetchAllPages, readRecent, writeRecent } from "./guest-home";
import {
  clearUserPreferences,
  getPreference,
  PREFERENCE_KEYS,
  setPreference,
  type PreferenceStorage,
} from "./preferences";
import {
  DEFAULT_ROUTE,
  normalizeRoute,
  parseRoute,
  routeToPath,
  type Route,
  type RouteInput,
} from "./routes";
import type { ActivityDetail, City, LocationPublic, Me } from "./types";

const WIDE_BREAKPOINT = 900;
const PAGE_LIMIT = 20;
/** Debounce before a typed place search is sent (#65). */
const FOREGROUND_POLL_MS = 20000;
const PROFILE_NOTICE_MS = 2500;
const CITY_PREF_KEY = PREFERENCE_KEYS.cityId;

function readCityPreference(storage: PreferenceStorage | null | undefined): string | null {
  return getPreference(CITY_PREF_KEY, { storage });
}

function meAppearance(profile: Me): AppearancePreference | null {
  const raw = profile.appearance as unknown;
  if (raw === undefined || raw === null) return null;
  return normalizeAppearance(raw);
}

function writeCityPreference(cityId: string, storage: PreferenceStorage | null | undefined): void {
  setPreference(CITY_PREF_KEY, cityId, { storage });
}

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

function initialRoute(): Route {
  const fromAddress = parseRoute(UrlScheme.url());
  if (fromAddress) return fromAddress;
  const params = host.params as Record<string, unknown> | undefined;
  const activityId = params?.["activity_id"];
  if (typeof activityId === "string" && activityId.length > 0) {
    return { name: "activity", id: activityId };
  }
  return DEFAULT_ROUTE;
}

function errorText(error: unknown): string {
  return error instanceof ApiError ? errorMessage(error.code) : "网络异常，请稍后重试";
}

/** Identity pages that only exist on the Web site; native hosts never render them. */
function isWebOnlyIdentityRoute(route: Route): boolean {
  return route.name === "verify_email" || route.name === "reset_password";
}

/** Identity routes: Web-only pages plus `/login` (rendered in-app on native). */
function isIdentityRoute(route: Route): boolean {
  return route.name === "login" || isWebOnlyIdentityRoute(route);
}

/** Tab roots: entering one starts a fresh back stack. */
function isTopLevelRoute(route: Route): boolean {
  return (
    route.name === "discover" ||
    route.name === "places" ||
    route.name === "trips" ||
    route.name === "messages" ||
    route.name === "me"
  );
}

function isEmailAlreadyVerifiedError(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  if (error.code === "EMAIL_ALREADY_VERIFIED") return true;
  const issues = error.problem?.errors;
  return Array.isArray(issues) && issues.some((issue) => issue.code === "EMAIL_ALREADY_VERIFIED");
}

export interface GoMateAppOptions {
  initialRoute?: Route;
  platform?: PlatformHost;
  /** Deprecated compatibility inputs. Prefer the explicit PlatformHost. */
  runtime?: AppRuntime;
  now?: () => number;
  localStore?: LocalStoreHost | null;
  networkOnline?: () => boolean;
}

export function GoMateAppController(props: GoMateAppOptions = {}) {
  const platformHost =
    props.platform ??
    createPlatformHost({
      os: platform.os as PlatformOs,
      version: platform.version,
      params: host.params as Record<string, unknown> | undefined,
      runtime: props.runtime ?? null,
      localStore: props.localStore ?? null,
      lifecycle: () => lifecycle(),
      networkOnline: props.networkOnline ?? (() => network().online),
    });
  const runtime = platformHost.runtime;
  const localStoreHost = platformHost.localStore;
  const networkOnline = platformHost.networkOnline;
  setAppRuntime(runtime);
  const initial = props.initialRoute ?? initialRoute();
  // Native hosts render `/login` in place with the email + password form; the
  // Web-only identity pages (email verification and password reset) are never
  // shown natively and fall back home.
  const start = runtime !== null && isWebOnlyIdentityRoute(initial) ? DEFAULT_ROUTE : initial;
  const narrow = computed(() => windowSize().width < WIDE_BREAKPOINT);
  // Narrow mobile gestures (#50): the follow offset of the swipe surface.
  const dragX = createAnimatedValue(0);
  const clockNow = props.now ?? (() => Date.now());

  // Session and shell data are owned by the session/catalog domain stores.
  // The authentication Store owns the session signals used by the shell and
  // all private domains. It is initialized below after navigation is available.
  // Cities/tags hydrate synchronously from the local SWR cache so the first
  // frame can render offline; a background refresh runs once per page entry.
  const catalogStore = createCatalogStore({
    now: clockNow,
    storage: platformHost.storage,
  });
  const { cities, citiesLoaded, citiesError, tags } = catalogStore;
  const catalog = catalogStore.cache;

  // Discover (D01/D01W).
  const discoverStore = createDiscoverStore();
  const { selectedActivityId, tagSheetOpen, tagSheetDraft, typePulse } = discoverStore;

  // Activity detail (A02/A03, and the wide discover detail pane) is owned by discover.
  const {
    detail,
    detailLoading: loading,
    detailError: loadError,
    members,
    membersLoading,
    membersError,
    busy,
    pendingKind,
    actionError,
    notice,
  } = discoverStore;
  const memberTipId = signal<string | null>(null);
  const confirmStore = createConfirmStore({
    isBusy: () => busy(),
    profileTextDirty,
    profileAvatarDirty,
    actions: {
      leave: () => discoverStore.leaveCurrent(),
      confirm: () => discoverStore.confirmCurrent(),
      cancel: () => discoverStore.cancelCurrent(),
      removeMember: (userId, nickname) => discoverStore.removeCurrentMember(userId, nickname),
      signOut: signOutAccount,
      discardProfile: discardProfileEdit,
    },
  });
  const { dialog: confirmDialog, open: openConfirm } = confirmStore;
  const activityCache: Record<string, ActivityDetail> = {};

  // Places (P01/P02) and the guest home state live in one places domain store.
  const placesStore = createPlacesStore(start.name === "places" ? start.q : "");
  const {
    items: placesItems,
    cursor: placesCursor,
    loading: placesLoading,
    loadingMore: placesLoadingMore,
    error: placesError,
    searchInput: placesSearchInput,
    searchFocused: placesSearchFocused,
    tagSheetOpen: placesTagSheetOpen,
    tagSheetDraft: placesTagSheetDraft,
    selectedPlaceId,
    detail: placeDetail,
    guestPlaces,
    guestPlacesLoading,
    guestDrawnId,
    guestDrawnK,
    guestDrawTick,
  } = placesStore;

  const navigationStore = createNavigationStore({
    initialRoute: start,
    getBackContext: () => ({
      activityId: selectedActivityId(),
      placeId: selectedPlaceId(),
    }),
    canNavigate: (next) => runtime === null || !isWebOnlyIdentityRoute(next),
    writeUrl: writeAddress,
    onNavigate: applyRouteTransition,
  });
  const { route, shareOpen, shareError, placeShareOpen, placeShareError, posterOpen } =
    navigationStore;

  const sharingStore = createSharingStore({
    navigation: navigationStore,
    activity: detail,
    place: placeDetail,
    cityName: () => cityName(),
    clipboardWriteText: async (value) =>
      (await Clipboard.writeText(value)) === "failed" ? "failed" : "ok",
    systemShare:
      typeof (globalThis as { navigator?: { share?: unknown } }).navigator?.share === "function"
        ? (input) =>
            (
              globalThis as unknown as {
                navigator: { share: (value: { title: string; url: string }) => Promise<void> };
              }
            ).navigator.share(input)
        : undefined,
    posterExportHost: platformHost.posterExport,
    onNotice: (message) => notice.set(message),
  });
  const { openShare, openPlaceShare, closePoster } = sharingStore;

  const authStore = createAuthStore({
    runtime,
    route,
    navigate,
    loginDestination,
    initialMode: start.name === "login" ? start.mode : "sign-in",
    activityCache,
    fetchActivity: getActivity,
    errorText,
  });
  const {
    session,
    sessionReady,
    email,
    password,
    loginBusy,
    loginError,
    loginMode,
    loginSummary,
    verifyPhase,
    resetPhase,
    resetPasswordValue,
    resetConfirmValue,
    resetBusy,
    resetError,
    loadSession,
    submitLogin,
    runVerifyEmail,
    submitResetPassword,
    enterRoute: enterAuthRoute,
  } = authStore;

  // A narrow native desktop window keeps the original landing page.
  const activityFormStore = createActivityFormStore({
    ensureCities: () => catalog.ensureCities(),
    listLocations,
    getActivity,
    publishActivity,
    patchActivity,
    cityName,
    errorText,
    errorCode: (error) => (error instanceof ApiError ? error.code : null),
    loadSession,
    hasSession: () => session() !== null,
    ensureTags: () => catalog.ensureTags(),
    onActivity: (activity) => {
      activityCache[activity.id] = activity;
    },
    onUnauthenticated: (nextPath) => {
      session.set(null);
      navigate({ name: "login", next: nextPath, mode: "sign-in" });
    },
    onEditSaved: (activity) => {
      navigate({ name: "activity", id: activity.id });
      notice.set(EDIT_COPY.updated);
    },
    now: clockNow,
  });
  const {
    draftTitle,
    draftDescription,
    draftType,
    draftTagIds,
    draftStartDate,
    draftStartTime,
    draftEndDate,
    draftEndTime,
    draftCapacity,
    draftMultiStop,
    publishLocations,
    publishLocationsLoading,
    publishLocationsError,
    locationDialogOpen,
    locationDraft,
    publishStep,
    publishBusy,
    publishError,
    publishResult,
    editId,
    editOriginal,
    editLoading,
    editLoadError,
    editStep,
    editBusy,
    editError,
    editErrorReload,
    currentDraft,
    toggleDraftTag,
    draftLocationLabel,
    openLocationPicker,
    applyLocationPicker,
    startPublish,
    nextPublishStep,
    submitPublish,
    loadEdit,
    editKeyLocked,
    nextEditStep,
    reloadEdit,
    submitEdit,
  } = activityFormStore;

  // A narrow native desktop window keeps the original landing page.
  const mobileGuest = () =>
    session() === null &&
    narrow() &&
    (platform.os === "web" || platform.os === "ios" || platform.os === "android");

  let placesCity: string | null = null;
  const desktopPlaces = () =>
    runtime === null && platform.os === "web" && !narrow() && session() !== null;
  const placeSearchOptions = {
    readRoute: route,
    navigate,
    desktop: desktopPlaces,
  };
  // Search input and tag sheet state are owned by the places store.
  let guestRecentMemory: string[] = [];

  // D05 city dialog.
  const cityDialogOpen = signal(false);
  const cityDraft = signal<string | null>(null);

  // Trips (J01–J04) own their list state, filters, and request ordering.
  const tripsStore = createTripsStore();
  // Me / profile (S06/S07, contract §1) owns profile drafts and verification.
  const meStore = createMeStore(readCityPreference(platformHost.storage ?? undefined));
  const {
    profile: me,
    editing: profileEditing,
    saving: profileSaving,
    saveError: profileError,
    notice: profileNotice,
    avatarGeneratedSeed: profileAvatarGeneratedSeed,
    avatarPicking: profileAvatarPicking,
    verificationCooldown,
    cityId: preferredCityId,
  } = meStore;

  const appearanceStore = createAppearanceStore({
    storage: platformHost.storage ?? undefined,
    now: clockNow,
    session,
    errorText,
    patchMe,
    getAppearance: (profile) => meAppearance(profile as Me),
    getProfile: getMe,
    syncAppearance: async (userId, options) => {
      await meStore.syncAppearance({
        userId,
        currentUserId: options.currentUserId,
        getProfile: options.getProfile as () => Promise<Me>,
        getAppearance: (profile) => options.getAppearance(profile),
        currentAppearance: appearanceStore.appearancePref,
        isSameAppearance: (current, next) =>
          sameAppearance(current as AppearancePreference, next as AppearancePreference),
        applyAppearance: (next) => {
          const appearance = next as AppearancePreference;
          appearanceStore.appearancePref.set(appearance);
        },
        persistAppearance: (next) =>
          persistCachedAppearance(next as AppearancePreference, platformHost.storage ?? undefined),
      });
    },
  });
  const {
    appearancePref,
    appearanceSyncError,
    appearanceResolved,
    hasDecoration,
    adoptServerAppearance,
    syncAccountAppearance,
    setFestiveDecorations,
    setThemePreference,
    setModePreference,
  } = appearanceStore;

  // The store owns the signals and local cache/outbox lifecycle. The legacy
  // loader adapters below remain as compatibility shims while the screen
  // contracts converge on this domain object.
  const messagingStore = createMessagingStore({
    session,
    route,
    navigate,
    errorText,
    localStoreHost,
    networkOnline,
    now: clockNow,
    untracked: (fn) => untracked(fn),
  });
  const {
    unread,
    conversationsLoading,
    conversationLoading,
    askActivityLoading,
    announcementEditorOpen,
    withdrawDialogOpen,
    noticesLoading,
    noticeLoading,
    localLifecycle,
    refreshUnread,
    loadConversations,
    refreshConversationsFullQuiet,
    ensureConversationsForPane,
    loadConversation,
    loadNotices,
    loadNotice,
    loadAskHost,
    removeActivityConversationsLocally,
    localClientForSession,
    pollForeground,
    resetPrivateState,
  } = messagingStore;

  tripsStore.configure({
    getClient: localClientForSession,
    pageLimit: PAGE_LIMIT,
    isCurrent: () => route().name === "trips",
    onUnauthenticated: () => {
      session.set(null);
      meStore.clearProfile();
      tripsStore.reset();
    },
  });

  let lastSessionId: string | null = null;

  // ---- Shell data -------------------------------------------------------

  function currentCityId(): string | null {
    const cur = route();
    if (isGuestHome()) {
      return guestCityFromRoute();
    }
    if (cur.name === "discover" || cur.name === "places") {
      if (cur.cityId !== null) return cur.cityId;
    }
    const preferred = preferredCityId();
    if (preferred !== null) return preferred;
    return cities()[0]?.id ?? null;
  }

  function discoverRouteForBack(): Route {
    return { name: "discover", cityId: currentCityId(), type: null, tagIds: [] };
  }

  function placesRouteForBack(): Route {
    return {
      name: "places",
      cityId: currentCityId(),
      q: "",
      type: null,
      tagIds: [],
      hasOpen: false,
      placeId: null,
    };
  }

  function cityName(): string {
    const list = cities();
    const id = currentCityId();
    const found = list.find((city) => city.id === id);
    return cityDisplayName(found?.name ?? list[0]?.name ?? "深圳");
  }

  function accountNickname(): string {
    const user = session();
    if (!user) return "";
    const nickname = (user.nickname ?? "").trim();
    if (nickname.length > 0) return nickname;
    const name = (user.name ?? "").trim();
    if (name.length > 0) return name;
    const emailValue = user.email ?? "";
    const local = emailValue.split("@")[0] ?? "";
    return local.length > 0 ? local : "我";
  }

  function accountInitial(): string {
    const name = accountNickname();
    return name.length > 0 ? name.slice(0, 1) : "我";
  }

  // ---- Discover ---------------------------------------------------------

  // ---- Guest landing page (G01/G01W) -------------------------------------------

  function isGuestHome(): boolean {
    return route().name === "discover" && sessionReady() && session() === null && !mobileGuest();
  }

  function guestCityFromRoute(): string | null {
    const cur = route();
    const list = cities();
    const routeCity = cur.name === "discover" ? cur.cityId : null;
    if (routeCity !== null && list.some((city) => city.id === routeCity)) {
      return routeCity;
    }
    if (list.length > 0) return list[0]?.id ?? null;
    return routeCity;
  }

  function guestCityName(): string {
    const list = cities();
    const id = guestCityFromRoute();
    const found = list.find((city) => city.id === id);
    return cityDisplayName(found?.name ?? list[0]?.name ?? "深圳");
  }

  function guestRouteCity(): string | null {
    const cur = route();
    return cur.name === "discover" ? cur.cityId : null;
  }

  function guestCityForList(list: City[]): string | null {
    const routeCity = guestRouteCity();
    if (routeCity !== null && list.some((city) => city.id === routeCity)) {
      return routeCity;
    }
    return list[0]?.id ?? null;
  }

  function resetGuestCityData(cityId: string): void {
    placesStore.resetGuestCity(cityId);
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
    return placesStore.loadGuestPlaces(guestLoadOptions);
  }

  function loadGuestActivities(): Promise<void> {
    return placesStore.loadGuestActivities(guestLoadOptions);
  }

  function guestDrawnPlace(): LocationPublic | null {
    const id = guestDrawnId();
    if (id === null) return null;
    return guestPlaces().find((place) => place.id === id) ?? null;
  }

  function drawGuestPlace(): void {
    if (guestPlacesLoading()) return;
    const pool = guestPlaces();
    if (pool.length === 0) return;
    const stored = readRecent(platformHost.sessionStorage ?? platformHost.storage);
    const recent = stored ?? guestRecentMemory;
    const result = drawPlace(pool, recent);
    if (result === null) return;
    guestRecentMemory = result.recent;
    writeRecent(result.recent, platformHost.sessionStorage ?? platformHost.storage);
    guestDrawnId.set(result.place.id);
    guestDrawnK.set(result.avoided);
    guestDrawTick.set(guestDrawTick() + 1);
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
    writeCityPreference(cityId, platformHost.storage ?? undefined);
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
    } else if (cur.name === "me") {
      // Stay on the profile page; the current city row updates in place.
    } else {
      navigate({ name: "discover", cityId, type: null, tagIds: [] });
    }
  }

  function selectActivity(id: string): void {
    discoverStore.selectActivity(id);
    memberTipId.set(null);
    confirmDialog.set(null);
    shareOpen.set(false);
    shareError.set(null);
    placeShareOpen.set(false);
    placeShareError.set(null);
    closePoster();
  }

  // ---- Places -----------------------------------------------------------

  function placeShown(id: string): boolean {
    const cur = route();
    if (cur.name === "place") return cur.id === id;
    if (cur.name === "places") return selectedPlaceId() === id;
    return false;
  }

  function currentPlaceId(): string | null {
    const cur = route();
    if (cur.name === "place") return cur.id;
    if (cur.name === "places") return selectedPlaceId();
    return null;
  }

  function resetPlaceDetail(): void {
    placesStore.resetDetail();
    placeShareOpen.set(false);
    placeShareError.set(null);
  }

  async function loadPlace(id: string): Promise<void> {
    resetPlaceDetail();
    if (route().name === "places") selectedPlaceId.set(id);
    await placesStore.loadDetail(id, {
      isCurrent: () => placeShown(id),
      fetchPlace: getLocation,
      loadActivities: (placeId) => {
        void loadPlaceActivities(placeId, true);
      },
      errorText,
      isNotFound: (error) => error instanceof ApiError && error.code === "not_found",
    });
  }

  async function loadPlaceActivities(id: string, reset: boolean): Promise<void> {
    await placesStore.loadActivities({
      id,
      reset,
      isCurrent: () => placeShown(id),
      fetchPage: (placeId, cursor) =>
        listActivities({ locationId: placeId, cursor, limit: PAGE_LIMIT }),
      errorText,
    });
  }

  function writeAddress(path: string, history: "push" | "replace"): void {
    try {
      UrlScheme.setUrl(path, { history });
    } catch {
      // Some hosts have no address bar. The route remains authoritative.
    }
  }

  function setPlaceSelection(id: string | null, history: "push" | "replace"): void {
    const cur = route();
    if (cur.name !== "places") return;
    const placeId = desktopPlaces() ? id : null;
    // Bind a city-less link to the actual list, even when the selection is
    // already correct. A later city preference change must not retarget Back.
    const cityId = desktopPlaces() ? (placesCity ?? cur.cityId) : cur.cityId;
    if (placeId !== cur.placeId || cityId !== cur.cityId) {
      const next = { ...cur, cityId, placeId };
      route.set(next);
      writeAddress(routeToPath(next), history);
    }
    if (id === selectedPlaceId()) return;
    closePoster();
    if (id === null) resetPlaceDetail();
    else void loadPlace(id);
  }

  // Reconcile on list completion, reused lists (including browser history),
  // and breakpoint changes. A missing item is unknown until the last page.
  function reconcilePlaceSelection(): void {
    const cur = route();
    if (cur.name !== "places" || !sessionReady()) return;
    if (!desktopPlaces()) {
      if (narrow() || cur.placeId !== null) setPlaceSelection(null, "replace");
      return;
    }
    if (placesCity === null || placesLoading() || placesError() !== null) return;
    const requested = cur.placeId;
    if (requested !== null && placesItems().some((item) => item.id === requested)) {
      setPlaceSelection(requested, "replace");
    } else if (requested !== null && placesCursor() !== null) {
      if (!placesLoadingMore()) void placesStore.loadMore();
    } else {
      setPlaceSelection(placesItems()[0]?.id ?? null, "replace");
    }
  }

  function selectPlace(id: string): void {
    actionError.set(null);
    notice.set(null);
    setPlaceSelection(id, "push");
  }

  placesStore.configure({
    search: placeSearchOptions,
    pulseType: pulseTypeChip,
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
      listLocations({ ...filters, cityId, cursor, limit: PAGE_LIMIT }),
    isCurrent: () => route().name === "places",
    errorText,
    onCity: (cityId) => {
      placesCity = cityId;
    },
    onComplete: reconcilePlaceSelection,
    fetchPlace: getLocation,
    placeIsCurrent: placeShown,
    fetchActivitiesPage: (id, cursor) =>
      listActivities({ locationId: id, cursor, limit: PAGE_LIMIT }),
    isNotFound: (error) => error instanceof ApiError && error.code === "not_found",
    guest: guestLoadOptions,
  });

  // ---- Activity detail --------------------------------------------------

  function activityShown(id: string): boolean {
    const cur = route();
    if (cur.name === "activity") return cur.id === id;
    if (cur.name === "discover") return selectedActivityId() === id;
    return false;
  }

  function currentActivityId(): string | null {
    const cur = route();
    if (cur.name === "activity") return cur.id;
    if (cur.name === "discover") return selectedActivityId();
    return null;
  }

  async function loadActivity(id: string): Promise<void> {
    memberTipId.set(null);
    await discoverStore.loadActivity(id);
  }

  discoverStore.configure({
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
      navigate({
        name: "discover",
        cityId: base.cityId ?? cities()[0]?.id ?? null,
        type,
        tagIds,
      });
    },
    pulseType: pulseTypeChip,
    fetchPage: ({ cursor, cityId, type, tagIds }) =>
      listActivities({ cityId, type, tagIds, cursor, limit: PAGE_LIMIT }),
    getClient: localClientForSession,
    activityCache,
    loadWithLocal: (client, activityId, view) => loadActivityWithLocal(client, activityId, view),
    getMembers: getActivityMembers,
    isCurrent: () => route().name === "discover",
    isActivityCurrent: activityShown,
    errorText,
    onLoaded: () => {
      void catalog.ensureTags();
    },
    isUnauthenticated: (error) => error instanceof ApiError && error.code === "unauthenticated",
    onUnauthenticated: (id) => {
      navigate({ name: "login", next: `/activities/${encodeURIComponent(id)}`, mode: "sign-in" });
    },
    shouldRefresh: (error) => error instanceof ApiError && REFRESH_ACTION_CODES.has(error.code),
    join: (id, revision) => joinActivity(id, revision),
    leave: (id) => leaveActivity(id),
    confirm: (id, revision) => confirmActivity(id, revision),
    cancel: (id) => cancelActivity(id),
    removeMember: (id, userId) => removeActivityMember(id, userId).then(() => getActivity(id)),
    removeActivityConversations: removeActivityConversationsLocally,
    onNotice: (message) => notice.set(message),
    onClearConfirm: () => confirmStore.close(),
    onReloadList: () => discoverStore.reload(),
  });

  // ---- Publish & edit (H01–H05, H09–H12) --------------------------------

  // ---- My trips (J01–J04) -----------------------------------------------

  // ---- Me / profile (S06/S07, contract §1) ------------------------------

  function applyMe(profile: Me): void {
    me.set(profile);
    adoptServerAppearance(profile);
    const current = session();
    const next = sessionFromProfile(profile);
    if (
      current === null ||
      current.id !== next.id ||
      current.nickname !== next.nickname ||
      current.name !== next.name ||
      current.email !== next.email ||
      (current.image ?? null) !== next.image
    ) {
      session.set(next);
    }
  }

  async function loadMe(): Promise<void> {
    await meStore.reload();
  }

  function profileTextDirty(): boolean {
    return meStore.profileTextDirty();
  }

  function profileAvatarDirty(): boolean {
    return meStore.profileAvatarDirty();
  }

  function profileDirty(): boolean {
    return meStore.profileDirty();
  }

  function resetProfileDraft(): void {
    meStore.resetDraft();
  }

  function openProfileEdit(): void {
    meStore.beginEdit();
    appearanceSyncError.set(null);
  }

  function closeProfileEdit(): void {
    meStore.closeEdit();
  }

  function requestCloseProfileEdit(): void {
    if (profileSaving() || profileAvatarPicking()) return;
    if (profileDirty()) {
      confirmDialog.set({ kind: "discard_profile" });
      return;
    }
    closeProfileEdit();
  }

  function discardProfileEdit(): void {
    confirmDialog.set(null);
    closeProfileEdit();
  }

  function avatarIssueText(issue: AvatarImageIssue): string {
    if (issue === "unsupported_type") return ME_COPY.avatarUnsupported;
    if (issue === "decode_failed") return ME_COPY.avatarDecodeFailed;
    return ME_COPY.avatarTooLarge;
  }

  async function pickProfileAvatar(): Promise<void> {
    if (profileSaving() || profileAvatarPicking()) return;
    profileError.set(null);
    profileNotice.set(null);
    profileAvatarPicking.set(true);
    try {
      let picked: Awaited<ReturnType<typeof Picker.pickImages>>;
      try {
        picked = await Picker.pickImages({
          multiple: false,
          maxDimension: 512,
          quality: 0.85,
          format: "compatible",
        });
      } catch {
        profileError.set(ME_COPY.avatarPickFailed);
        return;
      }
      const image = picked[0];
      if (!image) return;
      const result = await prepareAvatarImage({ file: image.file, size: image.size });
      if (!result.ok) {
        profileError.set(avatarIssueText(result.issue));
        return;
      }
      const previewUrl = URL.createObjectURL(result.avatar.blob);
      meStore.setAvatarFile({ ...result.avatar, previewUrl });
    } finally {
      profileAvatarPicking.set(false);
    }
  }

  function resetProfileAvatar(): void {
    if (profileSaving() || profileAvatarPicking()) return;
    profileError.set(null);
    profileNotice.set(null);
    meStore.resetAvatar();
  }

  function rollProfileAvatar(): void {
    if (profileSaving() || profileAvatarPicking()) return;
    profileError.set(null);
    profileNotice.set(null);
    const current = profileAvatarGeneratedSeed();
    let seed = randomAvatarSeed();
    while (seed === current) seed = randomAvatarSeed();
    meStore.rollAvatar(seed);
  }

  function saveProfile(): Promise<void> {
    return meStore.save();
  }

  function resetEmailVerification(): void {
    meStore.resetVerification();
  }

  function sendEmailVerification(): Promise<void> {
    return meStore.sendVerificationConfigured();
  }

  meStore.configure({
    getProfile: getMe,
    isCurrent: () => route().name === "me" && session() !== null,
    errorText,
    isUnauthenticated: (error) => error instanceof ApiError && error.code === "unauthenticated",
    onUnauthenticated: () => {
      session.set(null);
      meStore.clearProfile();
    },
    onProfile: applyMe,
    uploadAvatar,
    saveGeneratedAvatar,
    deleteAvatar: deleteMyAvatar,
    patchProfile: (input) => patchMe(input),
    avatarErrorText: (error) => {
      if (!(error instanceof ApiError)) return null;
      if (error.code === "payload_too_large") return ME_COPY.avatarTooLarge;
      if (error.code === "validation_failed") return ME_COPY.avatarDecodeFailed;
      return null;
    },
    savedText: ME_COPY.saved,
    sendVerification: () => {
      const emailValue = me()?.email ?? session()?.email ?? null;
      if (emailValue === null || emailValue.length === 0) return Promise.resolve();
      return runtime !== null ? runtime.sendVerificationEmail() : sendVerificationEmail(emailValue);
    },
    isAlreadyVerified: isEmailAlreadyVerifiedError,
    isRateLimited: (error) => {
      if (!(error instanceof ApiError)) return null;
      if (error.status !== 429 && error.code !== "rate_limited") return null;
      return error.retryAfter ?? 0;
    },
  });

  function requestSignOut(): void {
    if (localLifecycle.current() === null) {
      confirmDialog.set({ kind: "signout" });
      return;
    }
    void localLifecycle.signOutDialog().then((dialog) => {
      if (dialog !== null) confirmDialog.set(dialog);
    });
  }

  async function signOutAccount(): Promise<void> {
    if (busy()) return;
    busy.set(true);
    pendingKind.set("signout");
    profileError.set(null);
    profileNotice.set(null);
    confirmDialog.set(null);
    // Stop retrying sends before the session is revoked and the local
    // partition is destroyed.
    const client = localLifecycle.pauseCurrent();
    try {
      if (runtime !== null) await runtime.signOut();
      else await signOutWeb();
      await localLifecycle.release();
      session.set(null);
      resetPrivateState();
      clearUserPreferences({ storage: platformHost.storage ?? undefined });
      preferredCityId.set(null);
      me.set(null);
      profileEditing.set(false);
      resetProfileDraft();
      resetEmailVerification();
      tripsStore.reset();
      if (runtime !== null) {
        navigate({ name: "discover", cityId: null, type: null, tagIds: [] });
      }
    } catch {
      localLifecycle.resumeIfCurrent(client);
      profileError.set(ME_COPY.signOutFailed);
    } finally {
      busy.set(false);
      pendingKind.set(null);
    }
  }

  // ---- Local cache/send-queue lifecycle (task #76) ----------------------

  // Messaging behavior is owned by messagingStore. The controller only wires its
  // signals into route entry, lifecycle callbacks, and screen projections.

  // ---- Routing ----------------------------------------------------------

  function loginDestination(nextPath: string): Route {
    const target = parseRoute(nextPath);
    if (
      target === null ||
      target.name === "login" ||
      target.name === "verify_email" ||
      target.name === "reset_password"
    ) {
      return DEFAULT_ROUTE;
    }
    return target;
  }

  function loginBackTarget(nextPath: string): Route {
    const target = loginDestination(nextPath);
    if (mobileGuest() && isTopLevelRoute(target)) return target;
    if (
      target.name === "trips" ||
      target.name === "messages" ||
      target.name === "me" ||
      target.name === "publish" ||
      target.name === "activity_edit"
    ) {
      return DEFAULT_ROUTE;
    }
    return target;
  }

  let lastCatalogPage: "discover" | "places" | null = null;

  function enterRoute(next: Route, previous?: Route): void {
    // Show the local cities/tags cache first and refresh it at most once per
    // page entry; a failed refresh keeps the cache and is not retried here.
    const catalogPage = next.name === "discover" || next.name === "places" ? next.name : null;
    if (catalogPage !== null && catalogPage !== lastCatalogPage) catalog.revalidate();
    lastCatalogPage = catalogPage;
    if (next.name === "activity") void loadActivity(next.id);
    else if (next.name === "activity_edit") void loadEdit(next.id);
    else if (next.name === "publish") startPublish();
    else if (next.name === "places") {
      const sameList =
        desktopPlaces() &&
        previous?.name === "places" &&
        routeToPath({ ...previous, placeId: null }) === routeToPath({ ...next, placeId: null });
      if (sameList && placesCity !== null && placesError() === null) reconcilePlaceSelection();
      else void placesStore.reload();
      void catalog.ensureTags();
    } else if (next.name === "place") void loadPlace(next.id);
    else if (next.name === "messages") {
      void loadConversations(true);
      void refreshUnread();
    } else if (next.name === "conversation") void loadConversation(next.id);
    else if (next.name === "notices") {
      ensureConversationsForPane();
      void loadNotices(true);
    } else if (next.name === "notice") {
      ensureConversationsForPane();
      void loadNotice(next.id);
    } else if (next.name === "ask_host") void loadAskHost(next.activityId);
    enterAuthRoute(next);
  }

  function applyRouteTransition(next: Route, previous: Route): void {
    actionError.set(null);
    notice.set(null);
    loginError.set(null);
    confirmDialog.set(null);
    cityDialogOpen.set(false);
    locationDialogOpen.set(false);
    tagSheetOpen.set(false);
    tagSheetDraft.set([]);
    placesStore.clearSearchTimer();
    placesTagSheetOpen.set(false);
    placesTagSheetDraft.set([]);
    if (next.name === "places") placesSearchInput.set(next.q);
    else placesSearchFocused.set(false);
    profileEditing.set(false);
    resetProfileDraft();
    profileError.set(null);
    profileNotice.set(null);
    resetEmailVerification();
    messagingStore.resetConversationTransient();
    if (next.name !== "activity_edit") editId.set(null);

    if (next.name === "activity") {
      if (detail()?.id !== next.id) {
        detail.set(null);
        members.set([]);
        membersError.set(null);
        membersLoading.set(false);
      }
      loadError.set(null);
      selectedActivityId.set(null);
    } else if (next.name === "discover") {
      selectedActivityId.set(null);
      detail.set(null);
      loadError.set(null);
      loading.set(false);
      members.set([]);
      membersError.set(null);
      membersLoading.set(false);
    } else {
      selectedActivityId.set(null);
      detail.set(null);
      loadError.set(null);
      loading.set(false);
      members.set([]);
      membersError.set(null);
      membersLoading.set(false);
    }

    if (next.name !== "places" || !desktopPlaces() || next.placeId !== selectedPlaceId()) {
      resetPlaceDetail();
    }

    enterRoute(next, previous);
  }

  function navigate(
    input: RouteInput,
    updateAddress = true,
    options: { history?: "push" | "replace"; recordBack?: boolean } = {},
  ): void {
    navigationStore.navigate(input, updateAddress, options);
  }

  function goBack(fallback: Route): void {
    const target = navigationStore.goBack(fallback);
    if (target === null) return;
    if (
      target.route.name === "places" &&
      !desktopPlaces() &&
      !narrow() &&
      target.placeId !== null
    ) {
      selectPlace(target.placeId);
    } else if (target.route.name === "discover" && target.activityId !== null) {
      selectActivity(target.activityId);
    }
  }

  function pressTab(key: TabKey): void {
    const cityId = currentCityId();
    let target: Route;
    if (key === "discover") target = { name: "discover", cityId, type: null, tagIds: [] };
    else if (key === "places") {
      if (desktopPlaces() && route().name === "places") return;
      target = normalizeRoute({ name: "places", cityId });
    } else target = { name: key };
    if (
      !mobileGuest() &&
      (key === "trips" || key === "messages" || key === "me") &&
      session() === null
    ) {
      navigate({ name: "login", next: routeToPath(target), mode: "sign-in" });
      return;
    }
    if (key === "trips") {
      tripsStore.setWhen("upcoming");
      tripsStore.setRole(null);
    }
    navigate(target);
  }

  // ---- Narrow mobile gestures (#50) --------------------------------------
  function narrowGesturesAllowed(): boolean {
    if (!narrow()) return false;
    if (runtime === null)
      return platform.os === "web" && session() === null && isTopLevelRoute(route());
    return platform.os === "ios" || platform.os === "android";
  }

  function narrowGestureOverlayOpen(): boolean {
    return (
      cityDialogOpen() ||
      locationDialogOpen() ||
      tagSheetOpen() ||
      placesTagSheetOpen() ||
      placesSearchFocused() ||
      confirmDialog() !== null ||
      shareOpen() ||
      placeShareOpen() ||
      posterOpen() ||
      announcementEditorOpen() ||
      withdrawDialogOpen() ||
      profileEditing()
    );
  }

  function narrowGestureBackAction(cur: Route): (() => void) | null {
    if (cur.name === "activity") return () => goBack(discoverRouteForBack());
    if (cur.name === "place") return () => goBack(placesRouteForBack());
    if (cur.name === "conversation" || cur.name === "notices") {
      return () => goBack({ name: "messages" });
    }
    if (cur.name === "notice") return () => goBack({ name: "notices" });
    if (cur.name === "appearance") return () => goBack({ name: "me" });
    if (cur.name === "ask_host") {
      const activityId = cur.activityId;
      return () => goBack({ name: "activity", id: activityId });
    }
    if (cur.name === "login") {
      const next = cur.next;
      return () => navigate(loginBackTarget(next));
    }
    return null;
  }

  const narrowGestureController = createNarrowGestureController({
    route,
    dragX,
    gesturesAllowed: narrowGesturesAllowed,
    overlayOpen: narrowGestureOverlayOpen,
    backAction: narrowGestureBackAction,
    pressTab,
  });
  const narrowSwipeHandlers = narrowGestureController.handlers;

  function publicPathForLogin(): string {
    const cur = route();
    if (mobileGuest() && cur.name === "places" && placesStore.hasPendingSearch()) {
      // A login tap can beat the debounced search URL update.
      return routeToPath({ ...cur, q: normalizePlaceSearchQuery(placesSearchInput()) });
    }
    if (mobileGuest() && isTopLevelRoute(cur)) return routeToPath(cur);
    if (isGuestHome() && cur.name === "discover") {
      return routeToPath({ name: "discover", cityId: cur.cityId, type: null, tagIds: [] });
    }
    if (
      cur.name === "trips" ||
      cur.name === "messages" ||
      cur.name === "me" ||
      cur.name === "publish" ||
      cur.name === "activity_edit" ||
      cur.name === "conversation" ||
      cur.name === "notices" ||
      cur.name === "notice" ||
      cur.name === "ask_host" ||
      cur.name === "login" ||
      cur.name === "verify_email" ||
      cur.name === "reset_password" ||
      cur.name === "about"
    ) {
      return "/";
    }
    return routeToPath(cur);
  }

  function selectedTab(): TabKey {
    const cur = route();
    if (cur.name === "discover" || cur.name === "activity") return "discover";
    if (cur.name === "places" || cur.name === "place") return "places";
    if (cur.name === "trips" || cur.name === "publish" || cur.name === "activity_edit") {
      return "trips";
    }
    if (
      cur.name === "messages" ||
      cur.name === "conversation" ||
      cur.name === "notices" ||
      cur.name === "notice"
    ) {
      return "messages";
    }
    if (cur.name === "ask_host") return "discover";
    return "me";
  }

  function resetNativeSession(): void {
    // A 401 that could not be refreshed ends the session: pause the send queue
    // and destroy this user's local partition before dropping private state.
    void localLifecycle.release();
    session.set(null);
    resetPrivateState();
    me.set(null);
    profileEditing.set(false);
    resetProfileDraft();
    resetEmailVerification();
    tripsStore.reset();
  }

  // Native hosts: a 401 that could not be refreshed ends the session; drop
  // private state and return to the guest home.
  effect(() => {
    if (runtime === null || runtime.onSessionExpired === undefined) return;
    return runtime.onSessionExpired(() => {
      untracked(resetNativeSession);
      navigate({ name: "discover", cityId: null, type: null, tagIds: [] });
    });
  });

  // Native hosts may finish email verification in the system browser: when
  // the app comes back to the foreground, re-read the session and profile so
  // 「我的」 reflects 已验证.
  async function refreshNativeProfile(): Promise<void> {
    if (runtime === null || session() === null) return;
    try {
      const user = await runtime.getSession();
      if (user === null) return;
      if (session() === null) return;
      session.set(user);
      if (route().name !== "me") return;
      const profile = await getMe();
      if (route().name === "me" && session()?.id === user.id) applyMe(profile);
    } catch {
      // Keep the current state; a 401 already reset it via onSessionExpired.
    }
  }

  const lifecycleScheduler = createLifecycleScheduler({
    readState: platformHost.lifecycle,
    readNetworkOnline: networkOnline,
    enabled: () => session() !== null,
    intervalMs: FOREGROUND_POLL_MS,
    onForeground: () => {
      if (session() === null) return;
      void refreshNativeProfile();
      void refreshConversationsFullQuiet();
      const id = session()?.id ?? null;
      if (id !== null) void syncAccountAppearance(id);
    },
    onTick: () => {
      void pollForeground();
    },
  });
  const appLifecycle = platformHost.lifecycle;
  effect(() => {
    session();
    platformHost.lifecycle();
    lifecycleScheduler.update();
  });
  effect(() => {
    return () => lifecycleScheduler.dispose();
  });

  // Desktop guests use the draw pools. D01 uses paginated data for
  // members and narrow guests. Reload on breakpoint changes, return and
  // city switches; never before the session check settles.
  effect(() => {
    const cur = route();
    const ready = sessionReady();
    if (!ready) {
      // Verification and reset pages never run the session check. If the
      // visitor then reaches the shell without signing in, run it now instead
      // of staying on the startup state.
      if (!isIdentityRoute(cur)) {
        untracked(() => {
          void loadSession();
        });
      }
      return;
    }
    if (cur.name !== "discover") return;
    if (isGuestHome()) {
      untracked(() => {
        void loadGuestPlaces();
        void loadGuestActivities();
      });
    } else {
      untracked(() => {
        void discoverStore.reload();
      });
    }
  });

  // A wide guest can resize with a share sheet already open.
  effect(() => {
    if (!mobileGuest()) return;
    untracked(() => {
      if (shareOpen()) shareOpen.set(false);
      if (placeShareOpen()) placeShareOpen.set(false);
      if (posterOpen()) closePoster();
    });
  });

  // Clear private views and caches whenever the signed-in user changes.
  effect(() => {
    const id = session()?.id ?? null;
    if (id === lastSessionId) return;
    const previous = lastSessionId;
    lastSessionId = id;
    if (previous !== null || id === null) resetPrivateState();
    if (id === null && previous !== null) void localLifecycle.release();
    if (id !== null) {
      void localLifecycle.ensure(id);
      void refreshUnread();
      void syncAccountAppearance(id);
      // A deep link opened before the session restored skipped its loader.
      const cur = route();
      if (cur.name === "messages" && !conversationsLoading()) {
        void loadConversations(true);
      } else if (cur.name === "conversation" && !conversationLoading()) {
        void loadConversation(cur.id);
      } else if (cur.name === "notices" && !noticesLoading()) {
        ensureConversationsForPane();
        void loadNotices(true);
      } else if (cur.name === "notice" && !noticeLoading()) {
        ensureConversationsForPane();
        void loadNotice(cur.id);
      } else if (cur.name === "ask_host" && !askActivityLoading()) {
        void loadAskHost(cur.activityId);
      }
    }
  });

  // A restored session can lack an id until /me returns. Only track whether
  // it exists so applying the profile does not start another request.
  const hasSession = computed(() => session() !== null);
  effect(() => {
    const cur = route();
    if (!hasSession()) return;
    if (cur.name === "me") untracked(() => void loadMe());
    if (cur.name === "trips") untracked(() => void tripsStore.reload());
  });

  // Offline hint and automatic send-queue drain on reconnect.
  effect(() => {
    localLifecycle.applyOnline(
      networkOnline(),
      () => session() !== null,
      (client) => {
        void client.flush();
        void pollForeground();
      },
    );
  });

  // Appearance theme: apply the resolved token table to every surface; the
  // unmount effect below restores the manifest theme. Theme writes are
  // deferred out of the effect run so the reactive graph is not re-entered.
  effect(() => {
    const resolved = appearanceResolved();
    const mode = resolved.mode;
    queueMicrotask(() => applyAppearanceTheme(resolved.themeId, mode));
  });
  effect(() => {
    return () => {
      queueMicrotask(() => resetAppearanceTheme());
    };
  });

  // Campaign boundary timer: wakes at the next start/end (capped at 30 min
  // per segment so clock jumps and sleep are re-checked), pauses while the
  // app is in the background and refreshes immediately on foreground.
  //
  // The last resolved clock snapshot is read untracked here: this effect owns
  // its updates, and tracking it made the "clock moved past the snapshot"
  // check fire on every run, setting appearanceNow -> re-running the effect
  // with a fresh clock -> delay 0 forever once the app became active.
  effect(() => {
    const state = appLifecycle();
    if (state !== "active") return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const arm = (now: number): void => {
      if (disposed) return;
      const delay = appearanceStore.appearanceTimerDelay(now);
      if (delay === null) return;
      timer = setTimeout(() => {
        if (disposed) return;
        const current = clockNow();
        appearanceStore.appearanceNow.set(current);
        arm(current);
      }, delay);
    };

    const current = clockNow();
    const stored = untracked(appearanceStore.appearanceNow);
    if (current > stored) appearanceStore.appearanceNow.set(current);
    arm(current);
    return () => {
      disposed = true;
      if (timer !== null) clearTimeout(timer);
    };
  });

  // The saved toast stays for 2–3 seconds, then clears itself.
  effect(() => {
    const message = profileNotice();
    if (message === null) return;
    const timer = setTimeout(() => {
      if (profileNotice() === message) profileNotice.set(null);
    }, PROFILE_NOTICE_MS);
    return () => clearTimeout(timer);
  });

  // Verification resend cooldown ticks once a second while it is active.
  effect(() => {
    const seconds = verificationCooldown();
    if (seconds <= 0) return;
    const timer = setTimeout(() => {
      const current = verificationCooldown();
      if (current > 0) verificationCooldown.set(current - 1);
    }, 1000);
    return () => clearTimeout(timer);
  });

  // A width change can switch layouts without navigating or fetching a list.
  let lastPlacesLayout: boolean | undefined;
  effect(() => {
    if (!sessionReady()) return;
    const compact = desktopPlaces();
    if (lastPlacesLayout === compact) return;
    lastPlacesLayout = compact;
    untracked(reconcilePlaceSelection);
  });

  // Follow browser back/forward and links opened while the app runs.
  try {
    const follow = ({ url }: { url: string }) => {
      const next = parseRoute(url);
      if (next === null) return;
      if (routeToPath(route()) === routeToPath(next)) return;
      navigate(next, false);
    };
    UrlScheme.on("change", follow);
    UrlScheme.on("open", follow);
    if (runtime !== null) {
      UrlScheme.on("open", () => {
        untracked(() => {
          void refreshNativeProfile();
        });
      });
    }
  } catch {
    // Some hosts have no address bar yet; host params seed the first route.
  }

  if (start.name === "login") {
    void loadSession();
    enterRoute(start);
  } else if (start.name === "verify_email" || start.name === "reset_password") {
    enterRoute(start);
  } else {
    void loadSession();
    void catalog.ensureCities().catch(() => undefined);
    enterRoute(start);
  }

  // ---- Render helpers ---------------------------------------------------

  function pulseTypeChip(): void {
    if (reduceMotion()) return;
    void typePulse.stop();
    typePulse.set(1.07);
    void typePulse.timing(1, { duration: 160, easing: Easing.out(Easing.cubic) });
  }

  // ---- Phase 2 views ----------------------------------------------------

  function goToLogin(): void {
    navigate({ name: "login", next: "/", mode: "sign-in" });
  }

  const messagesScreenProps: MessagesScreenProps = {
    navigation: { route, narrow, navigate, goBack },
    identity: { session, currentCityId, accountNickname, activityCache },
    messaging: messagingStore,
    hasDecoration,
  };

  function protectedContent(kind: "trips" | "messages" | "me", heading?: string) {
    if (session() === null) {
      if (mobileGuest() && route().name === kind) {
        return (
          <GuestTabPrompt
            kind={kind}
            onLogin={() => openGuestLogin("sign-in")}
            onDiscover={() => pressTab("discover")}
          />
        );
      }
      const title =
        heading ?? (kind === "trips" ? "我的行程" : kind === "messages" ? "消息" : "我的");
      return (
        <View class="gap-3 rounded-(--radius-card) border border-border bg-card p-5 shadow-card">
          <Text
            role="header"
            accessibilityLevel={1}
            class="text-2xl font-extrabold tracking-tight text-foreground"
          >
            {title}
          </Text>
          <Text class="text-base text-muted-foreground">登录之后，这里就能看啦。</Text>
          <View
            testID="require-login"
            role="button"
            onPress={() => {
              const cur = route();
              navigate({
                name: "login",
                next: routeToPath(cur),
                mode: "sign-in",
              });
            }}
            class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) bg-primary px-5 py-3 shadow-amber active:bg-(--amber-deep)"
          >
            <Text class="text-base font-bold text-primary-foreground">登录</Text>
          </View>
        </View>
      );
    }
    if (kind === "messages") return messagesListContent(messagesScreenProps);
    if (kind === "trips") {
      return (
        <TripsScreen
          trips={tripsStore}
          decorations={() => appearanceResolved().decorations}
          onNewActivity={() => navigate({ name: "publish" })}
          onOpenDiscover={() =>
            navigate({
              name: "discover",
              cityId: currentCityId() ?? null,
              type: null,
              tagIds: [],
            })
          }
          onPressActivity={(id) => navigate({ name: "activity", id })}
        />
      );
    }
    return meContent(meScreenProps);
  }

  const draftAccessors: DraftAccessors = {
    title: draftTitle,
    setTitle: (value) => draftTitle.set(value),
    locationLabel: draftLocationLabel,
    locationsError: publishLocationsError,
    startDate: draftStartDate,
    setStartDate: (value) => draftStartDate.set(value),
    startTime: draftStartTime,
    setStartTime: (value) => draftStartTime.set(value),
    endDate: draftEndDate,
    setEndDate: (value) => draftEndDate.set(value),
    endTime: draftEndTime,
    setEndTime: (value) => draftEndTime.set(value),
    capacity: draftCapacity,
    setCapacity: (value) => draftCapacity.set(value),
    type: draftType,
    setType: (value) => draftType.set(value),
    tags,
    tagIds: draftTagIds,
    toggleTag: toggleDraftTag,
    multiStop: draftMultiStop,
    setMultiStop: (value) => draftMultiStop.set(value),
    description: draftDescription,
    setDescription: (value) => draftDescription.set(value),
    onOpenLocationPicker: openLocationPicker,
  };

  const meScreenProps: MeScreenProps = {
    store: meStore,
    session,
    narrow,
    accountNickname,
    accountInitial,
    cityName,
    avatarDefaultUrl: (seed) => defaultAvatarUrl(apiOrigin(), seed),
    navigate,
    hasDecoration,
    onOpenProfileEdit: openProfileEdit,
    onOpenCityDialog: openCityDialog,
    onRequestSignOut: requestSignOut,
    onSendEmailVerification: () => {
      void sendEmailVerification();
    },
    onLoadMe: () => {
      void loadMe();
    },
    onPickProfileAvatar: () => {
      void pickProfileAvatar();
    },
    onResetProfileAvatar: resetProfileAvatar,
    onRollProfileAvatar: rollProfileAvatar,
    onRequestCloseProfileEdit: requestCloseProfileEdit,
    onSaveProfile: () => {
      void saveProfile();
    },
  };

  const dialogsProps: DialogsScreenProps = {
    profile: { meScreenProps, profileEditing },
    catalog: {
      tags,
      decorations: () => appearanceResolved().decorations,
      cityDialogOpen,
      cityDraft,
      cities,
      citiesError,
      citiesLoaded,
      currentCityId,
      onApplyCity: applyCity,
    },
    discover: {
      store: discoverStore,
      filterState: discoverStore.filterState,
      onCloseTagSheet: discoverStore.closeTagSheet,
      onToggleTagSheetDraft: discoverStore.toggleTagSheetDraft,
      onConfirmTagSheet: discoverStore.confirmTagSheet,
    },
    places: {
      store: placesStore,
      onClosePlaceTagSheet: placesStore.closeTagSheetConfigured,
      onTogglePlaceTagSheetDraft: placesStore.toggleTagDraft,
      onConfirmPlaceTagSheet: placesStore.confirmTagSheetConfigured,
    },
    activity: {
      locationDialogOpen,
      locationDraft,
      publishLocations,
      publishLocationsLoading,
      publishLocationsError,
      onApplyLocationPicker: applyLocationPicker,
      confirm: confirmStore,
    },
    navigation: navigationStore,
    sharing: sharingStore,
    posterExportHost: platformHost.posterExport,
    messaging: messagingStore,
    hasDecoration,
  };

  const pageContentProps: PageContentScreenProps = {
    common: {
      route,
      narrow,
      mobileGuest,
      session,
      cityName,
      currentCityId,
      currentActivityId,
      currentPlaceId,
      goBack,
      navigate,
      protectedContent,
    },
    catalog: { tags },
    appearance: {
      typePulse,
      appearanceResolved,
      appearancePref,
      appearanceSyncError,
      setFestiveDecorations,
      setThemePreference,
      setModePreference,
    },
    messagesScreenProps,
    meScreenProps,
    notices: messagingStore,
    discover: {
      store: discoverStore,
      filterState: discoverStore.filterState,
      applyFilters: discoverStore.applyFilters,
      pressType: discoverStore.pressType,
      addTag: discoverStore.addTag,
      removeTag: discoverStore.removeTag,
      openTagSheet: discoverStore.openTagSheet,
    },
    places: {
      store: placesStore,
      filterState: placesStore.getFilterState,
      desktop: desktopPlaces,
      selectPlace,
      searchFocused: placesSearchFocused,
      changeSearch: placesStore.changeConfiguredSearch,
      commitSearch: placesStore.commitConfiguredSearch,
      clearSearch: placesStore.clearConfiguredSearch,
      pressType: placesStore.pressType,
      toggleOpenOnly: placesStore.toggleOpenOnly,
      clearFilters: placesStore.clearConfiguredFilters,
      addTag: placesStore.addTag,
      removeTag: placesStore.removeTag,
      openTagSheet: placesStore.openTagSheetConfigured,
    },
    activity: {
      discoverRouteForBack,
      placesRouteForBack,
      detail,
      loading,
      loadError,
      busy,
      pendingKind,
      actionError,
      notice,
      members,
      membersLoading,
      membersError,
      memberTipId,
      loadActivity,
      loadMembers: (id: string) => discoverStore.loadMembersFor(id),
      openShare,
      join: () => discoverStore.joinCurrent(),
      openConfirm,
      openPlaceShare,
    },
    publish: {
      draftAccessors,
      currentDraft,
      publishStep,
      publishBusy,
      publishError,
      publishResult,
      nextPublishStep,
      submitPublish,
    },
    edit: {
      editId,
      editOriginal,
      editLoading,
      editLoadError,
      editStep,
      editBusy,
      editError,
      editErrorReload,
      editKeyLocked,
      nextEditStep,
      submitEdit,
      reloadEdit,
    },
    hasDecoration,
  };

  const shellProps: ShellScreenProps = {
    ui: {
      route,
      narrow,
      mobileGuest,
      cityName,
      openCityDialog,
      navigate,
      publicPathForLogin,
      accountNickname,
      accountInitial,
    },
    identity: { session, me: meStore },
    layout: {
      networkOnline,
      profileEditing,
      profileNotice,
      narrowSwipeHandlers,
      dragX,
      selectedTab,
      pressTab,
      unread,
    },
    appearance: {
      store: appearanceStore,
      onSetFestiveDecorations: setFestiveDecorations,
    },
    slots: {
      pageContent: () => pageContent(pageContentProps),
      renderDialogs: () => renderDialogs(dialogsProps),
      profileEditPage: () => profileEditPage(meScreenProps),
    },
    guest: {
      store: placesStore,
      guestCityName,
      guestDrawnPlace,
      onOpenGuestLogin: openGuestLogin,
      onLoadGuestPlaces: loadGuestPlaces,
      onLoadGuestActivities: loadGuestActivities,
      onDrawGuestPlace: drawGuestPlace,
    },
    hasDecoration,
  };

  return (
    <View class="flex-1 bg-background">
      <If when={route().name === "login"}>
        <View testID="login-swipe-surface" class="flex-1 overflow-hidden" {...narrowSwipeHandlers}>
          <View testID="login-swipe-content" class="flex-1" style={{ translate: dragX }}>
            <LoginScreen
              route={route}
              cityName={cityName}
              email={email}
              password={password}
              loginMode={loginMode}
              loginError={loginError}
              loginBusy={loginBusy}
              loginSummary={loginSummary}
              hasDecoration={hasDecoration}
              onSubmitLogin={() => {
                void submitLogin();
              }}
              onBackToActivity={(nextPath) => navigate(loginBackTarget(nextPath))}
            />
          </View>
        </View>
      </If>

      <If when={route().name === "verify_email"}>
        <VerifyEmailScreen
          phase={verifyPhase}
          route={route}
          hasDecoration={hasDecoration}
          onGoLogin={goToLogin}
          onRetryVerify={(token) => {
            void runVerifyEmail(token);
          }}
        />
      </If>

      <If when={route().name === "reset_password"}>
        <ResetPasswordScreen
          phase={resetPhase}
          resetPasswordValue={resetPasswordValue}
          resetConfirmValue={resetConfirmValue}
          resetBusy={resetBusy}
          resetError={resetError}
          hasDecoration={hasDecoration}
          onGoLogin={goToLogin}
          onSubmitReset={() => {
            void submitResetPassword();
          }}
        />
      </If>

      <If when={!isIdentityRoute(route()) && !sessionReady()}>
        {renderSessionStartup(shellProps)}
      </If>

      <If when={isGuestHome()}>{renderGuestHome(shellProps)}</If>

      <If when={route().name === "about" && sessionReady()}>{renderAboutPage(shellProps)}</If>

      <If
        when={
          sessionReady() && !isIdentityRoute(route()) && route().name !== "about" && !isGuestHome()
        }
      >
        {renderShell(shellProps)}
      </If>
      <If when={appearanceResolved().showSnow}>
        <SnowLayer density={appearanceResolved().campaign?.config.params?.snow ?? "light"} />
      </If>
    </View>
  );
}
