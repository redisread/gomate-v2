/**
 * GoMate shared UI — navigation shell, discovery, places, activities,
 * authentication, messaging, profile and platform-specific flows.
 */

import {
  Clipboard,
  computed,
  createAnimatedValue,
  Easing,
  host,
  lifecycle,
  network,
  platform,
  reduceMotion,
  signal,
  untracked,
  UrlScheme,
  windowSize,
} from "nsh";
import { ApiError } from "@gomate/api-client";
import { getActivity, getMe, listLocations, patchActivity, patchMe, publishActivity } from "./api";
import { cityDisplayName } from "./format";
import { EDIT_COPY, errorMessage } from "./messages";
import { renderAppView } from "./app-view";
import {
  normalizeAppearance,
  persistCachedAppearance,
  sameAppearance,
  type AppearancePreference,
} from "./appearance";
import { setAppRuntime, type AppRuntime } from "./runtime";
import { installAppLifecycle } from "./app-lifecycle";
import { createAppAccountCoordinator } from "./app-account-coordinator";
import { createAppRoutingCoordinator } from "./app-routing";
import { createAppContentCoordinator } from "./app-content-coordinator";
import { createPlatformHost, type PlatformHost, type PlatformOs } from "./platform";
import { type LocalStoreHost } from "./local-store";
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
import {
  clearUserPreferences,
  getPreference,
  PREFERENCE_KEYS,
  setPreference,
  type PreferenceStorage,
} from "./preferences";
import { DEFAULT_ROUTE, parseRoute, routeToPath, type Route, type RouteInput } from "./routes";
import type { ActivityDetail, Me } from "./types";

const WIDE_BREAKPOINT = 900;
const PAGE_LIMIT = 20;
/** Debounce before a typed place search is sent (#65). */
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

function writeAddress(path: string, history: "push" | "replace"): void {
  try {
    UrlScheme.setUrl(path, { history });
  } catch {
    // Some hosts have no address bar. The route remains authoritative.
  }
}

/** Identity pages that only exist on the Web site; native hosts never render them. */
function isWebOnlyIdentityRoute(route: Route): boolean {
  return route.name === "verify_email" || route.name === "reset_password";
}

