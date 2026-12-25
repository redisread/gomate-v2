/**
 * GoMate shared UI — navigation shell, discovery, places, activities,
 * authentication, messaging, profile and platform-specific flows.
 */

import {
  Clipboard,
  colorScheme,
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
  activityShareUrl,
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
import {
  isPlaceFilterType,
  normalizePlaceSearchQuery,
  toggleDiscoverTagId,
  type PlaceFilterState,
} from "./place-filters";
import { cityDisplayName } from "./format";
import { ACTION_COPY, actionCopy, EDIT_COPY, errorMessage, ME_COPY, POSTER_COPY } from "./messages";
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
import {
  renderDialogs,
  type ConfirmDialog,
  type DialogsScreenProps,
} from "./screens/DialogsScreen";
import { messagesListContent, type MessagesScreenProps } from "./screens/MessagesScreen";
import { meContent, profileEditPage, type MeScreenProps } from "./screens/MeScreen";
import { LoginScreen, ResetPasswordScreen, VerifyEmailScreen } from "./screens/AuthScreens";
import {
  buildActivityPoster,
  buildPlacePoster,
  canPosterActivity,
  placeShareUrl,
  type PosterModel,
} from "./poster";
import { posterCopy, posterSave, posterShare, type PosterArtifact } from "./poster-export";
import { renderPoster } from "./poster-render";
import {
  appearanceTimerDelay,
  applyAppearanceTheme,
  normalizeAppearance,
  loadStoredAppearance,
  persistCachedAppearance,
  readCachedAppearance,
  resetAppearanceTheme,
  resolveAppearance,
  resolveColorScheme,
  sameAppearance,
  type AppearanceMode,
  type AppearancePreference,
  type AppearanceThemeId,
} from "./appearance";
import type { FestiveDecoration } from "./appearance-campaigns";
import { SnowLayer } from "./festive";
import { setAppRuntime, type AppRuntime } from "./runtime";
import { createNarrowGestureController } from "./narrow-gesture-controller";
import { createLifecycleScheduler } from "./lifecycle-scheduler";
import { createPlatformHost, type PlatformHost, type PlatformOs } from "./platform";
import { type LocalStoreHost } from "./local-store";
import { loadActivityWithLocal } from "./local-lifecycle";
import {
  createActivityFormStore,
  createAuthStore,
  createCatalogStore,
  createDiscoverStore,
  createMeStore,
  createMessagingStore,
  createNavigationStore,
  createPlacesStore,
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

  // Appearance (task #58): cached preference, wall clock and resolved state.
  // A pure in-memory clock drives campaign boundaries (zero network); the
  // account copy from GET/PATCH /v1/me is authoritative when signed in.
  const clockNow = props.now ?? (() => Date.now());
  const appearancePref = signal<AppearancePreference>(
    readCachedAppearance(platformHost.storage ?? undefined),
  );
  const appearanceNow = signal(clockNow());
  const appearanceSyncError = signal<string | null>(null);
  let appearancePatchSeq = 0;
  // Hydration from persistent storage must not overwrite a newer local toggle
  // or the account copy loaded from /v1/me.
  let appearanceLocalTouched = false;
  let appearanceAccountSeen = false;
  // Value-compared so refreshing `appearanceNow` at each timer tick (or on
  // foreground) only notifies surfaces when the resolved appearance changed.
  const appearanceResolved = computed(
    () =>
      resolveAppearance({
        now: appearanceNow(),
        preference: appearancePref(),
        reduceMotion: reduceMotion(),
      }),
    {
      equals: (previous, next) =>
        previous.themeId === next.themeId &&
        previous.mode === next.mode &&
        previous.campaign?.id === next.campaign?.id &&
        previous.showSnow === next.showSnow &&
        previous.decorations.length === next.decorations.length &&
        previous.decorations.every((decoration, index) => decoration === next.decorations[index]),
    },
  );
  const hasDecoration = (decoration: FestiveDecoration): boolean =>
    appearanceResolved().decorations.includes(decoration);

  // Light/dark actually shown: fixed preference wins, `system` follows the
  // device through NSH's reactive `colorScheme()`. Inline palettes read this.
  const effectiveScheme = (): "light" | "dark" =>
    resolveColorScheme(appearancePref().mode, colorScheme());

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
  const {
    items: discoverItems,
    cursor: discoverCursor,
    loading: discoverLoading,
    loadingMore: discoverLoadingMore,
    error: discoverError,
    selectedActivityId,
    tagSheetOpen,
    tagSheetDraft,
    typePulse,
  } = discoverStore;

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
  const confirmDialog = signal<ConfirmDialog | null>(null);
  let posterModel: PosterModel | null = null;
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
    detailLoading: placeLoading,
    detailError: placeError,
    activities: placeActivities,
    activitiesCursor: placeActivitiesCursor,
    activitiesLoading: placeActivitiesLoading,
    activitiesError: placeActivitiesError,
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
  const {
    route,
    shareOpen,
    shareError,
    placeShareOpen,
    placeShareError,
    posterOpen,
    posterState,
    posterStatus,
  } = navigationStore;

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

  // Trips (J01–J04) own their list state and request ordering.
  const tripsStore = createTripsStore();
  const {
    items: tripsItems,
    cursor: tripsCursor,
    loading: tripsLoading,
    loadingMore: tripsLoadingMore,
    error: tripsError,
    when: tripsWhen,
    role: tripsRole,
  } = tripsStore;
  // Me / profile (S06/S07, contract §1) owns profile drafts and verification.
  const meStore = createMeStore(readCityPreference(platformHost.storage ?? undefined));
  const {
    profile: me,
    loading: meLoading,
    error: meError,
    editing: profileEditing,
    draftNickname: profileDraftNickname,
    draftBio: profileDraftBio,
    saving: profileSaving,
    saveError: profileError,
    notice: profileNotice,
    avatarFile: profileAvatarFile,
    avatarGeneratedSeed: profileAvatarGeneratedSeed,
    avatarRemoved: profileAvatarRemoved,
    avatarPicking: profileAvatarPicking,
    verificationSending,
    verificationSent,
    verificationCooldown,
    emailFeedback,
    cityId: preferredCityId,
  } = meStore;

  // Phase 2 messaging and formal notices (product-ui 06/07, contract §4–§5).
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
    conversation,
    conversationLoading,
    askActivityLoading,
    announcementEditorOpen,
    announcementDraft,
    announcementBusy,
    announcementError,
    withdrawDialogOpen,
    notices,
    noticesCursor,
    noticesLoading,
    noticesLoadingMore,
    noticesError,
    noticesUnreadCount,
    noticesFilter,
    noticesReadAllDone,
    noticeDetail,
    noticeActivity,
    noticeLoading,
    noticeError,
    localLifecycle,
    refreshUnread,
    loadConversations,
    refreshConversationsFullQuiet,
    ensureConversationsForPane,
    loadConversation,
    closeAnnouncementEditor,
    saveAnnouncement,
    askWithdrawAnnouncement,
    confirmWithdrawAnnouncement,
    loadNotices,
    markNoticeReadById,
    loadNotice,
    readAllNotices,
    loadAskHost,
    removeActivityConversationsLocally,
    localClientForSession,
    pollForeground,
    resetPrivateState,
  } = messagingStore;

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

  async function loadDiscover(reset: boolean, cityOverride?: string | null): Promise<void> {
    const cur = route();
    if (cur.name !== "discover") return;
    await discoverStore.load({
      reset,
      resolveCity: async () => {
        let cityId = cityOverride !== undefined ? cityOverride : cur.cityId;
        if (!cityId) {
          const list = await catalog.ensureCities();
          cityId = currentCityId() ?? list[0]?.id ?? null;
        } else {
          void catalog.ensureCities().catch(() => undefined);
        }
        return cityId;
      },
      isCurrent: () => route().name === "discover",
      errorText,
      fetchPage: (cursor, cityId) =>
        listActivities({
          cityId,
          type: cur.type,
          tagIds: cur.tagIds,
          cursor,
          limit: PAGE_LIMIT,
        }),
      onLoaded: () => {
        void catalog.ensureTags();
      },
    });
  }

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
    void loadActivity(id);
  }

  // ---- Places -----------------------------------------------------------

  async function loadPlaces(reset: boolean, cityOverride?: string | null): Promise<void> {
    const cur = route();
    if (cur.name !== "places") return;
    await placesStore.load({
      reset,
      resolveCity: async () => {
        let cityId = cityOverride !== undefined ? cityOverride : cur.cityId;
        if (!cityId) {
          const list = await catalog.ensureCities();
          cityId = currentCityId() ?? list[0]?.id ?? null;
        } else {
          void catalog.ensureCities().catch(() => undefined);
        }
        return cityId;
      },
      fetchPage: (cityId, cursor) =>
        listLocations({
          cityId,
          q: cur.q,
          type: cur.type,
          tagIds: cur.tagIds,
          hasOpen: cur.hasOpen,
          cursor,
          limit: PAGE_LIMIT,
        }),
      isCurrent: () => route().name === "places",
      errorText,
      onCity: (cityId) => {
        placesCity = cityId;
      },
      onComplete: reconcilePlaceSelection,
    });
  }

  function placesFilterState(): PlaceFilterState {
    return placesStore.filterState(placeSearchOptions);
  }

  function clearPlacesSearchTimer(): void {
    placesStore.clearSearchTimer();
  }

  function applyPlaceFilters(patch: Partial<PlaceFilterState>): void {
    placesStore.applyFilters(patch, placeSearchOptions);
  }

  function commitPlacesSearch(raw: string): void {
    placesStore.commitSearch(raw, placeSearchOptions);
  }

  function changePlacesSearch(value: string): void {
    placesStore.changeSearch(value, placeSearchOptions);
  }

  function clearPlacesSearch(): void {
    placesStore.clearSearch(placeSearchOptions);
  }

  function clearPlaceFilters(): void {
    placesStore.clearFilters(placeSearchOptions);
  }

  function pressPlaceType(value: string): void {
    const current = placesFilterState();
    const next = current.type === value ? null : isPlaceFilterType(value) ? value : null;
    if (next !== null) pulseTypeChip();
    applyPlaceFilters({ type: next });
  }

  function togglePlacesOpenOnly(): void {
    applyPlaceFilters({ hasOpen: !placesFilterState().hasOpen });
  }

  function addPlaceTag(id: string): void {
    const current = placesFilterState();
    if (current.tagIds.includes(id)) return;
    applyPlaceFilters({ tagIds: [...current.tagIds, id] });
  }

  function removePlaceTag(id: string): void {
    const current = placesFilterState();
    applyPlaceFilters({ tagIds: current.tagIds.filter((value) => value !== id) });
  }

  function openPlaceTagSheet(): void {
    placesTagSheetDraft.set([...placesFilterState().tagIds]);
    placesTagSheetOpen.set(true);
  }

  function closePlaceTagSheet(): void {
    placesTagSheetOpen.set(false);
    placesTagSheetDraft.set([]);
  }

  function togglePlaceTagSheetDraft(id: string): void {
    placesStore.toggleTagDraft(id);
  }

  function confirmPlaceTagSheet(): void {
    const draft = [...placesTagSheetDraft()];
    closePlaceTagSheet();
    applyPlaceFilters({ tagIds: draft });
  }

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
      if (!placesLoadingMore()) void loadPlaces(false);
    } else {
      setPlaceSelection(placesItems()[0]?.id ?? null, "replace");
    }
  }

  function selectPlace(id: string): void {
    actionError.set(null);
    notice.set(null);
    setPlaceSelection(id, "push");
  }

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

  function loadMembers(id: string): Promise<void> {
    return discoverStore.loadMembers(id, {
      getMembers: getActivityMembers,
      isCurrent: activityShown,
      errorText,
    });
  }

  async function loadActivity(id: string): Promise<void> {
    memberTipId.set(null);
    await discoverStore.loadDetail({
      id,
      isCurrent: () => activityShown(id),
      getClient: localClientForSession,
      cache: activityCache,
      loadMembers,
      loadWithLocal: (client, activityId, view) => loadActivityWithLocal(client, activityId, view),
    });
  }

  async function refreshAfterAction(id: string): Promise<void> {
    await loadActivity(id);
    if (route().name === "discover") void loadDiscover(true);
  }

  function runDiscoverAction(
    kind: string,
    run: () => Promise<ActivityDetail | void>,
    onSuccess?: (updated: ActivityDetail | void) => Promise<void> | void,
  ): Promise<void> {
    return discoverStore.runAction({
      kind,
      run,
      isCurrent: activityShown,
      errorText,
      isUnauthenticated: (error) => error instanceof ApiError && error.code === "unauthenticated",
      onUnauthenticated: (id) => {
        navigate({
          name: "login",
          next: `/activities/${encodeURIComponent(id)}`,
          mode: "sign-in",
        });
      },
      shouldRefresh: (error) => error instanceof ApiError && REFRESH_ACTION_CODES.has(error.code),
      refresh: refreshAfterAction,
      onUpdated: (updated) => {
        activityCache[updated.id] = updated;
      },
      onSuccess,
    });
  }

  function join(): Promise<void> {
    const currentDetail = detail();
    if (currentDetail === null) return Promise.resolve();
    return runDiscoverAction(
      "join",
      () => joinActivity(currentDetail.id, currentDetail.plan_revision),
      (updated) => {
        if (updated?.viewer?.can_view_members === true) void loadMembers(updated.id);
        if (route().name === "discover") void loadDiscover(true);
      },
    );
  }

  function leave(): Promise<void> {
    const currentDetail = detail();
    if (currentDetail === null) return Promise.resolve();
    const id = currentDetail.id;
    confirmDialog.set(null);
    return runDiscoverAction(
      "leave",
      () => leaveActivity(id),
      async (updated) => {
        await removeActivityConversationsLocally(id);
        notice.set("已退出活动");
        if (updated?.viewer?.can_view_members === true) void loadMembers(id);
        else {
          members.set([]);
          membersError.set(null);
          membersLoading.set(false);
        }
        if (route().name === "discover") void loadDiscover(true);
      },
    );
  }

  function confirm(): Promise<void> {
    const currentDetail = detail();
    if (currentDetail === null) return Promise.resolve();
    confirmDialog.set(null);
    return runDiscoverAction(
      "confirm",
      () => confirmActivity(currentDetail.id, currentDetail.plan_revision),
      (updated) => {
        notice.set("已确认成行，停止招募");
        if (updated?.viewer?.can_view_members === true) void loadMembers(updated.id);
        if (route().name === "discover") void loadDiscover(true);
      },
    );
  }

  function cancelActivityAction(): Promise<void> {
    const currentDetail = detail();
    if (currentDetail === null) return Promise.resolve();
    confirmDialog.set(null);
    return runDiscoverAction(
      "cancel",
      () => cancelActivity(currentDetail.id),
      (updated) => {
        notice.set("活动已取消");
        if (updated?.viewer?.can_view_members === true) void loadMembers(updated.id);
        if (route().name === "discover") void loadDiscover(true);
      },
    );
  }

  function removeMember(userId: string, nickname: string): Promise<void> {
    const currentDetail = detail();
    if (currentDetail === null) return Promise.resolve();
    const id = currentDetail.id;
    confirmDialog.set(null);
    return runDiscoverAction(
      "remove",
      async () => {
        await removeActivityMember(id, userId);
        return getActivity(id);
      },
      (updated) => {
        notice.set(`已将${nickname}移出活动`);
        if (updated?.viewer?.can_view_members === true) void loadMembers(id);
        if (route().name === "discover") void loadDiscover(true);
      },
    );
  }

  function openConfirm(dialog: ConfirmDialog): void {
    if (busy()) return;
    actionError.set(null);
    notice.set(null);
    confirmDialog.set(dialog);
  }

  function runConfirmDialog(): void {
    const dialog = confirmDialog();
    if (dialog === null || busy()) return;
    if (dialog.kind === "leave") void leave();
    else if (dialog.kind === "confirm") void confirm();
    else if (dialog.kind === "cancel") void cancelActivityAction();
    else if (dialog.kind === "signout" || dialog.kind === "signout_unsent") {
      void signOutAccount();
    } else if (dialog.kind === "discard_profile") discardProfileEdit();
    else void removeMember(dialog.userId, dialog.nickname);
  }

  function confirmTitle(): string {
    const dialog = confirmDialog();
    if (dialog === null) return "";
    if (dialog.kind === "leave") return ACTION_COPY.leaveTitle;
    if (dialog.kind === "confirm") return ACTION_COPY.confirmTitle;
    if (dialog.kind === "cancel") return ACTION_COPY.cancelTitle;
    if (dialog.kind === "signout") return ME_COPY.signOutTitle;
    if (dialog.kind === "signout_unsent") return "还有消息没发出去";
    if (dialog.kind === "discard_profile") return ME_COPY.discardTitle;
    return actionCopy(ACTION_COPY.removeTitle, { nickname: dialog.nickname });
  }

  function confirmBody(): string {
    const dialog = confirmDialog();
    if (dialog === null) return "";
    if (dialog.kind === "leave") return ACTION_COPY.leaveBody;
    if (dialog.kind === "confirm") return ACTION_COPY.confirmBody;
    if (dialog.kind === "cancel") return ACTION_COPY.cancelBody;
    if (dialog.kind === "signout") return ME_COPY.signOutBody;
    if (dialog.kind === "signout_unsent") {
      return `还有 ${dialog.count} 条消息正在排队发送，现在退出登录会一并清空，确定要退吗？`;
    }
    if (dialog.kind === "discard_profile") {
      const avatarChanged = profileAvatarDirty();
      const textChanged = profileTextDirty();
      if (avatarChanged && textChanged) return ME_COPY.discardAvatarAndTextBody;
      if (avatarChanged) return ME_COPY.discardAvatarBody;
      return ME_COPY.discardBody;
    }
    return ACTION_COPY.removeBody;
  }

  function confirmActionLabel(): string {
    const dialog = confirmDialog();
    if (dialog === null) return "";
    if (dialog.kind === "leave") return ACTION_COPY.leaveConfirm;
    if (dialog.kind === "confirm") return ACTION_COPY.confirmAction;
    if (dialog.kind === "cancel") return ACTION_COPY.cancelAction;
    if (dialog.kind === "signout") return ME_COPY.signOutConfirm;
    if (dialog.kind === "signout_unsent") return "仍要退出";
    if (dialog.kind === "discard_profile") return ME_COPY.discardConfirm;
    return ACTION_COPY.removeAction;
  }

  function confirmCancelLabel(): string {
    const dialog = confirmDialog();
    if (dialog === null) return "";
    if (dialog.kind === "leave") return ACTION_COPY.leaveCancel;
    if (dialog.kind === "confirm") return ACTION_COPY.confirmCancel;
    if (dialog.kind === "cancel") return ACTION_COPY.cancelCancel;
    if (dialog.kind === "signout" || dialog.kind === "signout_unsent") {
      return ME_COPY.signOutCancel;
    }
    if (dialog.kind === "discard_profile") return ME_COPY.discardCancel;
    return ACTION_COPY.removeCancel;
  }

  function shareUrl(): string {
    const currentDetail = detail();
    return currentDetail ? activityShareUrl(currentDetail.id) : "";
  }

  function openShare(): void {
    navigationStore.openShare();
  }

  async function copyShareLink(): Promise<void> {
    const url = shareUrl();
    if (url.length === 0) return;
    try {
      const outcome = await Clipboard.writeText(url);
      if (outcome === "failed") {
        shareError.set(ACTION_COPY.shareCopyFailed);
        return;
      }
      shareError.set(null);
      shareOpen.set(false);
      notice.set(ACTION_COPY.shareCopied);
    } catch {
      shareError.set(ACTION_COPY.shareCopyFailed);
    }
  }

  function canSystemShare(): boolean {
    const nav = (globalThis as unknown as { navigator?: { share?: unknown } }).navigator;
    return nav !== undefined && typeof nav.share === "function";
  }

  async function shareSystem(): Promise<void> {
    const url = shareUrl();
    const currentDetail = detail();
    if (url.length === 0 || currentDetail === null) return;
    const nav = (
      globalThis as unknown as {
        navigator?: { share?: (data: { title: string; url: string }) => Promise<void> };
      }
    ).navigator;
    if (!nav || typeof nav.share !== "function") {
      shareError.set(ACTION_COPY.shareSystemFailed);
      return;
    }
    try {
      await nav.share({ title: currentDetail.title, url });
      shareError.set(null);
      shareOpen.set(false);
      notice.set(ACTION_COPY.shareShared);
    } catch (error) {
      const name = (error as { name?: string } | null)?.name;
      if (name === "AbortError") return;
      shareError.set(ACTION_COPY.shareSystemFailed);
    }
  }

  // ---- Place share + poster preview (#63) --------------------------------

  function posterEntryVisible(): boolean {
    const current = detail();
    return current !== null && canPosterActivity(current);
  }

  function placeShareUrlValue(): string {
    const place = placeDetail();
    return place !== null ? placeShareUrl(place.id) : "";
  }

  function openPlaceShare(): void {
    navigationStore.openPlaceShare();
  }

  async function copyPlaceLink(): Promise<void> {
    const url = placeShareUrlValue();
    if (url.length === 0) return;
    try {
      const outcome = await Clipboard.writeText(url);
      if (outcome === "failed") {
        placeShareError.set(POSTER_COPY.placeShareCopyFailed);
        return;
      }
      placeShareError.set(null);
      placeShareOpen.set(false);
      notice.set(POSTER_COPY.placeShareCopied);
    } catch {
      placeShareError.set(POSTER_COPY.placeShareCopyFailed);
    }
  }

  async function sharePlaceSystem(): Promise<void> {
    const url = placeShareUrlValue();
    const place = placeDetail();
    if (url.length === 0 || place === null) return;
    const nav = (
      globalThis as unknown as {
        navigator?: { share?: (data: { title: string; url: string }) => Promise<void> };
      }
    ).navigator;
    if (!nav || typeof nav.share !== "function") {
      placeShareError.set(ACTION_COPY.shareSystemFailed);
      return;
    }
    try {
      await nav.share({ title: place.name, url });
      placeShareError.set(null);
      placeShareOpen.set(false);
      notice.set(ACTION_COPY.shareShared);
    } catch (error) {
      const name = (error as { name?: string } | null)?.name;
      if (name === "AbortError") return;
      placeShareError.set(ACTION_COPY.shareSystemFailed);
    }
  }

  function closePoster(): void {
    navigationStore.closePoster();
    posterModel = null;
  }

  async function generatePoster(model: PosterModel): Promise<void> {
    const generation = navigationStore.beginPoster();
    posterModel = model;
    const result = await renderPoster(model);
    if (!navigationStore.isCurrentPosterGeneration(generation)) return;
    if (result.ok) {
      navigationStore.setPosterState(generation, {
        kind: "ready",
        artifact: result.artifact,
        title: model.title,
      });
    } else {
      navigationStore.setPosterState(generation, { kind: "error", message: result.message });
    }
  }

  function retryPoster(): void {
    if (posterModel !== null) void generatePoster(posterModel);
  }

  function openActivityPoster(): void {
    const current = detail();
    if (current === null || !canPosterActivity(current)) return;
    shareOpen.set(false);
    void generatePoster(buildActivityPoster(current, { cityName: cityName() }));
  }

  function openPlacePoster(): void {
    const place = placeDetail();
    if (place === null) return;
    placeShareOpen.set(false);
    void generatePoster(buildPlacePoster(place, { cityName: cityName() }));
  }

  async function runPosterAction(kind: "save" | "share" | "copy"): Promise<void> {
    const state = posterState();
    if (state.kind !== "ready") return;
    const artifact: PosterArtifact = state.artifact;
    const exportHost = platformHost.posterExport;
    const outcome =
      kind === "save"
        ? await posterSave(artifact, exportHost)
        : kind === "share"
          ? await posterShare(artifact, state.title, exportHost)
          : await posterCopy(artifact, exportHost);
    if (outcome.ok) {
      const fallback =
        kind === "save"
          ? POSTER_COPY.saved
          : kind === "share"
            ? POSTER_COPY.shared
            : POSTER_COPY.copied;
      posterStatus.set(outcome.message ?? fallback);
    } else {
      posterStatus.set(outcome.message);
    }
  }

  // ---- Publish & edit (H01–H05, H09–H12) --------------------------------

  // ---- My trips (J01–J04) -----------------------------------------------

  async function loadTrips(reset: boolean): Promise<void> {
    await tripsStore.load({
      reset,
      getClient: localClientForSession,
      pageLimit: PAGE_LIMIT,
      isCurrent: () => route().name === "trips",
      onUnauthenticated: () => {
        session.set(null);
        meStore.clearProfile();
        tripsStore.reset();
      },
    });
  }

  function setTripsWhen(when: "upcoming" | "past"): void {
    if (tripsWhen() === when) return;
    tripsWhen.set(when);
    void loadTrips(true);
  }

  function setTripsRole(role: "joined" | "hosted" | null): void {
    if (tripsRole() === role) return;
    tripsRole.set(role);
    void loadTrips(true);
  }

  // ---- Me / profile (S06/S07, contract §1) ------------------------------

  function meAppearance(profile: Me): AppearancePreference | null {
    const raw = profile.appearance as unknown;
    if (raw === undefined || raw === null) return null;
    return normalizeAppearance(raw);
  }

  /** Account wins: adopt the server appearance into memory and the cache. */
  function adoptServerAppearance(profile: Me): void {
    const next = meAppearance(profile);
    if (next === null) return;
    appearanceAccountSeen = true;
    if (!sameAppearance(appearancePref(), next)) appearancePref.set(next);
    persistCachedAppearance(next, platformHost.storage ?? undefined);
  }

  function syncAccountAppearance(userId: string): Promise<void> {
    return meStore.syncAppearance({
      userId,
      currentUserId: () => session()?.id ?? null,
      getProfile: getMe,
      getAppearance: meAppearance,
      currentAppearance: appearancePref,
      isSameAppearance: (current, next) =>
        sameAppearance(current as AppearancePreference, next as AppearancePreference),
      applyAppearance: (next) => {
        const appearance = next as AppearancePreference;
        appearanceAccountSeen = true;
        if (!sameAppearance(appearancePref(), appearance)) appearancePref.set(appearance);
      },
      persistAppearance: (next) =>
        persistCachedAppearance(next as AppearancePreference, platformHost.storage ?? undefined),
    });
  }

  function setAppearancePatch(patch: Partial<AppearancePreference>): void {
    const current = appearancePref();
    const next = normalizeAppearance({ ...current, ...patch });
    if (sameAppearance(current, next)) return;
    appearanceLocalTouched = true;
    appearancePref.set(next);
    persistCachedAppearance(next, platformHost.storage ?? undefined);
    appearanceSyncError.set(null);
    const userId = session()?.id ?? null;
    if (userId === null) return;
    const seq = ++appearancePatchSeq;
    void (async () => {
      try {
        const profile = await patchMe({ appearance: next });
        if (seq !== appearancePatchSeq || session()?.id !== userId) return;
        const adopted = meAppearance(profile) ?? next;
        appearanceAccountSeen = true;
        if (!sameAppearance(appearancePref(), adopted)) appearancePref.set(adopted);
        persistCachedAppearance(adopted);
        appearanceSyncError.set(null);
      } catch (error) {
        if (seq !== appearancePatchSeq || session()?.id !== userId) return;
        appearanceSyncError.set(errorText(error));
      }
    })();
  }

  function setFestiveDecorations(enabled: boolean): void {
    setAppearancePatch({ festive_decorations: enabled });
  }

  function setThemePreference(theme: AppearanceThemeId): void {
    setAppearancePatch({ theme });
  }

  function setModePreference(mode: AppearanceMode): void {
    setAppearancePatch({ mode });
  }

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
    await meStore.load({
      getProfile: getMe,
      isCurrent: () => route().name === "me" && session() !== null,
      errorText,
      isUnauthenticated: (error) => error instanceof ApiError && error.code === "unauthenticated",
      onUnauthenticated: () => {
        session.set(null);
        meStore.clearProfile();
      },
      onLoaded: applyMe,
    });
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

  function profileSaveDisabled(): boolean {
    return !profileDirty() || profileSaving() || profileAvatarPicking();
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

  function profileAvatarPreview(): string | null {
    const draft = profileAvatarFile();
    if (draft !== null) return draft.previewUrl;
    const seed = profileAvatarGeneratedSeed();
    if (seed !== null) return defaultAvatarUrl(apiOrigin(), seed);
    if (profileAvatarRemoved()) return null;
    return me()?.avatar_url ?? null;
  }

  function profileAvatarResetVisible(): boolean {
    if (profileAvatarFile() !== null || profileAvatarGeneratedSeed() !== null) return true;
    if (profileAvatarRemoved()) return false;
    return (me()?.avatar_url ?? null) !== null;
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
    return meStore.saveProfile({
      getProfile: me,
      uploadAvatar,
      saveGeneratedAvatar,
      deleteAvatar: deleteMyAvatar,
      patchProfile: (input) => patchMe(input),
      onProfile: applyMe,
      isUnauthenticated: (error) => error instanceof ApiError && error.code === "unauthenticated",
      onUnauthenticated: () => {
        session.set(null);
        me.set(null);
      },
      errorText,
      avatarErrorText: (error) => {
        if (!(error instanceof ApiError)) return null;
        if (error.code === "payload_too_large") return ME_COPY.avatarTooLarge;
        if (error.code === "validation_failed") return ME_COPY.avatarDecodeFailed;
        return null;
      },
      savedText: ME_COPY.saved,
    });
  }

  function resetEmailVerification(): void {
    meStore.resetVerification();
  }

  function emailNoteText(): string {
    const feedback = emailFeedback();
    if (feedback === "sent") return ME_COPY.verificationSent;
    if (feedback === "rate_limited") return ME_COPY.verificationRateLimited;
    if (feedback === "failed") return ME_COPY.verificationFailed;
    return ME_COPY.unverifiedNote;
  }

  function emailNoteIsError(): boolean {
    const feedback = emailFeedback();
    return feedback === "rate_limited" || feedback === "failed";
  }

  function verificationLinkDisabled(): boolean {
    return verificationSending() || verificationCooldown() > 0;
  }

  function verificationLinkLabel(): string {
    if (verificationSending()) return ME_COPY.verificationSending;
    const seconds = verificationCooldown();
    if (seconds > 0) return ME_COPY.verificationCooldown(seconds);
    return verificationSent() ? ME_COPY.resendVerification : ME_COPY.sendVerification;
  }

  function sendEmailVerification(): Promise<void> {
    const emailValue = me()?.email ?? session()?.email ?? null;
    if (emailValue === null || emailValue.length === 0) return Promise.resolve();
    return meStore.sendVerification({
      send: () =>
        runtime !== null ? runtime.sendVerificationEmail() : sendVerificationEmail(emailValue),
      isAlreadyVerified: isEmailAlreadyVerifiedError,
      reloadProfile: getMe,
      onProfile: applyMe,
      isRateLimited: (error) => {
        if (!(error instanceof ApiError)) return null;
        if (error.status !== 429 && error.code !== "rate_limited") return null;
        return error.retryAfter ?? 0;
      },
    });
  }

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
      tripsItems.set([]);
      tripsCursor.set(null);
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
      else void loadPlaces(true);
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
    posterModel = null;
    confirmDialog.set(null);
    cityDialogOpen.set(false);
    locationDialogOpen.set(false);
    tagSheetOpen.set(false);
    tagSheetDraft.set([]);
    clearPlacesSearchTimer();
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
      tripsWhen.set("upcoming");
      tripsRole.set(null);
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
  const narrowPanActivation = narrowGestureController.panActivation;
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
    tripsItems.set([]);
    tripsCursor.set(null);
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
        void loadDiscover(true);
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
    if (cur.name === "trips") untracked(() => void loadTrips(true));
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

  // launch; a local toggle or the account copy loaded meanwhile wins.
  effect(() => {
    let cancelled = false;
    void loadStoredAppearance().then((stored) => {
      if (cancelled || stored === null) return;
      if (appearanceLocalTouched || appearanceAccountSeen) return;
      if (!sameAppearance(appearancePref(), stored)) appearancePref.set(stored);
    });
    return () => {
      cancelled = true;
    };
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
      const delay = appearanceTimerDelay(now);
      if (delay === null) return;
      timer = setTimeout(() => {
        if (disposed) return;
        const current = clockNow();
        appearanceNow.set(current);
        arm(current);
      }, delay);
    };

    const current = clockNow();
    const stored = untracked(appearanceNow);
    if (current > stored) appearanceNow.set(current);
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

  function discoverFilterState(): { type: string | null; tagIds: string[] } {
    const cur = route();
    return cur.name === "discover"
      ? { type: cur.type, tagIds: cur.tagIds }
      : { type: null, tagIds: [] };
  }

  function applyDiscoverFilters(type: string | null, tagIds: string[]): void {
    const base = route();
    if (base.name !== "discover") return;
    navigate({
      name: "discover",
      cityId: base.cityId ?? cities()[0]?.id ?? null,
      type,
      tagIds,
    });
  }

  function openTagSheet(): void {
    const current = discoverFilterState();
    tagSheetDraft.set([...current.tagIds]);
    tagSheetOpen.set(true);
  }

  function closeTagSheet(): void {
    tagSheetOpen.set(false);
    tagSheetDraft.set([]);
  }

  function toggleTagSheetDraft(id: string): void {
    tagSheetDraft.set(toggleDiscoverTagId(tagSheetDraft(), id));
  }

  function confirmTagSheet(): void {
    const current = discoverFilterState();
    const draft = [...tagSheetDraft()];
    closeTagSheet();
    applyDiscoverFilters(current.type, draft);
  }

  function pulseTypeChip(): void {
    if (reduceMotion()) return;
    void typePulse.stop();
    typePulse.set(1.07);
    void typePulse.timing(1, { duration: 160, easing: Easing.out(Easing.cubic) });
  }

  function pressDiscoverType(value: string): void {
    const current = discoverFilterState();
    const next = current.type === value ? null : value;
    if (next !== null) pulseTypeChip();
    applyDiscoverFilters(next, current.tagIds);
  }

  function addDiscoverTag(id: string): void {
    const current = discoverFilterState();
    if (current.tagIds.includes(id)) return;
    applyDiscoverFilters(current.type, [...current.tagIds, id]);
  }

  function removeDiscoverTag(id: string): void {
    const current = discoverFilterState();
    applyDiscoverFilters(
      current.type,
      current.tagIds.filter((value) => value !== id),
    );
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
          when={tripsWhen}
          items={tripsItems}
          role={tripsRole}
          loading={tripsLoading}
          loadingMore={tripsLoadingMore}
          cursor={tripsCursor}
          error={tripsError}
          decorations={() => appearanceResolved().decorations}
          onSetWhen={setTripsWhen}
          onSetRole={setTripsRole}
          onRetry={() => {
            void loadTrips(true);
          }}
          onLoadMore={() => {
            void loadTrips(false);
          }}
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
    me,
    meLoading,
    meError,
    session,
    narrow,
    profileEditing,
    profileSaving,
    profileError,
    profileAvatarPicking,
    profileAvatarGeneratedSeed,
    profileDraftNickname,
    profileDraftBio,
    emailNoteIsError,
    emailNoteText,
    verificationLinkDisabled,
    verificationLinkLabel,
    accountNickname,
    accountInitial,
    cityName,
    profileAvatarPreview,
    profileAvatarResetVisible,
    profileSaveDisabled,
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
      discoverFilterState,
      discoverItems,
      tagSheetOpen,
      tagSheetDraft,
      onCloseTagSheet: closeTagSheet,
      onToggleTagSheetDraft: toggleTagSheetDraft,
      onConfirmTagSheet: confirmTagSheet,
    },
    places: {
      placesTagSheetOpen,
      placesTagSheetDraft,
      onClosePlaceTagSheet: closePlaceTagSheet,
      onTogglePlaceTagSheetDraft: togglePlaceTagSheetDraft,
      onConfirmPlaceTagSheet: confirmPlaceTagSheet,
    },
    activity: {
      locationDialogOpen,
      locationDraft,
      publishLocations,
      publishLocationsLoading,
      publishLocationsError,
      onApplyLocationPicker: applyLocationPicker,
      confirmDialog,
      confirmTitle,
      confirmBody,
      confirmActionLabel,
      confirmCancelLabel,
      onRunConfirmDialog: runConfirmDialog,
    },
    sharing: {
      shareOpen,
      shareUrl,
      shareError,
      canSystemShare,
      posterEntryVisible,
      onCopyShareLink: copyShareLink,
      onShareSystem: shareSystem,
      onOpenActivityPoster: openActivityPoster,
      placeShareOpen,
      placeShareUrlValue,
      placeShareError,
      onCopyPlaceLink: copyPlaceLink,
      onSharePlaceSystem: sharePlaceSystem,
      onOpenPlacePoster: openPlacePoster,
      posterOpen,
      posterState,
      posterStatus,
      posterExportHost: platformHost.posterExport,
      onRunPosterAction: runPosterAction,
      onRetryPoster: retryPoster,
      onClosePoster: closePoster,
    },
    messaging: {
      conversation,
      announcementEditorOpen,
      withdrawDialogOpen,
      announcementDraft,
      announcementBusy,
      announcementError,
      onCloseAnnouncementEditor: closeAnnouncementEditor,
      onSaveAnnouncement: saveAnnouncement,
      onAskWithdrawAnnouncement: askWithdrawAnnouncement,
      onConfirmWithdrawAnnouncement: confirmWithdrawAnnouncement,
    },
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
    notices: {
      notices,
      noticesFilter,
      noticesUnreadCount,
      noticesReadAllDone,
      noticesLoading,
      noticesError,
      noticesCursor,
      noticesLoadingMore,
      noticeDetail,
      noticeActivity,
      noticeLoading,
      noticeError,
      readAllNotices,
      loadNotices,
      markNoticeReadById,
    },
    discover: {
      discoverItems,
      discoverCursor,
      discoverLoading,
      discoverLoadingMore,
      discoverError,
      selectedActivityId,
      discoverFilterState,
      loadDiscover,
      selectActivity,
      applyDiscoverFilters,
      pressDiscoverType,
      addDiscoverTag,
      removeDiscoverTag,
      openTagSheet,
    },
    places: {
      placesItems,
      placesCursor,
      placesLoading,
      placesLoadingMore,
      placesError,
      placesFilterState,
      desktopPlaces,
      selectedPlaceId,
      placesSearchFocused,
      placesSearchInput,
      changePlacesSearch,
      commitPlacesSearch,
      clearPlacesSearch,
      pressPlaceType,
      togglePlacesOpenOnly,
      clearPlaceFilters,
      addPlaceTag,
      removePlaceTag,
      openPlaceTagSheet,
      loadPlaces,
      selectPlace,
      placeDetail,
      placeLoading,
      placeError,
      placeActivities,
      placeActivitiesCursor,
      placeActivitiesLoading,
      placeActivitiesError,
      loadPlace,
      loadPlaceActivities,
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
      loadMembers,
      openShare,
      join,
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
    identity: { session, me },
    layout: {
      networkOnline,
      profileEditing,
      profileNotice,
      narrowPanActivation,
      narrowSwipeHandlers,
      dragX,
      selectedTab,
      pressTab,
      unread,
    },
    appearance: {
      appearanceResolved,
      effectiveScheme,
      appearancePref,
      onSetFestiveDecorations: setFestiveDecorations,
    },
    slots: {
      pageContent: () => pageContent(pageContentProps),
      renderDialogs: () => renderDialogs(dialogsProps),
      profileEditPage: () => profileEditPage(meScreenProps),
    },
    guest: {
      guestCityName,
      guestPlaces,
      guestPlacesLoading,
      guestPlacesError,
      guestActivities,
      guestActivitiesLoading,
      guestActivitiesError,
      guestDrawnPlace,
      guestDrawnK,
      guestDrawTick,
      guestExpandedActivities,
      guestExpandedPlaces,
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
        <View
          testID="login-swipe-surface"
          class="flex-1 overflow-hidden"
          panActivation={narrowPanActivation()}
          {...narrowSwipeHandlers}
        >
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