/** Identity routes: Web-only pages plus `/login` (rendered in-app on native). */
function isIdentityRoute(route: Route): boolean {
  return route.name === "login" || isWebOnlyIdentityRoute(route);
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

  function pulseTypeChip(): void {
    if (reduceMotion()) return;
    void typePulse.stop();
    typePulse.set(1.07);
    void typePulse.timing(1, { duration: 160, easing: Easing.out(Easing.cubic) });
  }

  // Activity detail (A02/A03, and the wide discover detail pane) is owned by discover.
  const {
    detail,
    detailLoading: loading,
    detailError: loadError,
    members,
    membersLoading,
    membersError,
    busy,
    actionError,
    notice,
  } = discoverStore;
  const memberTipId = signal<string | null>(null);
  const activityCache: Record<string, ActivityDetail> = {};
  let accountCoordinator: ReturnType<typeof createAppAccountCoordinator> | null = null;

  // Places (P01/P02) and the guest home state live in one places domain store.
  const placesStore = createPlacesStore(start.name === "places" ? start.q : "");
  const {
    searchInput: placesSearchInput,
    searchFocused: placesSearchFocused,
    tagSheetOpen: placesTagSheetOpen,
    tagSheetDraft: placesTagSheetDraft,
    selectedPlaceId,
    detail: placeDetail,
  } = placesStore;

  let routingCoordinator: ReturnType<typeof createAppRoutingCoordinator> | null = null;
  const navigationStore = createNavigationStore({
    initialRoute: start,
    getBackContext: () => ({
      activityId: selectedActivityId(),
      placeId: selectedPlaceId(),
    }),
    canNavigate: (next) => runtime === null || !isWebOnlyIdentityRoute(next),
    writeUrl: writeAddress,
    onNavigate: (next, previous) => routingCoordinator?.applyRouteTransition(next, previous),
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
  const { locationDialogOpen, editId, startPublish, loadEdit } = activityFormStore;

  // A narrow native desktop window keeps the original landing page.
  const mobileGuest = () =>
    session() === null &&
    narrow() &&
    (platform.os === "web" || platform.os === "ios" || platform.os === "android");

  const desktopPlaces = () =>
    runtime === null && platform.os === "web" && !narrow() && session() !== null;
  // Search input and tag sheet state are owned by the places store.

  // Trips (J01–J04) own their list state, filters, and request ordering.
  const tripsStore = createTripsStore();
  // Me / profile (S06/S07, contract §1) owns profile drafts and verification.
  const meStore = createMeStore(readCityPreference(platformHost.storage ?? undefined));
  const { cityId: preferredCityId } = meStore;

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
    announcementEditorOpen,
    withdrawDialogOpen,
    refreshUnread,
    loadConversations,
    ensureConversationsForPane,
    loadConversation,
    loadNotices,
    loadNotice,
    loadAskHost,
    localClientForSession,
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

  const confirmStore = createConfirmStore({
    isBusy: () => busy(),
    profileTextDirty: () => meStore.profileTextDirty(),
    profileAvatarDirty: () => meStore.profileAvatarDirty(),
    actions: {
      leave: () => discoverStore.leaveCurrent(),
      confirm: () => discoverStore.confirmCurrent(),
      cancel: () => discoverStore.cancelCurrent(),
      removeMember: (userId, nickname) => discoverStore.removeCurrentMember(userId, nickname),
      signOut: () => accountCoordinator?.signOut() ?? Promise.resolve(),
      discardProfile: () => {
        accountCoordinator?.discardProfileEdit();
      },
    },
  });
  const { dialog: confirmDialog, open: openConfirm } = confirmStore;
  const account = createAppAccountCoordinator({
    me: meStore,
    appearance: appearanceStore,
    confirm: confirmStore,
    discover: discoverStore,
    messaging: messagingStore,
    trips: tripsStore,
    session,
    runtime,
    storage: platformHost.storage,
    route,
    navigate,
    clearPreferences: () => clearUserPreferences({ storage: platformHost.storage ?? undefined }),
    errorText,
  });
  accountCoordinator = account;
  const {
    applyMe,
    loadMe,
    openProfileEdit,
    requestCloseProfileEdit,
    pickProfileAvatar,
    resetProfileAvatar,
    rollProfileAvatar,
    saveProfile,
    sendEmailVerification,
    requestSignOut,
  } = account;

  // ---- Shell data -------------------------------------------------------

  function currentCityId(): string | null {
    const cur = route();
    if (isGuestHome()) {
      const routeCity = cur.name === "discover" ? cur.cityId : null;
      if (routeCity !== null && cities().some((city) => city.id === routeCity)) return routeCity;
      return cities()[0]?.id ?? routeCity;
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

  const isGuestHome = () =>
    route().name === "discover" && sessionReady() && session() === null && !mobileGuest();

  const content = createAppContentCoordinator({
    route,
    sessionReady,
    narrow,
    isGuestHome,
    publicPathForLogin: () => routingCoordinator?.publicPathForLogin() ?? "/",
    currentCityId,
    cities,
    citiesLoaded,
    preferredCityId,
    catalog,
    discover: discoverStore,
    places: placesStore,
    messaging: messagingStore,
    confirm: confirmStore,
    navigation: {
      selectedActivityId,
      selectedPlaceId,
      shareOpen,
      shareError,
      placeShareOpen,
      placeShareError,
    },
    activityCache,
    memberTipId,
    detailNotice: notice,
    actionError,
    desktopPlaces,
    pulseType: pulseTypeChip,
    navigate,
    writeAddress,
    errorText,
    isUnauthenticated: (error) => error instanceof ApiError && error.code === "unauthenticated",
    storage: platformHost.storage,
    sessionStorage: platformHost.sessionStorage,
    writeCityPreference: (cityId) => writeCityPreference(cityId, platformHost.storage ?? undefined),
    closePoster,
  });
  const {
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
    selectActivity,
    currentPlaceId,
    loadPlace,
    resetPlaceDetail,
    selectPlace,
    reconcilePlaceSelection,
    currentActivityId,
    loadActivity,
  } = content;

  // ---- Publish & edit (H01–H05, H09–H12) --------------------------------

  // ---- My trips (J01–J04) -----------------------------------------------

  // ---- Me / profile -----------------------------------------------------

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
      if (sameList && placesStore.error() === null) reconcilePlaceSelection();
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
    meStore.editing.set(false);
    account.resetProfileDraft();
    meStore.saveError.set(null);
    meStore.notice.set(null);
    account.resetEmailVerification();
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

  const routing = createAppRoutingCoordinator({
    route,
    navigation: navigationStore,
    runtime,
    platform: platform.os as PlatformOs,
    narrow,
    mobileGuest,
    session,
    currentCityId,
    isGuestHome,
    placesDesktop: desktopPlaces,
    placesSearchPending: placesStore.hasPendingSearch,
    placesSearchInput,
    trips: tripsStore,
    dragX,
    onRouteTransition: applyRouteTransition,
    onEnterRoute: enterRoute,
    onPlaceSelection: selectPlace,
    onActivitySelection: selectActivity,
    overlayOpen: () =>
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
      meStore.editing(),
  });
  routingCoordinator = routing;
  const { goBack, pressTab, publicPathForLogin, loginBackTarget, narrowSwipeHandlers } = routing;

  async function refreshNativeProfile(): Promise<void> {
    if (runtime === null || session() === null) return;
    try {
      const user = await runtime.getSession();
      if (user === null || session() === null) return;
      session.set(user);
      if (route().name !== "me") return;
      const profile = await getMe();
      if (route().name === "me" && session()?.id === user.id) applyMe(profile);
    } catch {
      // Keep the current state. A 401 already reset it through the runtime callback.
    }
  }

  installAppLifecycle({
    runtime,
    route,
    session,
    sessionReady,
    isIdentityRoute,
    isGuestHome,
    mobileGuest,
    networkOnline,
    clockNow,
    lifecycle: platformHost.lifecycle,
    catalog: catalogStore,
    discover: discoverStore,
    trips: tripsStore,
    me: meStore,
    appearance: appearanceStore,
    messaging: messagingStore,
    navigation: navigationStore,
    guest: {
      loadPlaces: loadGuestPlaces,
      loadActivities: loadGuestActivities,
    },
    start,
    parseRoute,
    routeToPath,
    placesLayout: desktopPlaces,
    actions: {
      navigate: (input: RouteInput, updateAddress?: boolean) => navigate(input, updateAddress),
      enterRoute,
      refreshNativeProfile,
      closePoster,
      loadSession,
      reconcilePlaceSelection,
    },
  });

  return renderAppView({
    route,
    sessionReady,
    isIdentityRoute,
    isGuestHome,
    narrow,
    mobileGuest,
    session,
    cityName,
    currentCityId,
    currentActivityId,
    currentPlaceId,
    accountNickname,
    accountInitial,
    activityCache,
    networkOnline,
    dragX,
    narrowSwipeHandlers,
    auth: {
      email,
      password,
      loginMode,
      loginBusy,
      loginError,
      loginSummary,
      verifyPhase,
      resetPhase,
      resetPasswordValue,
      resetConfirmValue,
      resetBusy,
      resetError,
      submitLogin,
      runVerifyEmail,
      submitResetPassword,
    },
    navigation: {
      navigate,
      goBack,
      loginBackTarget,
      publicPathForLogin,
      pressTab,
      goToLogin: () => navigate({ name: "login", next: "/", mode: "sign-in" }),
    },
    catalog: {
      tags,
      cities,
      citiesError,
      citiesLoaded,
      cityDialogOpen,
      cityDraft,
      applyCity,
    },
    appearance: {
      store: appearanceStore,
      typePulse,
      appearanceResolved,
      appearancePref,
      appearanceSyncError,
      setFestiveDecorations,
      setThemePreference,
      setModePreference,
      hasDecoration,
    },
    discover: {
      store: discoverStore,
      discoverRouteForBack,
      placesRouteForBack,
      memberTipId,
      loadActivity,
      loadMembers: (id) => discoverStore.loadMembersFor(id),
      openShare,
      join: () => discoverStore.joinCurrent(),
      openConfirm,
      openPlaceShare,
    },
    places: {
      store: placesStore,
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
    activityForm: activityFormStore,
    me: {
      store: meStore,
      profileEditing: meStore.editing,
      openProfileEdit,
      openCityDialog,
      requestSignOut,
      sendEmailVerification: () => void sendEmailVerification(),
      loadMe: () => void loadMe(),
      pickProfileAvatar: () => void pickProfileAvatar(),
      resetProfileAvatar,
      rollProfileAvatar,
      requestCloseProfileEdit,
      saveProfile: () => void saveProfile(),
    },
    messaging: messagingStore,
    confirm: confirmStore,
    navigationStore,
    sharing: sharingStore,
    posterExportHost: platformHost.posterExport,
    trips: tripsStore,
    guest: {
      store: placesStore,
      guestCityName,
      guestDrawnPlace,
      openGuestLogin,
      loadGuestPlaces,
      loadGuestActivities,
      drawGuestPlace,
    },
  });
}
