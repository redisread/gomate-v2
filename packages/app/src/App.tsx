/**
 * GoMate shared UI — Phase 1 Web:
 * R01 navigation shell (narrow bottom tabs / wide sidebar + split panes),
 * D01/D01W discover with D05 city switch, P01/P02 places, A02 activity detail
 * (anonymous / member / host), A03 share, S01/S02 login return, and the
 * join/leave/confirm/cancel/remove actions. The native sign-in pages
 * `/login?oauth_query` and `/consent` keep their Phase 0 behaviour
 * (docs/design-oauth-consent.md, contract §8).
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
  openUrl,
  PanResponder,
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
import type { GestureResponderEvent, PanActivation, TouchProps } from "nsh";
import { ApiError } from "@gomate/api-client";
import {
  activityShareUrl,
  apiOrigin,
  askHost,
  cancelActivity,
  confirmActivity,
  deleteMyAvatar,
  getActivity,
  getActivityMembers,
  getCities,
  getConversation,
  getLocation,
  getMe,
  getNotice,
  getPublicOAuthClient,
  getTags,
  getUnread,
  getWebSession,
  joinActivity,
  leaveActivity,
  listActivities,
  listConversations,
  listLocations,
  listMessages,
  listNotices,
  markAllNoticesRead,
  markConversationRead,
  markNoticeRead,
  patchActivity,
  patchMe,
  publishActivity,
  removeActivityMember,
  resetPasswordWithToken,
  saveGeneratedAvatar,
  sendMessage,
  sendVerificationEmail,
  signInWithEmail,
  signOutWeb,
  signUpWithEmail,
  submitOAuthConsent,
  unblockUser,
  updateConversationAnnouncement,
  uploadAvatar,
  verifyEmailToken,
  type PatchActivityInput,
  type WebSession,
} from "./api";
import { defaultAvatarUrl, randomAvatarSeed, sessionFromProfile } from "./avatar";
import {
  prepareAvatarImage,
  type AvatarImageIssue,
  type PreparedAvatarImage,
} from "./avatar-image";
import {
  buildActivityPatch,
  changedFieldLabels,
  draftFromActivity,
  emptyDraft,
  newRequestKey,
  validateActivityDraft,
  type ActivityDraft,
  type DraftError,
} from "./activity-form";
import {
  isPlaceFilterType,
  normalizePlaceSearchQuery,
  toggleDiscoverTagId,
  type PlaceFilterState,
} from "./place-filters";
import { cityDisplayName } from "./format";
import {
  ACTION_COPY,
  actionCopy,
  CONSENT_COPY,
  EDIT_COPY,
  errorMessage,
  ME_COPY,
  PHASE2_COPY,
  POSTER_COPY,
  PUBLISH_COPY,
} from "./messages";
import {
  classifyConsentError,
  isAllowedCallbackUrl,
  isAllowedRedirectUri,
  isOAuthQueryExpired,
  parseOAuthQuery,
  scopeCopy,
  type ConsentFailure,
} from "./oauth";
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
import { ConsentScreen, type ConsentView } from "./screens/ConsentScreen";
import {
  renderDialogs,
  type ConfirmDialog,
  type DialogsScreenProps,
} from "./screens/DialogsScreen";
import { messagesListContent, type MessagesScreenProps } from "./screens/MessagesScreen";
import { meContent, profileEditPage, type MeScreenProps } from "./screens/MeScreen";
import {
  LoginScreen,
  ResetPasswordScreen,
  VerifyEmailScreen,
  type ResetPhase,
  type VerifyPhase,
} from "./screens/AuthScreens";
import {
  buildActivityPoster,
  buildPlacePoster,
  canPosterActivity,
  placeShareUrl,
  type PosterModel,
} from "./poster";
import { type PosterDialogState } from "./poster-dialog";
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
import {
  decideNarrowSwipe,
  GESTURE_TAB_ORDER,
  passesSwipeCommit,
  swipeDragOffset,
  type GestureTabKey,
} from "./narrow-gestures";
import { setAppRuntime, type AppRuntime } from "./runtime";
import { type LocalStoreClient, type LocalStoreHost, type OutboxItem } from "./local-store";
import {
  CatalogCache,
  loadActivityWithLocal,
  loadAskHostWithLocal,
  loadConversationWithLocal,
  loadConversationsWithLocal,
  loadMoreNoticesWithLocal,
  loadNoticeWithLocal,
  loadNoticesWithLocal,
  loadOlderMessagesWithLocal,
  loadTripsFlow,
  LocalLifecycle,
  refreshConversationQuietWithLocal,
  refreshConversationsFullWithLocal,
  refreshConversationsQuietWithLocal,
  refreshNoticesQuietWithLocal,
  reloadConversationWithLocal,
  type ConversationLocalView,
  type NoticesLocalView,
} from "./local-lifecycle";

export { PlaceCover, UserAvatar } from "./warm-ui";
import { GuestTabPrompt } from "./screens/GuestTabPrompt";
import { GUEST_PAGE_LIMIT, drawPlace, fetchAllPages, readRecent, writeRecent } from "./guest-home";
import { clearUserPreferences, getPreference, PREFERENCE_KEYS, setPreference } from "./preferences";
import {
  CITIES_CACHE_KEY,
  decodeCityCacheItem,
  decodeTagCacheItem,
  readLocalCache,
  TAGS_CACHE_KEY,
} from "./local-cache";
import {
  DEFAULT_ROUTE,
  normalizeRoute,
  parseRoute,
  routeToPath,
  type Route,
  type RouteInput,
} from "./routes";
import type {
  ActivityDetail,
  ActivityMember,
  ActivityPublic,
  City,
  Conversation,
  LocationPublic,
  Me,
  Message,
  Notice,
  Tag,
  Unread,
} from "./types";

const DEFAULT_APP_NAME = "GoMate 应用";
const WIDE_BREAKPOINT = 900;
const PAGE_LIMIT = 20;

/** Debounce before a typed place search is sent (#65). */
const PLACES_SEARCH_DEBOUNCE_MS = 300;

const FOREGROUND_POLL_MS = 20000;
const PROFILE_NOTICE_MS = 2500;
const CITY_PREF_KEY = PREFERENCE_KEYS.cityId;

function readCityPreference(): string | null {
  return getPreference(CITY_PREF_KEY);
}

function writeCityPreference(cityId: string): void {
  setPreference(CITY_PREF_KEY, cityId);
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

function failureOf(error: unknown): ConsentFailure {
  if (error instanceof ApiError) return classifyConsentError(error.code, error.status);
  return "generic";
}

/**
 * Hands a validated callback URL to the system. A new tab (`openUrl`) is the
 * normal path; when the browser blocks it (iOS ASWebAuthenticationSession, or
 * a first-time Safari consent page), the web host navigates the top-level
 * page so the system intercepts the app's custom scheme.
 */
async function deliverCallback(url: string): Promise<boolean> {
  try {
    if ((await openUrl(url)).opened) return true;
  } catch {
    // Fall through to top-level navigation on the web.
  }
  if (platform.os !== "web") return false;
  try {
    await host.call("navigate.top", { url });
    return true;
  } catch {
    return false;
  }
}

function errorText(error: unknown): string {
  return error instanceof ApiError ? errorMessage(error.code) : "网络异常，请稍后重试";
}

/** Identity pages that only exist on the Web site; native hosts never render them. */
function isWebOnlyIdentityRoute(route: Route): boolean {
  return (
    route.name === "consent" || route.name === "verify_email" || route.name === "reset_password"
  );
}

/** Identity routes: Web-only pages plus `/login` (rendered in-app on native). */
function isIdentityRoute(route: Route): boolean {
  return route.name === "login" || isWebOnlyIdentityRoute(route);
}

/** Maximum entries kept in the in-app back stack. */
const BACK_STACK_LIMIT = 30;

/** One place the user can return to with the in-app back link. */
type BackEntry = {
  route: Route;
  activityId: string | null;
  placeId: string | null;
};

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

/** `window.close()` is best effort in the Web sandbox; failure has no effect. */
function closeThisPage(): void {
  try {
    const scope = globalThis as unknown as {
      close?: () => void;
      window?: { close?: () => void };
    };
    if (typeof scope.window?.close === "function") scope.window.close();
    else if (typeof scope.close === "function") scope.close();
  } catch {
    // Nothing to close here (or the browser refused): the page stays as it is.
  }
}

export function GoMateApp(
  props: {
    initialRoute?: Route;
    runtime?: AppRuntime;
    now?: () => number;
    /** Platform local cache/send-queue storage; absent on Web until PR3. */
    localStore?: LocalStoreHost | null;
    /** Overrides platform connectivity for deterministic tests (defaults to `network().online`). */
    networkOnline?: () => boolean;
  } = {},
) {
  const runtime = props.runtime ?? null;
  const localStoreHost = props.localStore ?? null;
  const networkOnline = props.networkOnline ?? (() => network().online);
  setAppRuntime(runtime);
  const initial = props.initialRoute ?? initialRoute();
  // Native hosts render `/login` in place with the email + password form; the
  // Web-only identity pages (consent, email verification, password reset) are
  // never shown natively and fall back home.
  const start = runtime !== null && isWebOnlyIdentityRoute(initial) ? DEFAULT_ROUTE : initial;
  const route = signal<Route>(start);
  // In-app back stack for secondary pages. Deep links and browser history
  // changes clear it; tab roots reset it.
  const backStack = signal<BackEntry[]>([]);
  const narrow = computed(() => windowSize().width < WIDE_BREAKPOINT);
  // Narrow mobile gestures (#50): the follow offset of the swipe surface.
  const dragX = createAnimatedValue(0);

  // Appearance (task #58): cached preference, wall clock and resolved state.
  // A pure in-memory clock drives campaign boundaries (zero network); the
  // account copy from GET/PATCH /v1/me is authoritative when signed in.
  const clockNow = props.now ?? (() => Date.now());
  const appearancePref = signal<AppearancePreference>(readCachedAppearance());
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

  // Session and shell data.
  const session = signal<WebSession["user"] | null>(null);
  const sessionReady = signal(false);
  // A narrow native desktop window keeps the original landing page.
  const mobileGuest = () =>
    session() === null &&
    narrow() &&
    (platform.os === "web" || platform.os === "ios" || platform.os === "android");
  // Cities/tags hydrate synchronously from the local SWR cache so the first
  // frame can render offline; a background refresh runs once per page entry.
  const cachedCities = readLocalCache<City>(CITIES_CACHE_KEY, decodeCityCacheItem, {
    now: clockNow(),
  });
  const cities = signal<City[]>(cachedCities?.data ?? []);
  const citiesLoaded = signal(cachedCities !== null);
  const citiesError = signal<string | null>(null);
  const cachedTags = readLocalCache<Tag>(TAGS_CACHE_KEY, decodeTagCacheItem, {
    now: clockNow(),
  });
  const tags = signal<Tag[]>(cachedTags?.data ?? []);
  const tagsLoaded = signal(cachedTags !== null);
  const catalog = new CatalogCache({
    now: clockNow,
    cities,
    citiesLoaded,
    citiesError,
    tags,
    tagsLoaded,
    fetchCities: getCities,
    fetchTags: getTags,
    citiesFromCache: cachedCities !== null,
    tagsFromCache: cachedTags !== null,
  });

  // Discover (D01/D01W).
  const discoverItems = signal<ActivityPublic[]>([]);
  const discoverCursor = signal<string | null>(null);
  const discoverLoading = signal(false);
  const discoverLoadingMore = signal(false);
  const discoverError = signal<string | null>(null);
  const selectedActivityId = signal<string | null>(null);
  const tagSheetOpen = signal(false);
  const tagSheetDraft = signal<string[]>([]);
  const typePulse = createAnimatedValue(1);
  let discoverSeq = 0;

  // Activity detail (A02/A03, and the wide discover detail pane).
  const detail = signal<ActivityDetail | null>(null);
  const loading = signal(false);
  const loadError = signal<string | null>(null);
  const busy = signal(false);
  const pendingKind = signal<string | null>(null);
  const actionError = signal<string | null>(null);
  const notice = signal<string | null>(null);
  const members = signal<ActivityMember[]>([]);
  const membersLoading = signal(false);
  const membersError = signal<string | null>(null);
  const memberTipId = signal<string | null>(null);
  const confirmDialog = signal<ConfirmDialog | null>(null);
  const shareOpen = signal(false);
  const shareError = signal<string | null>(null);
  // Place share dialog + shared poster preview (#63).
  const placeShareOpen = signal(false);
  const placeShareError = signal<string | null>(null);
  const posterOpen = signal(false);
  const posterState = signal<PosterDialogState>({ kind: "loading" });
  const posterStatus = signal<string | null>(null);
  let posterSeq = 0;
  let posterModel: PosterModel | null = null;
  const activityCache: Record<string, ActivityDetail> = {};

  // Places (P01/P02).
  const placesItems = signal<LocationPublic[]>([]);
  const placesCursor = signal<string | null>(null);
  const placesLoading = signal(false);
  const placesLoadingMore = signal(false);
  const placesError = signal<string | null>(null);
  let placesSeq = 0;
  let placesCity: string | null = null;
  const desktopPlaces = () =>
    runtime === null && platform.os === "web" && !narrow() && session() !== null;
  // Search input (debounced before it reaches the route) and tag sheet (#65).
  const placesSearchInput = signal(start.name === "places" ? start.q : "");
  const placesSearchFocused = signal(false);
  let placesSearchTimer: ReturnType<typeof setTimeout> | null = null;
  const placesTagSheetOpen = signal(false);
  const placesTagSheetDraft = signal<string[]>([]);
  const selectedPlaceId = signal<string | null>(null);
  const placeDetail = signal<LocationPublic | null>(null);
  const placeLoading = signal(false);
  const placeError = signal<string | null>(null);
  const placeActivities = signal<ActivityPublic[]>([]);
  const placeActivitiesCursor = signal<string | null>(null);
  const placeActivitiesLoading = signal(false);
  const placeActivitiesError = signal<string | null>(null);
  let placeSeq = 0;
  let placeActivitiesSeq = 0;

  // Guest home (G01/G01W): places pool, activities pool, draw state.
  const guestPlaces = signal<LocationPublic[]>([]);
  const guestPlacesLoading = signal(true);
  const guestPlacesError = signal<string | null>(null);
  let guestPlacesSeq = 0;
  const guestActivities = signal<ActivityPublic[]>([]);
  const guestActivitiesLoading = signal(true);
  const guestActivitiesError = signal<string | null>(null);
  let guestActivitiesSeq = 0;
  const guestDrawnId = signal<string | null>(null);
  const guestDrawnK = signal(0);
  const guestDrawTick = signal(0);
  const guestExpandedActivities = signal(false);
  const guestExpandedPlaces = signal(false);
  let guestRecentMemory: string[] = [];
  let guestPlacesCityId: string | null = null;
  let guestActivitiesCityId: string | null = null;

  // D05 city dialog.
  const cityDialogOpen = signal(false);
  const cityDraft = signal<string | null>(null);

  // Publish / edit activity draft (shared by H01–H05).
  const draftTitle = signal("");
  const draftDescription = signal("");
  const draftLocationId = signal<string | null>(null);
  const draftType = signal("");
  const draftTagIds = signal<string[]>([]);
  const draftStartDate = signal("");
  const draftStartTime = signal("");
  const draftEndDate = signal("");
  const draftEndTime = signal("");
  const draftCapacity = signal("");
  const draftMultiStop = signal(false);
  const publishLocations = signal<LocationPublic[]>([]);
  const publishLocationsLoading = signal(false);
  const publishLocationsError = signal<string | null>(null);
  const publishLocationsLoaded = signal(false);
  let locationSeq = 0;
  const locationDialogOpen = signal(false);
  const locationDraft = signal<string | null>(null);
  const publishStep = signal<"form" | "review" | "done">("form");
  const publishBusy = signal(false);
  const publishError = signal<DraftError | null>(null);
  const publishResult = signal<ActivityDetail | null>(null);
  let publishRequest: { key: string; fingerprint: string } | null = null;

  // Edit activity (H04/H05).
  const editId = signal<string | null>(null);
  const editOriginal = signal<ActivityDetail | null>(null);
  const editLoading = signal(false);
  const editLoadError = signal<string | null>(null);
  const editStep = signal<"form" | "review">("form");
  const editBusy = signal(false);
  const editError = signal<DraftError | null>(null);
  const editErrorReload = signal(false);

  // Trips (J01–J04).
  const tripsItems = signal<ActivityDetail[]>([]);
  const tripsCursor = signal<string | null>(null);
  const tripsLoading = signal(false);
  const tripsLoadingMore = signal(false);
  const tripsError = signal<string | null>(null);
  const tripsWhen = signal<"upcoming" | "past">("upcoming");
  const tripsRole = signal<"joined" | "hosted" | null>(null);
  let tripsSeq = 0;

  // Me / profile (S06/S07, contract §1).
  const me = signal<Me | null>(null);
  const meLoading = signal(false);
  const meError = signal<string | null>(null);
  let meSeq = 0;
  const profileEditing = signal(false);
  const profileDraftNickname = signal("");
  const profileDraftBio = signal("");
  const profileOriginalNickname = signal("");
  const profileOriginalBio = signal("");
  const profileSaving = signal(false);
  const profileError = signal<string | null>(null);
  const profileNotice = signal<string | null>(null);
  // Avatar draft: a prepared upload (with its blob: preview URL), a
  // client-generated Doodles seed, or a pending "restore default". The drafts
  // are mutually exclusive and clear as soon as the avatar step is saved.
  const profileAvatarFile = signal<(PreparedAvatarImage & { previewUrl: string }) | null>(null);
  const profileAvatarGeneratedSeed = signal<string | null>(null);
  const profileAvatarRemoved = signal(false);
  const profileAvatarPicking = signal(false);
  const verificationSending = signal(false);
  const verificationSent = signal(false);
  const verificationCooldown = signal(0);
  const emailFeedback = signal<"idle" | "sent" | "rate_limited" | "failed">("idle");
  let verificationSeq = 0;
  const preferredCityId = signal<string | null>(readCityPreference());

  // Phase 2 messaging and formal notices (product-ui 06/07, contract §4–§5).
  const unread = signal<Unread>({ total: 0, direct: 0, activity_group: 0, notices: 0 });
  let unreadSeq = 0;

  const conversations = signal<Conversation[]>([]);
  const conversationsCursor = signal<string | null>(null);
  const conversationsLoading = signal(false);
  const conversationsLoadingMore = signal(false);
  const conversationsError = signal<string | null>(null);
  let conversationsSeq = 0;

  const conversation = signal<Conversation | null>(null);
  const conversationLoading = signal(false);
  const conversationError = signal<string | null>(null);
  const conversationAccessLost = signal(false);
  const conversationLostKind = signal<"activity_group" | "direct" | null>(null);
  const conversationLostActivityId = signal<string | null>(null);
  let conversationSeq = 0;

  const messages = signal<Message[]>([]);
  const messagesCursor = signal<string | null>(null);
  const messagesLoading = signal(false);
  const messagesLoadingOlder = signal(false);
  const messagesError = signal<string | null>(null);
  let messagesSeq = 0;

  const directContextId = signal<string | null>(null);
  const directContextActivity = signal<ActivityDetail | null>(null);
  let directContextSeq = 0;
  let directContextRequested: string | null = null;

  const composerText = signal("");
  const sendBusy = signal(false);
  const sendError = signal<string | null>(null);
  const failedSend = signal<{ opKey: string; body: string; message: string } | null>(null);
  // Unsent local outbox rows of the signed-in user (pending sending / failed).
  const outboxItems = signal<OutboxItem[]>([]);
  // Local cache/send-queue lifecycle for the current signed-in user.
  const localLifecycle = new LocalLifecycle({
    host: localStoreHost,
    now: clockNow,
    networkOnline,
    onOutboxItems: (items) => outboxItems.set(items),
    outboxView: { route, conversation, messages, conversations, ensureDirectContext },
    onSent: (item, message) => {
      if (item.kind !== "ask_host") return;
      const cur = route();
      if (cur.name !== "ask_host" || cur.activityId !== item.activity_id) return;
      askBody.set("");
      askError.set(null);
      askBusy.set(false);
      askFailed.set(null);
      navigate({ name: "conversation", id: message.conversation_id });
    },
    untracked: (fn) => untracked(fn),
  });

  const announcementEditorOpen = signal(false);
  const announcementDraft = signal("");
  const announcementBusy = signal(false);
  const announcementError = signal<string | null>(null);
  const withdrawDialogOpen = signal(false);

  const notices = signal<Notice[]>([]);
  const noticesCursor = signal<string | null>(null);
  const noticesLoading = signal(false);
  const noticesLoadingMore = signal(false);
  const noticesError = signal<string | null>(null);
  const noticesUnreadCount = signal(0);
  const noticesFilter = signal<"all" | "unread">("all");
  const noticesReadAllDone = signal(false);
  let noticesSeq = 0;

  const noticeDetail = signal<Notice | null>(null);
  const noticeActivity = signal<ActivityDetail | null>(null);
  const noticeLoading = signal(false);
  const noticeError = signal<string | null>(null);
  let noticeSeq = 0;

  const askActivity = signal<ActivityDetail | null>(null);
  const askActivityLoading = signal(false);
  const askActivityError = signal<string | null>(null);
  const askBody = signal("");
  const askBusy = signal(false);
  const askError = signal<string | null>(null);
  const askFailed = signal<{ opKey: string; body: string } | null>(null);
  let askSeq = 0;

  function onConversationUnauthenticated(): void {
    session.set(null);
    navigate({ name: "login", next: routeToPath(route()), oauthQuery: null, mode: "sign-in" });
  }

  const conversationLocalView: ConversationLocalView = {
    route,
    conversation,
    messages,
    conversationLoading,
    conversationError,
    conversationAccessLost,
    messagesLoading,
    messagesLoadingOlder,
    messagesError,
    messagesCursor,
    ensureDirectContext,
    advanceRead,
    markConversationGone,
    handleConversationError,
    onUnauthenticated: onConversationUnauthenticated,
  };

  const noticesLocalView: NoticesLocalView = {
    notices,
    noticesCursor,
    noticesLoading,
    noticesLoadingMore,
    noticesError,
    noticesUnreadCount,
    unread,
  };

  const verifyPhase = signal<VerifyPhase>("loading");
  let verifySeq = 0;

  const resetToken = signal<string | null>(null);
  const resetPhase = signal<ResetPhase>("missing");
  const resetPasswordValue = signal("");
  const resetConfirmValue = signal("");
  const resetBusy = signal(false);
  const resetError = signal<string | null>(null);
  let resetSeq = 0;

  let lastSessionId: string | null = null;
  let pollingForeground = false;

  // Sign-in (S01/S02) and the OAuth consent pages.
  const email = signal("");
  const password = signal("");
  const loginBusy = signal(false);
  const loginError = signal<string | null>(null);
  const loginMode = signal<"sign-in" | "sign-up">(start.name === "login" ? start.mode : "sign-in");
  const loginSummary = signal<ActivityPublic | null>(null);
  const consent = signal<ConsentView>({ phase: "loading" });
  const consentBusy = signal(false);
  const consentAction = signal<"accept" | "cancel" | null>(null);
  const consentError = signal<string | null>(null);
  const consentGeneration = signal(0);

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

  let sessionPromise: Promise<void> | null = null;

  function loadSession(): Promise<void> {
    // Startup and the discover route can both ask before the first answer
    // arrives; share the in-flight request instead of sending it twice.
    if (sessionPromise !== null) return sessionPromise;
    sessionPromise = (async () => {
      try {
        const user =
          runtime !== null ? await runtime.getSession() : ((await getWebSession())?.user ?? null);
        session.set(user);
      } catch {
        // Stays a guest; protected pages offer sign-in.
      } finally {
        sessionPromise = null;
        sessionReady.set(true);
      }
    })();
    return sessionPromise;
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
    const seq = ++discoverSeq;
    if (reset) {
      discoverLoading.set(true);
      discoverLoadingMore.set(false);
      discoverError.set(null);
      discoverItems.set([]);
      discoverCursor.set(null);
    } else {
      discoverLoadingMore.set(true);
      discoverError.set(null);
    }
    try {
      let cityId = cityOverride !== undefined ? cityOverride : cur.cityId;
      if (!cityId) {
        const list = await catalog.ensureCities();
        if (seq !== discoverSeq) return;
        cityId = currentCityId() ?? list[0]?.id ?? null;
      } else {
        void catalog.ensureCities().catch(() => undefined);
      }
      if (!cityId) {
        if (seq !== discoverSeq) return;
        discoverError.set("暂无可浏览的城市");
        return;
      }
      const page = await listActivities({
        cityId,
        type: cur.type,
        tagIds: cur.tagIds,
        cursor: reset ? null : discoverCursor(),
        limit: PAGE_LIMIT,
      });
      if (seq !== discoverSeq) return;
      const now = route();
      if (now.name !== "discover") return;
      if (reset) {
        discoverItems.set(page.items);
      } else {
        const seen = new Set(discoverItems().map((item) => item.id));
        discoverItems.set([...discoverItems(), ...page.items.filter((item) => !seen.has(item.id))]);
      }
      discoverCursor.set(page.next_cursor);
      void catalog.ensureTags();
    } catch (error) {
      if (seq !== discoverSeq) return;
      discoverError.set(errorText(error));
    } finally {
      if (seq === discoverSeq) {
        discoverLoading.set(false);
        discoverLoadingMore.set(false);
      }
    }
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

  async function resolveGuestCity(): Promise<string | null> {
    return guestCityForList(await catalog.ensureCities());
  }

  function resetGuestView(): void {
    guestDrawnId.set(null);
    guestDrawnK.set(0);
    guestDrawTick.set(0);
    guestExpandedActivities.set(false);
    guestExpandedPlaces.set(false);
  }

  function resetGuestCityData(cityId: string): void {
    guestPlacesSeq++;
    guestActivitiesSeq++;
    guestPlaces.set([]);
    guestPlacesLoading.set(true);
    guestPlacesError.set(null);
    guestActivities.set([]);
    guestActivitiesLoading.set(true);
    guestActivitiesError.set(null);
    guestPlacesCityId = cityId;
    guestActivitiesCityId = cityId;
    resetGuestView();
  }

  async function loadGuestPlaces(): Promise<void> {
    const seq = ++guestPlacesSeq;
    guestPlacesLoading.set(true);
    guestPlacesError.set(null);
    const fetchPlaces = (cityId: string) =>
      fetchAllPages((cursor) => listLocations({ cityId, cursor, limit: GUEST_PAGE_LIMIT }));
    try {
      const routeCity = guestRouteCity();
      let cityId: string;
      let items: LocationPublic[];
      if (routeCity !== null && !citiesLoaded()) {
        // A route city is already known: fetch places alongside the city
        // request; if the city list excludes it, retry with the first city.
        const citiesTask = catalog.ensureCities().catch(() => [] as City[]);
        cityId = routeCity;
        items = await fetchPlaces(cityId);
        if (seq !== guestPlacesSeq) return;
        const list = await citiesTask;
        if (seq !== guestPlacesSeq) return;
        const resolved = guestCityForList(list);
        if (resolved !== null && resolved !== cityId) {
          cityId = resolved;
          items = await fetchPlaces(cityId);
        }
      } else {
        const resolved = await resolveGuestCity();
        if (seq !== guestPlacesSeq) return;
        if (!resolved) {
          guestPlaces.set([]);
          guestPlacesError.set("暂无可浏览的城市");
          return;
        }
        cityId = resolved;
        items = await fetchPlaces(cityId);
      }
      if (seq !== guestPlacesSeq) return;
      if (guestPlacesCityId !== cityId) {
        guestPlaces.set([]);
        guestPlacesCityId = cityId;
        resetGuestView();
      }
      guestPlaces.set(items);
      const drawnId = guestDrawnId();
      if (drawnId !== null && !items.some((place) => place.id === drawnId)) {
        guestDrawnId.set(null);
        guestDrawnK.set(0);
      }
    } catch (error) {
      if (seq !== guestPlacesSeq) return;
      guestPlacesError.set(errorText(error));
    } finally {
      if (seq === guestPlacesSeq) guestPlacesLoading.set(false);
    }
  }

  async function loadGuestActivities(): Promise<void> {
    const seq = ++guestActivitiesSeq;
    guestActivitiesLoading.set(true);
    guestActivitiesError.set(null);
    const fetchActivities = (cityId: string) =>
      fetchAllPages((cursor) => listActivities({ cityId, cursor, limit: GUEST_PAGE_LIMIT }));
    try {
      const routeCity = guestRouteCity();
      let cityId: string;
      let items: ActivityPublic[];
      if (routeCity !== null && !citiesLoaded()) {
        // A route city is already known: fetch activities alongside the city
        // request; if the city list excludes it, retry with the first city.
        const citiesTask = catalog.ensureCities().catch(() => [] as City[]);
        cityId = routeCity;
        items = await fetchActivities(cityId);
        if (seq !== guestActivitiesSeq) return;
        const list = await citiesTask;
        if (seq !== guestActivitiesSeq) return;
        const resolved = guestCityForList(list);
        if (resolved !== null && resolved !== cityId) {
          cityId = resolved;
          items = await fetchActivities(cityId);
        }
      } else {
        const resolved = await resolveGuestCity();
        if (seq !== guestActivitiesSeq) return;
        if (!resolved) {
          guestActivities.set([]);
          guestActivitiesError.set("暂无可浏览的城市");
          return;
        }
        cityId = resolved;
        items = await fetchActivities(cityId);
      }
      if (seq !== guestActivitiesSeq) return;
      if (guestActivitiesCityId !== cityId) {
        guestActivities.set([]);
        guestActivitiesCityId = cityId;
        guestExpandedActivities.set(false);
      }
      guestActivities.set(items);
      if (items.length <= 3) guestExpandedActivities.set(false);
    } catch (error) {
      if (seq !== guestActivitiesSeq) return;
      guestActivitiesError.set(errorText(error));
    } finally {
      if (seq === guestActivitiesSeq) guestActivitiesLoading.set(false);
    }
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
    const stored = readRecent();
    const recent = stored ?? guestRecentMemory;
    const result = drawPlace(pool, recent);
    if (result === null) return;
    guestRecentMemory = result.recent;
    writeRecent(result.recent);
    guestDrawnId.set(result.place.id);
    guestDrawnK.set(result.avoided);
    guestDrawTick.set(guestDrawTick() + 1);
  }

  function openGuestLogin(mode: "sign-in" | "sign-up"): void {
    navigate({ name: "login", next: publicPathForLogin(), oauthQuery: null, mode });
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
    } else if (cur.name === "me") {
      // Stay on the profile page; the current city row updates in place.
    } else {
      navigate({ name: "discover", cityId, type: null, tagIds: [] });
    }
  }

  function selectActivity(id: string): void {
    selectedActivityId.set(id);
    actionError.set(null);
    notice.set(null);
    loadError.set(null);
    detail.set(null);
    members.set([]);
    membersError.set(null);
    membersLoading.set(false);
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
    const seq = ++placesSeq;
    if (reset) {
      placesCity = null;
      placesLoading.set(true);
      placesLoadingMore.set(false);
      placesError.set(null);
      placesItems.set([]);
      placesCursor.set(null);
    } else {
      placesLoadingMore.set(true);
      placesError.set(null);
    }
    try {
      let cityId = cityOverride !== undefined ? cityOverride : cur.cityId;
      if (!cityId) {
        const list = await catalog.ensureCities();
        if (seq !== placesSeq) return;
        cityId = currentCityId() ?? list[0]?.id ?? null;
      } else {
        void catalog.ensureCities().catch(() => undefined);
      }
      if (!cityId) {
        if (seq !== placesSeq) return;
        placesError.set("暂无可浏览的城市");
        return;
      }
      const cursor = reset ? null : placesCursor();
      const page = await listLocations({
        cityId,
        q: cur.q,
        type: cur.type,
        tagIds: cur.tagIds,
        hasOpen: cur.hasOpen,
        cursor,
        limit: PAGE_LIMIT,
      });
      if (seq !== placesSeq) return;
      const now = route();
      if (now.name !== "places") return;
      placesCity = cityId;
      if (reset) {
        placesItems.set(page.items);
      } else {
        const seen = new Set(placesItems().map((item) => item.id));
        placesItems.set([...placesItems(), ...page.items.filter((item) => !seen.has(item.id))]);
      }
      placesCursor.set(page.next_cursor === cursor ? null : page.next_cursor);
    } catch (error) {
      if (seq !== placesSeq) return;
      placesError.set(errorText(error));
    } finally {
      if (seq === placesSeq) {
        placesLoading.set(false);
        placesLoadingMore.set(false);
        if (placesError() === null) reconcilePlaceSelection();
      }
    }
  }

  function placesFilterState(): PlaceFilterState {
    const cur = route();
    return cur.name === "places"
      ? { q: cur.q, type: cur.type, tagIds: cur.tagIds, hasOpen: cur.hasOpen }
      : { q: "", type: null, tagIds: [], hasOpen: false };
  }

  function clearPlacesSearchTimer(): void {
    if (placesSearchTimer !== null) {
      clearTimeout(placesSearchTimer);
      placesSearchTimer = null;
    }
  }

  function applyPlaceFilters(patch: Partial<PlaceFilterState>): void {
    const base = route();
    if (base.name !== "places") return;
    // A filter tap during the search debounce keeps the text the user typed.
    let q = base.q;
    if (patch.q === undefined && placesSearchTimer !== null) {
      clearPlacesSearchTimer();
      q = normalizePlaceSearchQuery(placesSearchInput());
    }
    navigate({
      name: "places",
      cityId: base.cityId,
      q: patch.q !== undefined ? patch.q : q,
      type: patch.type !== undefined ? patch.type : base.type,
      tagIds: patch.tagIds !== undefined ? patch.tagIds : base.tagIds,
      hasOpen: patch.hasOpen !== undefined ? patch.hasOpen : base.hasOpen,
      placeId: desktopPlaces() ? base.placeId : null,
    });
  }

  function commitPlacesSearch(raw: string): void {
    clearPlacesSearchTimer();
    const q = normalizePlaceSearchQuery(raw);
    const base = route();
    if (base.name !== "places") {
      placesSearchInput.set(q);
      return;
    }
    if (base.q === q) {
      placesSearchInput.set(q);
      return;
    }
    applyPlaceFilters({ q });
  }

  function changePlacesSearch(value: string): void {
    placesSearchInput.set(value);
    clearPlacesSearchTimer();
    placesSearchTimer = setTimeout(() => {
      placesSearchTimer = null;
      commitPlacesSearch(placesSearchInput());
    }, PLACES_SEARCH_DEBOUNCE_MS);
  }

  function clearPlacesSearch(): void {
    clearPlacesSearchTimer();
    placesSearchInput.set("");
    const base = route();
    if (base.name !== "places") return;
    if (base.q === "") return;
    applyPlaceFilters({ q: "" });
  }

  function clearPlaceFilters(): void {
    clearPlacesSearchTimer();
    placesSearchInput.set("");
    applyPlaceFilters({ q: "", type: null, tagIds: [], hasOpen: false });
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
    placesTagSheetDraft.set(toggleDiscoverTagId(placesTagSheetDraft(), id));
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
    ++placeSeq;
    ++placeActivitiesSeq;
    selectedPlaceId.set(null);
    placeLoading.set(false);
    placeError.set(null);
    placeDetail.set(null);
    placeActivities.set([]);
    placeActivitiesCursor.set(null);
    placeActivitiesError.set(null);
    placeActivitiesLoading.set(false);
    placeShareOpen.set(false);
    placeShareError.set(null);
  }

  async function loadPlace(id: string): Promise<void> {
    resetPlaceDetail();
    if (route().name === "places") selectedPlaceId.set(id);
    const seq = placeSeq;
    placeLoading.set(true);
    try {
      const location = await getLocation(id);
      if (seq !== placeSeq || !placeShown(id)) return;
      placeDetail.set(location);
      void loadPlaceActivities(id, true);
    } catch (error) {
      if (seq !== placeSeq || !placeShown(id)) return;
      const message =
        error instanceof ApiError && error.code === "not_found"
          ? "地点不存在或已不可见"
          : errorText(error);
      placeError.set(message);
    } finally {
      if (seq === placeSeq && placeShown(id)) placeLoading.set(false);
    }
  }

  async function loadPlaceActivities(id: string, reset: boolean): Promise<void> {
    const seq = ++placeActivitiesSeq;
    placeActivitiesLoading.set(true);
    if (reset) {
      placeActivitiesError.set(null);
      placeActivities.set([]);
      placeActivitiesCursor.set(null);
    } else {
      placeActivitiesError.set(null);
    }
    try {
      const page = await listActivities({
        locationId: id,
        cursor: reset ? null : placeActivitiesCursor(),
        limit: PAGE_LIMIT,
      });
      if (seq !== placeActivitiesSeq || !placeShown(id)) return;
      if (reset) {
        placeActivities.set(page.items);
      } else {
        const seen = new Set(placeActivities().map((item) => item.id));
        placeActivities.set([
          ...placeActivities(),
          ...page.items.filter((item) => !seen.has(item.id)),
        ]);
      }
      placeActivitiesCursor.set(page.next_cursor);
    } catch (error) {
      if (seq !== placeActivitiesSeq || !placeShown(id)) return;
      placeActivitiesError.set(errorText(error));
    } finally {
      if (seq === placeActivitiesSeq) placeActivitiesLoading.set(false);
    }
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

  async function loadMembers(id: string): Promise<void> {
    membersLoading.set(true);
    membersError.set(null);
    try {
      const items = await getActivityMembers(id);
      if (activityShown(id)) members.set(items);
    } catch (error) {
      if (activityShown(id)) {
        members.set([]);
        membersError.set(errorText(error));
      }
    } finally {
      if (activityShown(id)) membersLoading.set(false);
    }
  }

  async function loadActivity(id: string): Promise<void> {
    loading.set(true);
    loadError.set(null);
    memberTipId.set(null);
    const client = await localClientForSession();
    if (!activityShown(id)) return;
    await loadActivityWithLocal(client, id, {
      cache: activityCache,
      shown: () => activityShown(id),
      detail,
      loading,
      loadError,
      members,
      membersError,
      membersLoading,
      loadMembers: (activityId) => {
        void loadMembers(activityId);
      },
    });
  }

  async function refreshAfterAction(id: string): Promise<void> {
    await loadActivity(id);
    if (route().name === "discover") void loadDiscover(true);
  }

  async function actionFailure(error: unknown, targetId: string | null): Promise<void> {
    if (error instanceof ApiError) {
      if (error.code === "unauthenticated") {
        if (targetId !== null) {
          navigate({
            name: "login",
            next: `/activities/${encodeURIComponent(targetId)}`,
            oauthQuery: null,
            mode: "sign-in",
          });
        }
        return;
      }
      actionError.set(errorMessage(error.code));
      if (targetId !== null && REFRESH_ACTION_CODES.has(error.code)) {
        await refreshAfterAction(targetId);
      }
    } else {
      actionError.set("网络异常，请稍后重试");
    }
  }

  async function join(): Promise<void> {
    const currentDetail = detail();
    if (currentDetail === null || busy()) return;
    const id = currentDetail.id;
    busy.set(true);
    pendingKind.set("join");
    actionError.set(null);
    notice.set(null);
    try {
      const updated = await joinActivity(id, currentDetail.plan_revision);
      activityCache[id] = updated;
      if (activityShown(id)) detail.set(updated);
      if (updated.viewer?.can_view_members === true) void loadMembers(id);
      if (route().name === "discover") void loadDiscover(true);
    } catch (error) {
      await actionFailure(error, id);
    } finally {
      busy.set(false);
      pendingKind.set(null);
    }
  }

  async function leave(): Promise<void> {
    const currentDetail = detail();
    if (currentDetail === null || busy()) return;
    const id = currentDetail.id;
    busy.set(true);
    pendingKind.set("leave");
    actionError.set(null);
    notice.set(null);
    confirmDialog.set(null);
    try {
      const updated = await leaveActivity(id);
      activityCache[id] = updated;
      if (activityShown(id)) detail.set(updated);
      await removeActivityConversationsLocally(id);
      notice.set("已退出活动");
      if (updated.viewer?.can_view_members === true) void loadMembers(id);
      else {
        members.set([]);
        membersError.set(null);
        membersLoading.set(false);
      }
      if (route().name === "discover") void loadDiscover(true);
    } catch (error) {
      await actionFailure(error, id);
    } finally {
      busy.set(false);
      pendingKind.set(null);
    }
  }

  async function confirm(): Promise<void> {
    const currentDetail = detail();
    if (currentDetail === null || busy()) return;
    const id = currentDetail.id;
    busy.set(true);
    pendingKind.set("confirm");
    actionError.set(null);
    notice.set(null);
    confirmDialog.set(null);
    try {
      const updated = await confirmActivity(id, currentDetail.plan_revision);
      activityCache[id] = updated;
      if (activityShown(id)) detail.set(updated);
      notice.set("已确认成行，停止招募");
      if (updated.viewer?.can_view_members === true) void loadMembers(id);
      if (route().name === "discover") void loadDiscover(true);
    } catch (error) {
      await actionFailure(error, id);
    } finally {
      busy.set(false);
      pendingKind.set(null);
    }
  }

  async function cancelActivityAction(): Promise<void> {
    const currentDetail = detail();
    if (currentDetail === null || busy()) return;
    const id = currentDetail.id;
    busy.set(true);
    pendingKind.set("cancel");
    actionError.set(null);
    notice.set(null);
    confirmDialog.set(null);
    try {
      const updated = await cancelActivity(id);
      activityCache[id] = updated;
      if (activityShown(id)) detail.set(updated);
      notice.set("活动已取消");
      if (updated.viewer?.can_view_members === true) void loadMembers(id);
      if (route().name === "discover") void loadDiscover(true);
    } catch (error) {
      await actionFailure(error, id);
    } finally {
      busy.set(false);
      pendingKind.set(null);
    }
  }

  async function removeMember(userId: string, nickname: string): Promise<void> {
    const currentDetail = detail();
    if (currentDetail === null || busy()) return;
    const id = currentDetail.id;
    busy.set(true);
    pendingKind.set("remove");
    actionError.set(null);
    notice.set(null);
    confirmDialog.set(null);
    try {
      await removeActivityMember(id, userId);
      notice.set(`已将${nickname}移出活动`);
      const refreshed = await getActivity(id);
      activityCache[id] = refreshed;
      if (activityShown(id)) detail.set(refreshed);
      if (activityShown(id) && refreshed.viewer?.can_view_members === true) {
        void loadMembers(id);
      }
      if (route().name === "discover") void loadDiscover(true);
    } catch (error) {
      await actionFailure(error, id);
    } finally {
      busy.set(false);
      pendingKind.set(null);
    }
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
    if (dialog.kind === "signout_unsent") return "有未发送消息";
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
      return `还有 ${dialog.count} 条消息尚未发送。退出登录会清除本机缓存和待发送消息。`;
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
    shareError.set(null);
    shareOpen.set(true);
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
    placeShareError.set(null);
    placeShareOpen.set(true);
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
    posterSeq += 1;
    posterOpen.set(false);
    posterStatus.set(null);
    posterModel = null;
  }

  async function generatePoster(model: PosterModel): Promise<void> {
    posterSeq += 1;
    const seq = posterSeq;
    posterModel = model;
    posterStatus.set(null);
    posterState.set({ kind: "loading" });
    posterOpen.set(true);
    const result = await renderPoster(model);
    if (seq !== posterSeq) return;
    if (result.ok) {
      posterState.set({ kind: "ready", artifact: result.artifact, title: model.title });
    } else {
      posterState.set({ kind: "error", message: result.message });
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
    const outcome =
      kind === "save"
        ? await posterSave(artifact)
        : kind === "share"
          ? await posterShare(artifact, state.title)
          : await posterCopy(artifact);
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

  function currentDraft(): ActivityDraft {
    return {
      title: draftTitle(),
      description: draftDescription(),
      locationId: draftLocationId(),
      type: draftType(),
      tagIds: draftTagIds(),
      startDate: draftStartDate(),
      startTime: draftStartTime(),
      endDate: draftEndDate(),
      endTime: draftEndTime(),
      capacity: draftCapacity(),
      isMultiStop: draftMultiStop(),
    };
  }

  function resetDraft(draft: ActivityDraft): void {
    draftTitle.set(draft.title);
    draftDescription.set(draft.description);
    draftLocationId.set(draft.locationId);
    draftType.set(draft.type);
    draftTagIds.set(draft.tagIds);
    draftStartDate.set(draft.startDate);
    draftStartTime.set(draft.startTime);
    draftEndDate.set(draft.endDate);
    draftEndTime.set(draft.endTime);
    draftCapacity.set(draft.capacity);
    draftMultiStop.set(draft.isMultiStop);
  }

  function toggleDraftTag(id: string): void {
    const current = draftTagIds();
    draftTagIds.set(
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  }

  function draftLocationLabel(): string {
    const id = draftLocationId();
    if (id === null) return PUBLISH_COPY.locationPlaceholder;
    const fromList = publishLocations().find((item) => item.id === id);
    if (fromList) return `${cityName()} · ${fromList.name}`;
    const original = editOriginal();
    if (original && original.primary_location.id === id) {
      return `${cityName()} · ${original.primary_location.name}`;
    }
    return id;
  }

  async function ensurePublishedLocations(): Promise<void> {
    if (publishLocationsLoaded() || publishLocationsLoading()) return;
    const seq = ++locationSeq;
    publishLocationsLoading.set(true);
    publishLocationsError.set(null);
    try {
      const list = await catalog.ensureCities();
      const cityId = list[0]?.id ?? null;
      if (!cityId) throw new Error("no-city");
      const items: LocationPublic[] = [];
      let cursor: string | null = null;
      for (let page = 0; page < 5; page++) {
        const result = await listLocations({ cityId, cursor, limit: 50 });
        items.push(...result.items);
        cursor = result.next_cursor;
        if (cursor === null) break;
      }
      if (seq !== locationSeq) return;
      publishLocations.set(items);
      publishLocationsLoaded.set(true);
    } catch (error) {
      if (seq !== locationSeq) return;
      publishLocationsError.set(errorText(error));
    } finally {
      if (seq === locationSeq) publishLocationsLoading.set(false);
    }
  }

  function openLocationPicker(): void {
    if (editKeyLocked()) return;
    locationDraft.set(draftLocationId());
    locationDialogOpen.set(true);
    if (!publishLocationsLoaded()) void ensurePublishedLocations();
  }

  function applyLocationPicker(): void {
    const id = locationDraft();
    if (id === null) return;
    draftLocationId.set(id);
    locationDialogOpen.set(false);
  }

  function startPublish(): void {
    publishStep.set("form");
    publishBusy.set(false);
    publishError.set(null);
    publishResult.set(null);
    publishRequest = null;
    locationDialogOpen.set(false);
    editOriginal.set(null);
    resetDraft(emptyDraft());
    void ensurePublishedLocations();
    void catalog.ensureTags();
  }

  function nextPublishStep(): void {
    const checked = validateActivityDraft(currentDraft(), "Asia/Shanghai");
    if (!checked.ok) {
      publishError.set(checked.error);
      return;
    }
    publishError.set(null);
    publishStep.set("review");
  }

  function publishFailureCopy(code: string): DraftError {
    if (code === "invalid_schedule") {
      return { title: "活动时间设置不正确", hint: PUBLISH_COPY.scheduleHint };
    }
    if (code === "location_not_available") {
      return { title: errorMessage(code), hint: "主地点当前不可发布，请重新选择。" };
    }
    if (code === "unknown_tag") {
      return { title: errorMessage(code), hint: "请返回修改标签后再发布。" };
    }
    if (code === "validation_failed") {
      return { title: errorMessage(code), hint: "请返回修改后再发布。" };
    }
    if (code === "request_key_conflict") {
      return { title: errorMessage(code), hint: "请重试发布。" };
    }
    return { title: errorMessage(code), hint: "" };
  }

  async function submitPublish(): Promise<void> {
    if (publishBusy()) return;
    const checked = validateActivityDraft(currentDraft(), "Asia/Shanghai");
    if (!checked.ok) {
      publishError.set(checked.error);
      publishStep.set("form");
      return;
    }
    const value = checked.value;
    const fingerprint = JSON.stringify(value);
    if (publishRequest === null || publishRequest.fingerprint !== fingerprint) {
      publishRequest = { key: newRequestKey(), fingerprint };
    }
    publishBusy.set(true);
    publishError.set(null);
    try {
      const created = await publishActivity({
        request_key: publishRequest.key,
        title: value.title,
        description: value.description,
        primary_location_id: value.primary_location_id,
        type: value.type,
        tag_ids: value.tag_ids,
        starts_at: value.starts_at,
        ends_at: value.ends_at,
        capacity: value.capacity,
        is_multi_stop: value.is_multi_stop,
      });
      activityCache[created.id] = created;
      publishResult.set(created);
      publishRequest = null;
      publishStep.set("done");
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.code === "unauthenticated") {
          session.set(null);
          navigate({
            name: "login",
            next: routeToPath({ name: "publish" }),
            oauthQuery: null,
            mode: "sign-in",
          });
          return;
        }
        publishError.set(publishFailureCopy(error.code));
        if (error.code === "request_key_conflict") publishRequest = null;
      } else {
        publishError.set({
          title: PUBLISH_COPY.networkTitle,
          hint: PUBLISH_COPY.networkHint,
        });
      }
    } finally {
      publishBusy.set(false);
    }
  }

  async function loadEdit(id: string): Promise<void> {
    editId.set(id);
    editStep.set("form");
    editLoading.set(true);
    editLoadError.set(null);
    editError.set(null);
    editErrorReload.set(false);
    editBusy.set(false);
    editOriginal.set(null);
    resetDraft(emptyDraft());
    try {
      const current = await getActivity(id);
      if (editId() !== id) return;
      activityCache[id] = current;
      const viewer = current.viewer;
      if (viewer === null || viewer.role !== "host") {
        if (viewer === null) {
          await loadSession();
          if (editId() !== id) return;
          if (session() !== null) editLoadError.set(EDIT_COPY.notHost);
        } else {
          editLoadError.set(EDIT_COPY.notHost);
        }
        return;
      }
      if (viewer.can_edit !== true) {
        if (current.confirmed_at !== null) editLoadError.set(EDIT_COPY.confirmedLocked);
        else if (
          current.lifecycle === "cancelled" ||
          current.lifecycle === "ended" ||
          current.lifecycle === "unformed"
        ) {
          editLoadError.set(EDIT_COPY.terminalLocked);
        } else {
          editLoadError.set(EDIT_COPY.notEditable);
        }
        return;
      }
      editOriginal.set(current);
      resetDraft(draftFromActivity(current));
      void ensurePublishedLocations();
      void catalog.ensureTags();
    } catch (error) {
      if (editId() !== id) return;
      editLoadError.set(
        error instanceof ApiError && error.code === "not_found"
          ? EDIT_COPY.notFound
          : errorText(error),
      );
    } finally {
      if (editId() === id) editLoading.set(false);
    }
  }

  function editTimezone(): string {
    return editOriginal()?.timezone || "Asia/Shanghai";
  }

  function editKeyLocked(): boolean {
    const original = editOriginal();
    return original !== null && original.going_count > 1;
  }

  function nextEditStep(): void {
    const original = editOriginal();
    if (original === null) return;
    const checked = validateActivityDraft(currentDraft(), editTimezone());
    if (!checked.ok) {
      editError.set(checked.error);
      editErrorReload.set(false);
      return;
    }
    if (changedFieldLabels(original, checked.value).length === 0) {
      editError.set({ title: EDIT_COPY.noChanges, hint: EDIT_COPY.noChangesHint });
      editErrorReload.set(false);
      return;
    }
    editError.set(null);
    editErrorReload.set(false);
    editStep.set("review");
  }

  async function reloadEdit(): Promise<void> {
    const id = editId();
    if (id === null) return;
    try {
      const fresh = await getActivity(id);
      if (editId() !== id) return;
      activityCache[id] = fresh;
      if (fresh.viewer?.role !== "host") {
        editOriginal.set(null);
        editLoadError.set(EDIT_COPY.notHost);
        return;
      }
      if (fresh.viewer.can_edit !== true) {
        editOriginal.set(null);
        if (fresh.confirmed_at !== null) editLoadError.set(EDIT_COPY.confirmedLocked);
        else if (
          fresh.lifecycle === "cancelled" ||
          fresh.lifecycle === "ended" ||
          fresh.lifecycle === "unformed"
        ) {
          editLoadError.set(EDIT_COPY.terminalLocked);
        } else {
          editLoadError.set(EDIT_COPY.notEditable);
        }
        return;
      }
      editOriginal.set(fresh);
      editError.set(null);
      editErrorReload.set(false);
    } catch (error) {
      editError.set({
        title: error instanceof ApiError ? errorMessage(error.code) : EDIT_COPY.networkTitle,
        hint: error instanceof ApiError ? "" : EDIT_COPY.networkHint,
      });
    }
  }

  async function handleEditFailure(error: ApiError, original: ActivityDetail): Promise<void> {
    const code = error.code;
    if (code === "unauthenticated") {
      session.set(null);
      navigate({
        name: "login",
        next: `/activities/${encodeURIComponent(original.id)}/edit`,
        oauthQuery: null,
        mode: "sign-in",
      });
      return;
    }
    if (code === "plan_changed") {
      editError.set({ title: EDIT_COPY.planChangedTitle, hint: EDIT_COPY.planChangedHint });
      editErrorReload.set(true);
      try {
        const fresh = await getActivity(original.id);
        if (editId() !== original.id) return;
        activityCache[original.id] = fresh;
        if (fresh.viewer?.role === "host" && fresh.viewer.can_edit === true) {
          editOriginal.set(fresh);
        } else {
          editOriginal.set(null);
          if (fresh.viewer?.role !== "host") editLoadError.set(EDIT_COPY.notHost);
          else if (fresh.confirmed_at !== null) editLoadError.set(EDIT_COPY.confirmedLocked);
          else if (
            fresh.lifecycle === "cancelled" ||
            fresh.lifecycle === "ended" ||
            fresh.lifecycle === "unformed"
          ) {
            editLoadError.set(EDIT_COPY.terminalLocked);
          } else editLoadError.set(EDIT_COPY.notEditable);
        }
      } catch {
        // The user can still press 重新核对 to reload.
      }
      return;
    }
    if (code === "activity_locked") {
      editError.set({ title: EDIT_COPY.lockedTitle, hint: EDIT_COPY.lockedHint });
      editErrorReload.set(true);
      return;
    }
    if (code === "capacity_below_going") {
      const going = original.going_count;
      editError.set({ title: EDIT_COPY.capacityTitle(going), hint: EDIT_COPY.capacityHint(going) });
      editErrorReload.set(true);
      return;
    }
    if (code === "activity_terminal") {
      editError.set({ title: EDIT_COPY.lockedTitle, hint: EDIT_COPY.terminalLocked });
      editErrorReload.set(true);
      return;
    }
    if (code === "invalid_schedule") {
      editError.set({ title: errorMessage(code), hint: PUBLISH_COPY.scheduleHint });
      editErrorReload.set(false);
      return;
    }
    editError.set({ title: errorMessage(code), hint: "" });
    editErrorReload.set(code === "not_found");
  }

  async function submitEdit(): Promise<void> {
    const original = editOriginal();
    if (original === null || editBusy()) return;
    const checked = validateActivityDraft(currentDraft(), editTimezone());
    if (!checked.ok) {
      editError.set(checked.error);
      editErrorReload.set(false);
      editStep.set("form");
      return;
    }
    const patch: PatchActivityInput = buildActivityPatch(original, checked.value);
    if (Object.keys(patch).length <= 1) {
      editError.set({ title: EDIT_COPY.noChanges, hint: EDIT_COPY.noChangesHint });
      editStep.set("form");
      return;
    }
    editBusy.set(true);
    editError.set(null);
    editErrorReload.set(false);
    try {
      const updated = await patchActivity(original.id, patch);
      activityCache[updated.id] = updated;
      navigate({ name: "activity", id: updated.id });
      notice.set(EDIT_COPY.updated);
    } catch (error) {
      if (error instanceof ApiError) {
        await handleEditFailure(error, original);
      } else {
        editError.set({ title: EDIT_COPY.networkTitle, hint: EDIT_COPY.networkHint });
      }
    } finally {
      editBusy.set(false);
    }
  }

  // ---- My trips (J01–J04) -----------------------------------------------

  async function loadTrips(reset: boolean): Promise<void> {
    const seq = ++tripsSeq;
    if (reset) {
      tripsLoading.set(true);
      tripsLoadingMore.set(false);
      tripsError.set(null);
      tripsItems.set([]);
      tripsCursor.set(null);
    } else {
      tripsLoadingMore.set(true);
      tripsError.set(null);
    }
    const client = await localClientForSession();
    if (seq !== tripsSeq || route().name !== "trips") return;
    await loadTripsFlow(client, {
      filter: { role: tripsRole() ?? "all", when: tripsWhen() },
      when: tripsWhen(),
      role: tripsRole(),
      reset,
      cursor: tripsCursor(),
      pageLimit: PAGE_LIMIT,
      isCurrent: () => seq === tripsSeq && route().name === "trips",
      isSeqCurrent: () => seq === tripsSeq,
      items: tripsItems,
      cursorState: tripsCursor,
      loading: tripsLoading,
      loadingMore: tripsLoadingMore,
      error: tripsError,
      onUnauthenticated: () => {
        session.set(null);
        me.set(null);
        tripsItems.set([]);
        tripsCursor.set(null);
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
    persistCachedAppearance(next);
  }

  async function syncAccountAppearance(userId: string): Promise<void> {
    if (session()?.id !== userId) return;
    try {
      const profile = await getMe();
      if (session()?.id !== userId) return;
      adoptServerAppearance(profile);
    } catch {
      // Offline or failed: keep the cached preference silently.
    }
  }

  function setAppearancePatch(patch: Partial<AppearancePreference>): void {
    const current = appearancePref();
    const next = normalizeAppearance({ ...current, ...patch });
    if (sameAppearance(current, next)) return;
    appearanceLocalTouched = true;
    appearancePref.set(next);
    persistCachedAppearance(next);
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
    const seq = ++meSeq;
    meLoading.set(true);
    meError.set(null);
    try {
      const profile = await getMe();
      if (seq !== meSeq || route().name !== "me" || session() === null) return;
      applyMe(profile);
    } catch (error) {
      if (seq !== meSeq) return;
      if (error instanceof ApiError && error.code === "unauthenticated") {
        session.set(null);
        me.set(null);
        return;
      }
      meError.set(errorText(error));
    } finally {
      if (seq === meSeq) meLoading.set(false);
    }
  }

  function profileTextDirty(): boolean {
    return (
      profileDraftNickname() !== profileOriginalNickname() ||
      profileDraftBio() !== profileOriginalBio()
    );
  }

  function profileAvatarDirty(): boolean {
    return (
      profileAvatarFile() !== null ||
      profileAvatarGeneratedSeed() !== null ||
      profileAvatarRemoved()
    );
  }

  function profileDirty(): boolean {
    return profileTextDirty() || profileAvatarDirty();
  }

  function profileSaveDisabled(): boolean {
    return !profileDirty() || profileSaving() || profileAvatarPicking();
  }

  function clearProfileAvatarDraft(): void {
    const draft = profileAvatarFile();
    if (draft !== null) URL.revokeObjectURL(draft.previewUrl);
    profileAvatarFile.set(null);
    profileAvatarGeneratedSeed.set(null);
    profileAvatarRemoved.set(false);
  }

  function resetProfileDraft(): void {
    profileDraftNickname.set("");
    profileDraftBio.set("");
    profileOriginalNickname.set("");
    profileOriginalBio.set("");
    clearProfileAvatarDraft();
  }

  function openProfileEdit(): void {
    const profile = me();
    if (profile === null || profileSaving() || profileAvatarPicking()) return;
    const nickname = profile.nickname ?? "";
    const bio = profile.bio ?? "";
    profileDraftNickname.set(nickname);
    profileDraftBio.set(bio);
    profileOriginalNickname.set(nickname);
    profileOriginalBio.set(bio);
    clearProfileAvatarDraft();
    profileError.set(null);
    profileNotice.set(null);
    appearanceSyncError.set(null);
    profileEditing.set(true);
  }

  function closeProfileEdit(): void {
    profileEditing.set(false);
    profileError.set(null);
    resetProfileDraft();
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
      const previous = profileAvatarFile();
      if (previous !== null) URL.revokeObjectURL(previous.previewUrl);
      const previewUrl = URL.createObjectURL(result.avatar.blob);
      profileAvatarFile.set({ ...result.avatar, previewUrl });
      profileAvatarGeneratedSeed.set(null);
      profileAvatarRemoved.set(false);
    } finally {
      profileAvatarPicking.set(false);
    }
  }

  function resetProfileAvatar(): void {
    if (profileSaving() || profileAvatarPicking()) return;
    profileError.set(null);
    profileNotice.set(null);
    const draft = profileAvatarFile();
    if (draft !== null) URL.revokeObjectURL(draft.previewUrl);
    profileAvatarFile.set(null);
    profileAvatarGeneratedSeed.set(null);
    // Only a saved custom avatar needs a pending DELETE; a default avatar
    // stays the default once the pending upload or generated seed is dropped.
    profileAvatarRemoved.set((me()?.avatar_url ?? null) !== null);
  }

  function rollProfileAvatar(): void {
    if (profileSaving() || profileAvatarPicking()) return;
    profileError.set(null);
    profileNotice.set(null);
    const draft = profileAvatarFile();
    if (draft !== null) URL.revokeObjectURL(draft.previewUrl);
    profileAvatarFile.set(null);
    // Client-local reseed: previewing never calls the API or counts throttling.
    const current = profileAvatarGeneratedSeed();
    let seed = randomAvatarSeed();
    while (seed === current) seed = randomAvatarSeed();
    profileAvatarGeneratedSeed.set(seed);
    profileAvatarRemoved.set(false);
  }

  async function saveProfile(): Promise<void> {
    if (profileSaving() || profileAvatarPicking() || !profileDirty()) return;
    profileError.set(null);
    profileNotice.set(null);
    const textDirty = profileTextDirty();
    const pendingAvatar = profileAvatarFile();
    const pendingGeneratedSeed = profileAvatarGeneratedSeed();
    const pendingRemoval = profileAvatarRemoved();
    let nickname = "";
    let bio: string | null = null;
    if (textDirty) {
      nickname = profileDraftNickname().trim();
      const bioRaw = profileDraftBio();
      bio = bioRaw.trim().length === 0 ? null : bioRaw;
      if (nickname.length < 1) {
        profileError.set("昵称不能为空");
        return;
      }
      if (nickname.length > 30) {
        profileError.set("昵称不能超过 30 字");
        return;
      }
      if (bio !== null && bio.length > 200) {
        profileError.set("简介不能超过 200 字");
        return;
      }
    }
    profileSaving.set(true);
    try {
      // Avatar first. Once it succeeds it is part of the saved profile: drop
      // the draft immediately so a later PATCH failure keeps the new avatar
      // and the retry sends only the profile fields.
      try {
        if (pendingAvatar !== null) {
          const updated = await uploadAvatar(pendingAvatar.blob, pendingAvatar.fileName);
          applyMe(updated);
          URL.revokeObjectURL(pendingAvatar.previewUrl);
          profileAvatarFile.set(null);
          profileAvatarGeneratedSeed.set(null);
          profileAvatarRemoved.set(false);
        } else if (pendingGeneratedSeed !== null) {
          const updated = await saveGeneratedAvatar(pendingGeneratedSeed);
          applyMe(updated);
          profileAvatarGeneratedSeed.set(null);
          profileAvatarRemoved.set(false);
        } else if (pendingRemoval) {
          const updated = await deleteMyAvatar();
          applyMe(updated);
          profileAvatarRemoved.set(false);
        }
      } catch (error) {
        if (error instanceof ApiError) {
          if (error.code === "unauthenticated") throw error;
          if (error.code === "payload_too_large") {
            profileError.set(ME_COPY.avatarTooLarge);
            return;
          }
          if (error.code === "validation_failed") {
            profileError.set(ME_COPY.avatarDecodeFailed);
            return;
          }
        }
        throw error;
      }
      if (textDirty) {
        // Gender is intentionally omitted: the API keeps any existing value.
        const updated = await patchMe({ nickname, bio });
        applyMe(updated);
      }
      profileEditing.set(false);
      resetProfileDraft();
      profileError.set(null);
      profileNotice.set(ME_COPY.saved);
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.code === "unauthenticated") {
          session.set(null);
          me.set(null);
          profileEditing.set(false);
          resetProfileDraft();
          return;
        }
        profileError.set(errorMessage(error.code));
      } else {
        profileError.set("网络异常，请稍后重试");
      }
    } finally {
      profileSaving.set(false);
    }
  }

  function resetEmailVerification(): void {
    verificationSeq++;
    verificationSending.set(false);
    verificationSent.set(false);
    verificationCooldown.set(0);
    emailFeedback.set("idle");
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

  async function sendEmailVerification(): Promise<void> {
    if (verificationLinkDisabled()) return;
    const emailValue = me()?.email ?? session()?.email ?? null;
    if (emailValue === null || emailValue.length === 0) return;
    const seq = ++verificationSeq;
    verificationSending.set(true);
    try {
      if (runtime !== null) await runtime.sendVerificationEmail();
      else await sendVerificationEmail(emailValue);
      if (seq !== verificationSeq) return;
      verificationSent.set(true);
      verificationCooldown.set(60);
      emailFeedback.set("sent");
    } catch (error) {
      if (seq !== verificationSeq) return;
      if (isEmailAlreadyVerifiedError(error)) {
        // Verified elsewhere (another tab or device): refresh the profile so
        // 「我的」 shows 已验证 instead of an error.
        try {
          const profile = await getMe();
          if (seq !== verificationSeq) return;
          applyMe(profile);
          emailFeedback.set("sent");
        } catch {
          if (seq === verificationSeq) emailFeedback.set("failed");
        }
      } else if (
        error instanceof ApiError &&
        (error.status === 429 || error.code === "rate_limited")
      ) {
        emailFeedback.set("rate_limited");
        const retryAfter = error.retryAfter;
        if (retryAfter !== null && retryAfter > 0) verificationCooldown.set(retryAfter);
      } else {
        emailFeedback.set("failed");
      }
    } finally {
      if (seq === verificationSeq) verificationSending.set(false);
    }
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
      clearPrivateState();
      clearUserPreferences();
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

  async function removeActivityConversationsLocally(activityId: string): Promise<void> {
    await localLifecycle.removeActivityConversations(
      session()?.id ?? null,
      activityId,
      (removed) => {
        const gone = new Set(removed);
        conversations.set(conversations().filter((item) => !gone.has(item.id)));
        const cur = route();
        if (cur.name === "conversation" && gone.has(cur.id)) markConversationGone(cur.id);
      },
    );
  }

  function localClientForSession(): Promise<LocalStoreClient | null> {
    return localLifecycle.forSession(session()?.id ?? null);
  }

  // ---- Phase 2: messaging, notices, identity landing ---------------------

  function clearPrivateState(): void {
    conversationsSeq++;
    conversationSeq++;
    messagesSeq++;
    directContextSeq++;
    noticesSeq++;
    noticeSeq++;
    askSeq++;
    unreadSeq++;
    unread.set({ total: 0, direct: 0, activity_group: 0, notices: 0 });
    conversations.set([]);
    conversationsCursor.set(null);
    conversationsLoading.set(false);
    conversationsLoadingMore.set(false);
    conversationsError.set(null);
    conversation.set(null);
    conversationLoading.set(false);
    conversationError.set(null);
    conversationAccessLost.set(false);
    conversationLostKind.set(null);
    conversationLostActivityId.set(null);
    messages.set([]);
    messagesCursor.set(null);
    messagesLoading.set(false);
    messagesLoadingOlder.set(false);
    messagesError.set(null);
    directContextId.set(null);
    directContextActivity.set(null);
    directContextRequested = null;
    composerText.set("");
    sendBusy.set(false);
    sendError.set(null);
    failedSend.set(null);
    outboxItems.set([]);
    announcementEditorOpen.set(false);
    announcementDraft.set("");
    announcementBusy.set(false);
    announcementError.set(null);
    withdrawDialogOpen.set(false);
    notices.set([]);
    noticesCursor.set(null);
    noticesLoading.set(false);
    noticesLoadingMore.set(false);
    noticesError.set(null);
    noticesUnreadCount.set(0);
    noticesFilter.set("all");
    noticesReadAllDone.set(false);
    noticeDetail.set(null);
    noticeActivity.set(null);
    noticeLoading.set(false);
    noticeError.set(null);
    askActivity.set(null);
    askActivityLoading.set(false);
    askActivityError.set(null);
    askBody.set("");
    askBusy.set(false);
    askError.set(null);
    askFailed.set(null);
  }

  async function refreshUnread(): Promise<void> {
    if (session() === null) return;
    const seq = ++unreadSeq;
    try {
      const value = await getUnread();
      if (seq !== unreadSeq || session() === null) return;
      unread.set(value);
    } catch {
      // The badge is best effort; the page stays usable offline.
    }
  }

  async function loadConversations(reset: boolean): Promise<void> {
    if (session() === null) return;
    if (reset) {
      const seq = ++conversationsSeq;
      conversationsLoading.set(true);
      conversationsError.set(null);
      conversationsCursor.set(null);
      const client = await localClientForSession();
      if (seq !== conversationsSeq) return;
      if (client !== null) {
        await loadConversationsWithLocal(client, {
          route,
          items: conversations,
          cursor: conversationsCursor,
          loading: conversationsLoading,
          loadingMore: conversationsLoadingMore,
          error: conversationsError,
          isCurrent: () => seq === conversationsSeq,
        });
        return;
      }
      try {
        const page = await listConversations({ limit: PAGE_LIMIT });
        if (seq !== conversationsSeq) return;
        conversations.set(page.items);
        conversationsCursor.set(page.next_cursor);
      } catch (error) {
        if (seq !== conversationsSeq) return;
        conversationsError.set(errorText(error));
      } finally {
        if (seq === conversationsSeq) conversationsLoading.set(false);
      }
      return;
    }
    if (conversationsLoading() || conversationsLoadingMore() || conversationsCursor() === null)
      return;
    const seq = conversationsSeq;
    conversationsLoadingMore.set(true);
    conversationsError.set(null);
    try {
      const page = await listConversations({
        cursor: conversationsCursor(),
        limit: PAGE_LIMIT,
      });
      if (seq !== conversationsSeq) return;
      const seen = new Set(conversations().map((item) => item.id));
      conversations.set([...conversations(), ...page.items.filter((item) => !seen.has(item.id))]);
      conversationsCursor.set(page.next_cursor);
    } catch (error) {
      if (seq === conversationsSeq) conversationsError.set(errorText(error));
    } finally {
      if (seq === conversationsSeq) conversationsLoadingMore.set(false);
    }
  }

  async function refreshConversationsQuiet(): Promise<void> {
    const seq = conversationsSeq;
    const client = await localClientForSession();
    try {
      if (client !== null) {
        await refreshConversationsQuietWithLocal(client, {
          route,
          items: conversations,
          cursor: conversationsCursor,
          isCurrent: () => seq === conversationsSeq,
        });
        return;
      }
      const page = await listConversations({ limit: PAGE_LIMIT });
      const name = route().name;
      if (
        seq !== conversationsSeq ||
        (name !== "messages" && name !== "conversation" && name !== "notices" && name !== "notice")
      ) {
        return;
      }
      const firstIds = new Set(page.items.map((item) => item.id));
      const rest =
        conversationsCursor() === null
          ? []
          : conversations().filter((item) => !firstIds.has(item.id));
      conversations.set([...page.items, ...rest]);
      if (conversationsCursor() === null) conversationsCursor.set(page.next_cursor);
    } catch {
      // Foreground refresh keeps the last good list.
    }
  }

  async function refreshConversationsFullQuiet(): Promise<void> {
    if (session() === null) return;
    const seq = conversationsSeq;
    const client = await localClientForSession();
    if (client === null || !localLifecycle.isCurrent(client)) return;
    await refreshConversationsFullWithLocal(client, {
      route,
      items: conversations,
      cursor: conversationsCursor,
      isCurrent: () => seq === conversationsSeq && localLifecycle.isCurrent(client),
      isClientCurrent: () => localLifecycle.isCurrent(client),
      markConversationGone,
      refreshOutbox: (outboxClient) => localLifecycle.refreshOutbox(outboxClient),
    });
  }

  function ensureConversationsForPane(): void {
    if (session() !== null && conversations().length === 0 && !conversationsLoading()) {
      void loadConversations(true);
    }
  }

  function resetConversationTransient(): void {
    composerText.set("");
    sendBusy.set(false);
    sendError.set(null);
    failedSend.set(null);
    announcementEditorOpen.set(false);
    announcementDraft.set("");
    announcementBusy.set(false);
    announcementError.set(null);
    withdrawDialogOpen.set(false);
    directContextId.set(null);
    directContextActivity.set(null);
    directContextRequested = null;
    directContextSeq++;
  }

  function markConversationGone(id: string): void {
    const prev = conversation();
    const listed = conversations().find((item) => item.id === id) ?? null;
    conversationLostKind.set(prev?.kind ?? listed?.kind ?? null);
    conversationLostActivityId.set(prev?.activity_id ?? listed?.activity_id ?? null);
    conversationAccessLost.set(true);
    conversationError.set(null);
    conversation.set(null);
    messages.set([]);
    messagesCursor.set(null);
    messagesLoading.set(false);
    messagesLoadingOlder.set(false);
    messagesError.set(null);
    composerText.set("");
    sendBusy.set(false);
    sendError.set(null);
    failedSend.set(null);
    announcementEditorOpen.set(false);
    withdrawDialogOpen.set(false);
    conversations.set(conversations().filter((item) => item.id !== id));
    localLifecycle.forgetConversation(id);
    void refreshUnread();
  }

  function handleConversationError(id: string, error: unknown): void {
    if (error instanceof ApiError && error.code === "unauthenticated") {
      session.set(null);
      navigate({ name: "login", next: routeToPath(route()), oauthQuery: null, mode: "sign-in" });
      return;
    }
    if (error instanceof ApiError && (error.status === 404 || error.code === "not_found")) {
      markConversationGone(id);
      return;
    }
    conversationError.set(errorText(error));
  }

  function ensureDirectContext(conv: Conversation, items: Message[]): void {
    if (conv.kind !== "direct") {
      directContextId.set(null);
      directContextActivity.set(null);
      directContextRequested = null;
      return;
    }
    let context: string | null = null;
    for (const item of items) {
      if (item.kind === "dm_request" && item.context_activity_id) {
        context = item.context_activity_id;
        break;
      }
      if (item.context_activity_id) context = item.context_activity_id;
    }
    if (context === null) {
      directContextId.set(null);
      directContextActivity.set(null);
      directContextRequested = null;
      return;
    }
    if (directContextRequested === context) return;
    directContextRequested = context;
    directContextId.set(context);
    directContextActivity.set(null);
    const seq = ++directContextSeq;
    void getActivity(context)
      .then((activity) => {
        if (seq === directContextSeq && directContextId() === context) {
          directContextActivity.set(activity);
        }
      })
      .catch(() => undefined);
  }

  async function advanceRead(conv: Conversation, lastMessageId: string): Promise<void> {
    if (conv.last_read_message_id === lastMessageId) return;
    const joinNo = conv.kind === "activity_group" ? (conv.membership?.join_no ?? null) : null;
    try {
      const result = await markConversationRead(conv.id, lastMessageId, joinNo);
      const readId = result.last_read_message_id ?? lastMessageId;
      const current = conversation();
      if (current && current.id === conv.id) {
        conversation.set({
          ...current,
          last_read_message_id: readId,
          unread_count: result.unread_count,
          first_unread_message_id: result.unread_count > 0 ? current.first_unread_message_id : null,
        });
      }
      conversations.set(
        conversations().map((item) =>
          item.id === conv.id
            ? {
                ...item,
                last_read_message_id: readId,
                unread_count: result.unread_count,
              }
            : item,
        ),
      );
      localLifecycle.cacheReadConversation(
        conversation()?.id === conv.id ? conversation()! : conv,
        readId,
        result.unread_count,
      );
      void refreshUnread();
    } catch (error) {
      if (error instanceof ApiError && error.code === "stale_membership") {
        await reloadConversationFresh(conv.id);
      } else if (
        error instanceof ApiError &&
        (error.status === 404 || error.code === "not_found")
      ) {
        markConversationGone(conv.id);
      }
    }
  }

  async function loadMessagesFirst(conv: Conversation, cseq: number, mseq: number): Promise<void> {
    messagesLoading.set(true);
    messagesError.set(null);
    try {
      const page = await listMessages(conv.id, { limit: 30 });
      if (cseq !== conversationSeq || mseq !== messagesSeq) return;
      messages.set(page.items);
      messagesCursor.set(page.next_cursor);
      messagesLoading.set(false);
      ensureDirectContext(conv, page.items);
      const latest = page.items.length > 0 ? page.items[page.items.length - 1] : null;
      if (latest) void advanceRead(conv, latest.id);
    } catch (error) {
      if (cseq !== conversationSeq || mseq !== messagesSeq) return;
      messagesLoading.set(false);
      if (error instanceof ApiError && error.code === "unauthenticated") {
        session.set(null);
        navigate({ name: "login", next: routeToPath(route()), oauthQuery: null, mode: "sign-in" });
        return;
      }
      if (error instanceof ApiError && (error.status === 404 || error.code === "not_found")) {
        markConversationGone(conv.id);
        return;
      }
      messagesError.set(errorText(error));
    }
  }

  async function reloadConversationFresh(id: string): Promise<void> {
    if (session() === null) return;
    const seq = ++conversationSeq;
    const mseq = ++messagesSeq;
    const client = await localClientForSession();
    if (seq !== conversationSeq) return;
    if (client !== null) {
      await reloadConversationWithLocal(
        client,
        id,
        conversationLocalView,
        () => seq === conversationSeq,
        () => mseq === messagesSeq,
      );
      return;
    }
    try {
      const fresh = await getConversation(id);
      if (seq !== conversationSeq) return;
      conversation.set(fresh);
      conversationError.set(null);
      conversationAccessLost.set(false);
      await loadMessagesFirst(fresh, seq, mseq);
    } catch (error) {
      if (seq !== conversationSeq) return;
      if (error instanceof ApiError && (error.status === 404 || error.code === "not_found")) {
        markConversationGone(id);
      } else if (error instanceof ApiError && error.code === "stale_membership") {
        try {
          const again = await getConversation(id);
          if (seq === conversationSeq) {
            conversation.set(again);
            await loadMessagesFirst(again, seq, mseq);
          }
        } catch (retryError) {
          if (seq === conversationSeq) handleConversationError(id, retryError);
        }
      } else {
        handleConversationError(id, error);
      }
    }
  }

  async function loadConversation(id: string): Promise<void> {
    if (session() === null) return;
    const seq = ++conversationSeq;
    const mseq = ++messagesSeq;
    conversation.set(null);
    messages.set([]);
    messagesCursor.set(null);
    conversationLoading.set(true);
    conversationError.set(null);
    conversationAccessLost.set(false);
    conversationLostKind.set(null);
    conversationLostActivityId.set(null);
    messagesError.set(null);
    messagesLoading.set(false);
    messagesLoadingOlder.set(false);
    resetConversationTransient();
    const client = await localClientForSession();
    if (seq !== conversationSeq) return;
    if (client !== null) {
      await loadConversationWithLocal(
        client,
        id,
        conversationLocalView,
        () => seq === conversationSeq,
        () => mseq === messagesSeq,
      );
      return;
    }
    try {
      const fresh = await getConversation(id);
      if (seq !== conversationSeq) return;
      conversation.set(fresh);
      conversationLoading.set(false);
      await loadMessagesFirst(fresh, seq, mseq);
    } catch (error) {
      if (seq !== conversationSeq) return;
      conversationLoading.set(false);
      handleConversationError(id, error);
    }
  }

  async function loadOlderMessages(): Promise<void> {
    const conv = conversation();
    const cursor = messagesCursor();
    if (!conv || cursor === null || messagesLoading() || messagesLoadingOlder()) return;
    const seq = conversationSeq;
    const mseq = messagesSeq;
    messagesLoadingOlder.set(true);
    messagesError.set(null);
    const client = await localClientForSession();
    if (seq !== conversationSeq || mseq !== messagesSeq) return;
    if (client !== null) {
      await loadOlderMessagesWithLocal(
        client,
        conv.id,
        cursor,
        conversationLocalView,
        () => seq === conversationSeq && mseq === messagesSeq,
      );
      return;
    }
    try {
      const page = await listMessages(conv.id, { before: cursor, limit: 30 });
      if (seq !== conversationSeq || mseq !== messagesSeq) return;
      const seen = new Set(messages().map((item) => item.id));
      messages.set([...page.items.filter((item) => !seen.has(item.id)), ...messages()]);
      messagesCursor.set(page.next_cursor);
    } catch (error) {
      if (seq !== conversationSeq || mseq !== messagesSeq) return;
      if (error instanceof ApiError && (error.status === 404 || error.code === "not_found")) {
        markConversationGone(conv.id);
      } else {
        messagesError.set(errorText(error));
      }
    } finally {
      if (seq === conversationSeq && mseq === messagesSeq) {
        messagesLoadingOlder.set(false);
      }
    }
  }

  async function refreshConversationQuiet(id: string): Promise<void> {
    const seq = conversationSeq;
    const mseq = messagesSeq;
    const client = await localClientForSession();
    if (seq !== conversationSeq || mseq !== messagesSeq) return;
    if (client !== null) {
      await refreshConversationQuietWithLocal(
        client,
        id,
        conversationLocalView,
        () => seq === conversationSeq && mseq === messagesSeq,
      );
      return;
    }
    try {
      const fresh = await getConversation(id);
      if (seq !== conversationSeq || mseq !== messagesSeq) return;
      const cur = route();
      if (cur.name !== "conversation" || cur.id !== id) return;
      conversation.set(fresh);
      const current = messages();
      const latest = current.length > 0 ? current[current.length - 1] : null;
      if (latest === null) {
        await loadMessagesFirst(fresh, seq, mseq);
        return;
      }
      const appended: Message[] = [];
      let after: string | null = latest.id;
      let guard = 0;
      while (after !== null && guard < 10) {
        guard++;
        const page = await listMessages(id, { after, limit: 50 });
        if (seq !== conversationSeq || mseq !== messagesSeq) return;
        if (page.items.length > 0) appended.push(...page.items);
        if (page.next_cursor === null || page.items.length === 0) break;
        after = page.next_cursor;
      }
      if (appended.length > 0) {
        const seen = new Set(current.map((item) => item.id));
        const merged = [...current, ...appended.filter((item) => !seen.has(item.id))];
        messages.set(merged);
        ensureDirectContext(fresh, merged);
        const last = merged.length > 0 ? merged[merged.length - 1] : null;
        if (last) void advanceRead(fresh, last.id);
      }
    } catch (error) {
      if (seq !== conversationSeq || mseq !== messagesSeq) return;
      if (error instanceof ApiError && (error.status === 404 || error.code === "not_found")) {
        if (route().name === "conversation") markConversationGone(id);
      }
    }
  }

  function directAwaitingReply(conv: Conversation): boolean {
    if (conv.kind !== "direct" || conv.can_send || conv.blocked_by_me || conv.blocked_me) {
      return false;
    }
    const me = session()?.id ?? null;
    if (me === null) return false;
    const items = messages();
    const request =
      items.find((item) => item.kind === "dm_request" && item.sender?.user_id === me) ?? null;
    if (request === null) return false;
    const peerId = conv.peer?.user_id ?? null;
    const replied = items.some((item) => {
      if (item.kind === "dm_request") return false;
      if (item.sender?.user_id === me) return false;
      return peerId === null || item.sender?.user_id === peerId;
    });
    return !replied;
  }

  function canCompose(conv: Conversation | null): boolean {
    if (!conv) return false;
    if (conv.kind === "activity_group") {
      return conv.can_send && !conv.read_only;
    }
    if (conv.blocked_by_me || conv.blocked_me) return false;
    if (directAwaitingReply(conv)) return false;
    return conv.can_send;
  }

  async function deliverMessage(opKey: string, body: string): Promise<void> {
    const conv = conversation();
    if (!conv) return;
    const id = conv.id;
    const seq = conversationSeq;
    sendBusy.set(true);
    sendError.set(null);
    try {
      const result = await sendMessage(id, {
        op_key: opKey,
        body,
        context_activity_id: null,
      });
      if (seq !== conversationSeq || conversation()?.id !== id) {
        sendBusy.set(false);
        return;
      }
      const current = messages();
      if (!current.some((item) => item.id === result.message.id)) {
        messages.set([...current, result.message]);
      }
      if (composerText().trim() === body) composerText.set("");
      failedSend.set(null);
      sendBusy.set(false);
      const freshConv = conversation();
      if (freshConv) {
        const preview = {
          id: result.message.id,
          kind: result.message.kind,
          preview: result.message.body ?? "",
          sender_nickname: result.message.sender?.nickname ?? null,
          created_at: result.message.created_at,
        };
        conversation.set({ ...freshConv, last_message: preview });
        conversations.set(
          conversations().map((item) =>
            item.id === id ? { ...item, last_message: preview } : item,
          ),
        );
      }
      void refreshUnread();
    } catch (error) {
      if (seq !== conversationSeq || conversation()?.id !== id) {
        sendBusy.set(false);
        return;
      }
      sendBusy.set(false);
      if (error instanceof ApiError) {
        if (error.code === "unauthenticated") {
          session.set(null);
          navigate({
            name: "login",
            next: routeToPath(route()),
            oauthQuery: null,
            mode: "sign-in",
          });
          return;
        }
        if (
          error.code === "stale_membership" ||
          error.code === "group_read_only" ||
          error.code === "blocked" ||
          error.code === "awaiting_reply" ||
          error.code === "dm_request_required"
        ) {
          sendError.set(errorMessage(error.code));
          await reloadConversationFresh(id);
          return;
        }
        if (error.code === "op_key_conflict") {
          failedSend.set(null);
          sendError.set(errorMessage(error.code));
          return;
        }
        if (error.status >= 500) {
          failedSend.set({ opKey, body, message: errorMessage(error.code) });
          sendError.set(PHASE2_COPY.sendFailedTitle);
          return;
        }
        sendError.set(errorMessage(error.code));
        return;
      }
      // Transport failure: keep the original text and retry the same op_key.
      failedSend.set({ opKey, body, message: errorText(error) });
      sendError.set(PHASE2_COPY.sendFailedTitle);
    }
  }

  function submitMessage(): void {
    if (sendBusy()) return;
    const conv = conversation();
    if (!conv || !canCompose(conv)) return;
    const body = composerText().trim();
    if (body.length === 0) return;
    if (body.length > 2000) {
      sendError.set("消息最长 2000 字");
      return;
    }
    const client = localLifecycle.current();
    if (client !== null) {
      void submitMessageViaOutbox(client, conv.id, body);
      return;
    }
    const pending = failedSend();
    if (pending && pending.body === body) {
      void deliverMessage(pending.opKey, pending.body);
      return;
    }
    failedSend.set(null);
    void deliverMessage(newRequestKey(), body);
  }

  async function submitMessageViaOutbox(
    client: LocalStoreClient,
    conversationId: string,
    body: string,
  ): Promise<void> {
    sendError.set(null);
    failedSend.set(null);
    try {
      await localLifecycle.submitMessage(client, conversationId, body, () => {
        if (composerText().trim() === body) composerText.set("");
      });
    } catch (error) {
      sendError.set(errorText(error));
    }
  }

  async function retryOutbox(item: OutboxItem): Promise<void> {
    await localLifecycle.retryOutbox(item);
  }

  async function discardOutbox(item: OutboxItem): Promise<void> {
    await localLifecycle.discardOutbox(item);
  }

  function retryFailedSend(): void {
    const pending = failedSend();
    if (!pending || sendBusy()) return;
    void deliverMessage(pending.opKey, pending.body);
  }

  function openAnnouncementEditor(): void {
    const conv = conversation();
    if (!conv || conv.kind !== "activity_group" || !conv.can_change_announcement) return;
    announcementDraft.set(conv.announcement?.body ?? "");
    announcementError.set(null);
    announcementEditorOpen.set(true);
  }

  function closeAnnouncementEditor(): void {
    if (announcementBusy()) return;
    announcementEditorOpen.set(false);
    announcementError.set(null);
    withdrawDialogOpen.set(false);
  }

  async function saveAnnouncement(): Promise<void> {
    const conv = conversation();
    if (!conv || announcementBusy()) return;
    const body = announcementDraft().trim();
    if (body.length === 0 || body.length > 500) {
      announcementError.set(PHASE2_COPY.announcementEmptyError);
      return;
    }
    announcementBusy.set(true);
    announcementError.set(null);
    try {
      const updated = await updateConversationAnnouncement(conv.id, body);
      const current = conversation();
      if (current && current.id === conv.id) conversation.set(updated);
      announcementEditorOpen.set(false);
      await reloadConversationFresh(conv.id);
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.code === "unauthenticated") {
          session.set(null);
          navigate({
            name: "login",
            next: routeToPath(route()),
            oauthQuery: null,
            mode: "sign-in",
          });
          return;
        }
        if (error.code === "group_read_only") {
          announcementEditorOpen.set(false);
          await reloadConversationFresh(conv.id);
          return;
        }
        if (error.code === "validation_failed") {
          announcementError.set(PHASE2_COPY.announcementEmptyError);
          return;
        }
        announcementError.set(errorMessage(error.code));
        return;
      }
      announcementError.set("网络异常，请稍后重试");
    } finally {
      announcementBusy.set(false);
    }
  }

  function askWithdrawAnnouncement(): void {
    if (announcementBusy() || !conversation()?.announcement) return;
    announcementError.set(null);
    withdrawDialogOpen.set(true);
  }

  async function confirmWithdrawAnnouncement(): Promise<void> {
    const conv = conversation();
    if (!conv || announcementBusy()) return;
    announcementBusy.set(true);
    announcementError.set(null);
    try {
      const updated = await updateConversationAnnouncement(conv.id, null);
      const current = conversation();
      if (current && current.id === conv.id) conversation.set(updated);
      withdrawDialogOpen.set(false);
      announcementEditorOpen.set(false);
      await reloadConversationFresh(conv.id);
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.code === "unauthenticated") {
          session.set(null);
          navigate({
            name: "login",
            next: routeToPath(route()),
            oauthQuery: null,
            mode: "sign-in",
          });
          return;
        }
        if (error.code === "group_read_only") {
          withdrawDialogOpen.set(false);
          announcementEditorOpen.set(false);
          await reloadConversationFresh(conv.id);
          return;
        }
        announcementError.set(errorMessage(error.code));
        return;
      }
      announcementError.set("网络异常，请稍后重试");
    } finally {
      announcementBusy.set(false);
    }
  }

  async function unblockPeer(peerId: string): Promise<void> {
    const conv = conversation();
    try {
      await unblockUser(peerId);
      if (conv && conversation()?.id === conv.id) {
        await reloadConversationFresh(conv.id);
      }
      void refreshUnread();
    } catch (error) {
      if (error instanceof ApiError && error.code === "unauthenticated") {
        session.set(null);
        navigate({ name: "login", next: routeToPath(route()), oauthQuery: null, mode: "sign-in" });
        return;
      }
      sendError.set(error instanceof ApiError ? errorMessage(error.code) : "网络异常，请稍后重试");
    }
  }

  async function loadNotices(reset: boolean): Promise<void> {
    if (session() === null) return;
    if (reset) {
      const seq = ++noticesSeq;
      noticesLoading.set(true);
      noticesError.set(null);
      noticesReadAllDone.set(false);
      noticesCursor.set(null);
      const client = await localClientForSession();
      if (seq !== noticesSeq) return;
      if (client !== null) {
        await loadNoticesWithLocal(client, noticesLocalView, () => seq === noticesSeq);
        return;
      }
      try {
        const page = await listNotices({ limit: PAGE_LIMIT });
        if (seq !== noticesSeq) return;
        notices.set(page.items);
        noticesCursor.set(page.next_cursor);
        noticesUnreadCount.set(page.unread_count);
        const currentUnread = unread();
        unread.set({
          ...currentUnread,
          notices: page.unread_count,
          total: currentUnread.direct + currentUnread.activity_group + page.unread_count,
        });
      } catch (error) {
        if (seq !== noticesSeq) return;
        noticesError.set(errorText(error));
      } finally {
        if (seq === noticesSeq) noticesLoading.set(false);
      }
      return;
    }
    if (noticesLoading() || noticesLoadingMore() || noticesCursor() === null) return;
    const seq = noticesSeq;
    noticesLoadingMore.set(true);
    noticesError.set(null);
    const client = await localClientForSession();
    if (seq !== noticesSeq) return;
    if (client !== null) {
      await loadMoreNoticesWithLocal(
        client,
        noticesCursor(),
        noticesLocalView,
        () => seq === noticesSeq,
      );
      return;
    }
    try {
      const page = await listNotices({ cursor: noticesCursor(), limit: PAGE_LIMIT });
      if (seq !== noticesSeq) return;
      const seen = new Set(notices().map((item) => item.id));
      notices.set([...notices(), ...page.items.filter((item) => !seen.has(item.id))]);
      noticesCursor.set(page.next_cursor);
      noticesUnreadCount.set(page.unread_count);
    } catch (error) {
      if (seq === noticesSeq) noticesError.set(errorText(error));
    } finally {
      if (seq === noticesSeq) noticesLoadingMore.set(false);
    }
  }

  async function refreshNoticesQuiet(): Promise<void> {
    const seq = noticesSeq;
    const client = await localClientForSession();
    if (seq !== noticesSeq) return;
    if (client !== null) {
      await refreshNoticesQuietWithLocal(client, noticesLocalView, () => seq === noticesSeq);
      return;
    }
    try {
      const page = await listNotices({ limit: PAGE_LIMIT });
      if (seq !== noticesSeq) return;
      const firstIds = new Set(page.items.map((item) => item.id));
      const rest =
        noticesCursor() === null ? [] : notices().filter((item) => !firstIds.has(item.id));
      notices.set([...page.items, ...rest]);
      if (noticesCursor() === null) noticesCursor.set(page.next_cursor);
      noticesUnreadCount.set(page.unread_count);
      const currentUnread = unread();
      unread.set({
        ...currentUnread,
        notices: page.unread_count,
        total: currentUnread.direct + currentUnread.activity_group + page.unread_count,
      });
    } catch {
      // Foreground refresh keeps the last good notices.
    }
  }

  async function markNoticeReadById(item: Notice): Promise<void> {
    const wasUnread = item.read_at === null;
    const client = localLifecycle.current();
    try {
      const result = await markNoticeRead(item.id);
      const readAt = result.read_at ?? new Date().toISOString();
      await localLifecycle.cacheNoticeRead(client, item.id, readAt, () =>
        Math.max(0, noticesUnreadCount() - (wasUnread ? 1 : 0)),
      );
      const current = noticeDetail();
      if (current && current.id === item.id && current.read_at === null) {
        noticeDetail.set({ ...current, read_at: readAt });
      }
      notices.set(
        notices().map((entry) =>
          entry.id === item.id && entry.read_at === null ? { ...entry, read_at: readAt } : entry,
        ),
      );
      if (wasUnread) {
        const remaining = Math.max(0, noticesUnreadCount() - 1);
        noticesUnreadCount.set(remaining);
        const currentUnread = unread();
        unread.set({
          ...currentUnread,
          notices: remaining,
          total: currentUnread.direct + currentUnread.activity_group + remaining,
        });
      }
    } catch {
      // Keep the manual "标为已读" button available for a retry.
    }
  }

  async function loadNotice(id: string): Promise<void> {
    if (session() === null) return;
    const seq = ++noticeSeq;
    noticeDetail.set(null);
    noticeActivity.set(null);
    noticeLoading.set(true);
    noticeError.set(null);
    const client = await localClientForSession();
    if (seq !== noticeSeq) return;
    await loadNoticeWithLocal(client, id, {
      noticeDetail,
      noticeActivity,
      noticeLoading,
      noticeError,
      markNoticeReadById: (item) => {
        void markNoticeReadById(item);
      },
      isCurrent: () => seq === noticeSeq,
      onUnauthenticated: () => {
        session.set(null);
        navigate({
          name: "login",
          next: routeToPath(route()),
          oauthQuery: null,
          mode: "sign-in",
        });
      },
    });
  }

  async function readAllNotices(): Promise<void> {
    if (session() === null) return;
    noticesError.set(null);
    const client = localLifecycle.current();
    try {
      await markAllNoticesRead();
      const now = new Date().toISOString();
      await localLifecycle.cacheAllNoticesRead(client, now);
      notices.set(
        notices().map((item) => (item.read_at === null ? { ...item, read_at: now } : item)),
      );
      const current = noticeDetail();
      if (current && current.read_at === null) noticeDetail.set({ ...current, read_at: now });
      noticesUnreadCount.set(0);
      const currentUnread = unread();
      unread.set({
        ...currentUnread,
        notices: 0,
        total: currentUnread.direct + currentUnread.activity_group,
      });
      noticesReadAllDone.set(true);
    } catch (error) {
      noticesError.set(errorText(error));
    }
  }

  async function loadAskHost(activityId: string): Promise<void> {
    if (session() === null) return;
    const seq = ++askSeq;
    askActivity.set(null);
    askActivityLoading.set(true);
    askActivityError.set(null);
    askBody.set("");
    askError.set(null);
    askBusy.set(false);
    askFailed.set(null);
    const client = await localClientForSession();
    if (seq !== askSeq) return;
    await loadAskHostWithLocal(client, activityId, {
      askActivity,
      askActivityLoading,
      askActivityError,
      isCurrent: () => seq === askSeq,
      onUnauthenticated: () => {
        session.set(null);
        navigate({
          name: "login",
          next: `/activities/${encodeURIComponent(activityId)}`,
          oauthQuery: null,
          mode: "sign-in",
        });
      },
    });
  }

  async function submitAskHost(): Promise<void> {
    const cur = route();
    if (askActivityLoading() || askBusy()) return;
    if (cur.name !== "ask_host") return;
    const body = askBody().trim();
    if (body.length === 0) {
      askError.set("请先写下想确认的问题");
      return;
    }
    if (body.length > 2000) {
      askError.set("消息最长 2000 字");
      return;
    }
    const client = localLifecycle.current();
    if (client !== null) {
      askBusy.set(true);
      askError.set(null);
      try {
        await localLifecycle.submitAskHost(client, cur.activityId, body, () => {
          if (askBody().trim() === body) askBody.set("");
          askFailed.set(null);
        });
      } catch (error) {
        askError.set(errorText(error));
      } finally {
        askBusy.set(false);
      }
      return;
    }
    const pending = askFailed();
    const opKey = pending && pending.body === body ? pending.opKey : newRequestKey();
    askBusy.set(true);
    askError.set(null);
    try {
      const result = await askHost(cur.activityId, opKey, body);
      askBusy.set(false);
      askFailed.set(null);
      navigate({ name: "conversation", id: result.conversation_id });
    } catch (error) {
      askBusy.set(false);
      if (error instanceof ApiError) {
        if (error.code === "unauthenticated") {
          session.set(null);
          navigate({
            name: "login",
            next: `/activities/${encodeURIComponent(cur.activityId)}`,
            oauthQuery: null,
            mode: "sign-in",
          });
          return;
        }
        if (error.code === "awaiting_reply") {
          askError.set(PHASE2_COPY.awaitingReply);
          return;
        }
        if (error.status >= 500) {
          askFailed.set({ opKey, body });
          askError.set(`${PHASE2_COPY.askFirstFailed}\n${PHASE2_COPY.askFirstFailedBody}`);
          return;
        }
        askError.set(errorMessage(error.code));
        return;
      }
      askFailed.set({ opKey, body });
      askError.set(`${PHASE2_COPY.askFirstFailed}\n${PHASE2_COPY.askFirstFailedBody}`);
    }
  }

  async function runVerifyEmail(token: string | null): Promise<void> {
    const seq = ++verifySeq;
    if (token === null || token.length === 0) {
      verifyPhase.set("missing");
      return;
    }
    verifyPhase.set("loading");
    try {
      await verifyEmailToken(token);
      if (seq !== verifySeq) return;
      verifyPhase.set("success");
    } catch (error) {
      if (seq !== verifySeq) return;
      if (error instanceof ApiError) {
        const code = error.code.toLowerCase();
        const detail = `${String(error.problem?.title ?? "")} ${String(
          error.problem?.detail ?? "",
        )}`.toLowerCase();
        if (
          error.status === 401 ||
          code.includes("expired") ||
          detail.includes("expired") ||
          detail.includes("过期")
        ) {
          verifyPhase.set("expired");
        } else if (error.status === 400 || error.status === 404 || code.includes("invalid")) {
          verifyPhase.set("invalid");
        } else {
          verifyPhase.set("network");
        }
      } else {
        verifyPhase.set("network");
      }
    }
  }

  function startResetPassword(token: string | null): void {
    resetSeq++;
    resetToken.set(token);
    resetPasswordValue.set("");
    resetConfirmValue.set("");
    resetBusy.set(false);
    resetError.set(null);
    resetPhase.set(token !== null && token.length > 0 ? "form" : "missing");
  }

  async function submitResetPassword(): Promise<void> {
    const token = resetToken();
    if (token === null || token.length === 0 || resetBusy()) return;
    const value = resetPasswordValue();
    const confirmation = resetConfirmValue();
    resetError.set(null);
    if (value.length < 8) {
      resetError.set(PHASE2_COPY.resetTooShort);
      return;
    }
    if (value.length > 128) {
      resetError.set("密码不能超过 128 位");
      return;
    }
    if (value !== confirmation) {
      resetError.set(PHASE2_COPY.resetMismatch);
      return;
    }
    const seq = resetSeq;
    resetBusy.set(true);
    try {
      await resetPasswordWithToken(token, value);
      if (seq !== resetSeq) return;
      resetPasswordValue.set("");
      resetConfirmValue.set("");
      resetPhase.set("success");
    } catch (error) {
      if (seq !== resetSeq) return;
      if (error instanceof ApiError) {
        const code = error.code.toLowerCase();
        const detail = `${String(error.problem?.title ?? "")} ${String(
          error.problem?.detail ?? "",
        )}`.toLowerCase();
        if (
          error.status === 401 ||
          code.includes("expired") ||
          detail.includes("expired") ||
          detail.includes("过期")
        ) {
          resetPhase.set("expired");
        } else if (error.status === 404 || code.includes("invalid")) {
          resetPhase.set("invalid");
        } else if (error.status === 400 || code === "validation_failed") {
          // Replaying a consumed or expired reset token is a validation error.
          resetPhase.set("expired");
        } else if (error.status === 429) {
          resetError.set(errorMessage(error.code));
        } else {
          resetError.set(errorMessage(error.code));
        }
      } else {
        resetError.set("网络异常，请稍后重试");
      }
    } finally {
      if (seq === resetSeq) resetBusy.set(false);
    }
  }

  async function pollForeground(): Promise<void> {
    if (pollingForeground || session() === null) return;
    pollingForeground = true;
    try {
      localLifecycle.flushForeground();
      void refreshUnread();
      const cur = route();
      if (cur.name === "messages") {
        await refreshConversationsQuiet();
      } else if (cur.name === "conversation") {
        await Promise.all([refreshConversationQuiet(cur.id), refreshConversationsQuiet()]);
      } else if (cur.name === "notices") {
        await Promise.all([refreshNoticesQuiet(), refreshConversationsQuiet()]);
      } else if (cur.name === "notice") {
        await Promise.all([refreshNoticesQuiet(), refreshConversationsQuiet()]);
        const current = noticeDetail();
        if (current) {
          try {
            const fresh = await getNotice(current.id);
            const now = noticeDetail();
            if (now && now.id === fresh.id) noticeDetail.set(fresh);
          } catch {
            // Keep the current notice; the next poll tries again.
          }
          try {
            const activity = await getActivity(current.activity.id);
            const now = noticeDetail();
            if (now && now.id === current.id) noticeActivity.set(activity);
          } catch {
            // The activity snapshot stays on screen.
          }
        }
      }
    } finally {
      pollingForeground = false;
    }
  }

  // ---- Consent (Phase 0, docs/design-oauth-consent.md) ------------------

  function resetConsent(): void {
    consentGeneration.set(consentGeneration() + 1);
    consentBusy.set(false);
    consentAction.set(null);
    consentError.set(null);
  }

  async function loadConsent(oauthQuery: string | null): Promise<void> {
    const generation = consentGeneration() + 1;
    consentGeneration.set(generation);
    const stillHere = (): boolean =>
      route().name === "consent" && consentGeneration() === generation;
    consentError.set(null);
    consentBusy.set(false);
    consentAction.set(null);
    consent.set({ phase: "loading" });

    const info = parseOAuthQuery(oauthQuery);
    if (!oauthQuery || info === null || !info.clientId || !info.redirectUri) {
      consent.set({ phase: "expired" });
      return;
    }
    // Defense in depth (design §5/§6.4): block a foreign callback before any
    // consent submission can be made from this page.
    if (!isAllowedRedirectUri(info.redirectUri)) {
      consent.set({ phase: "abnormal" });
      return;
    }
    if (isOAuthQueryExpired(info)) {
      consent.set({ phase: "expired" });
      return;
    }

    let sessionResult;
    try {
      sessionResult = await getWebSession();
    } catch (error) {
      if (!stillHere()) return;
      const failure = failureOf(error);
      if (failure === "unauthenticated") {
        navigate({ name: "login", next: "/", oauthQuery, mode: "sign-in" });
      } else if (failure === "expired") {
        consent.set({ phase: "expired" });
      } else if (failure === "abnormal") {
        consent.set({ phase: "abnormal" });
      } else {
        consent.set({ phase: "failed" });
      }
      return;
    }
    if (!stillHere()) return;
    if (sessionResult === null) {
      navigate({ name: "login", next: "/", oauthQuery, mode: "sign-in" });
      return;
    }

    let appName = DEFAULT_APP_NAME;
    try {
      const client = await getPublicOAuthClient(info.clientId);
      const name = typeof client.client_name === "string" ? client.client_name.trim() : "";
      if (name.length > 0) appName = name;
    } catch (error) {
      if (!stillHere()) return;
      const failure = failureOf(error);
      if (failure === "unauthenticated") {
        navigate({ name: "login", next: "/", oauthQuery, mode: "sign-in" });
        return;
      }
      if (failure === "expired") {
        consent.set({ phase: "expired" });
        return;
      }
      if (failure === "abnormal") {
        consent.set({ phase: "abnormal" });
        return;
      }
      // The name is decoration: a missing or failed lookup falls back to the
      // generic name and the server still verifies the query on submit.
      appName = DEFAULT_APP_NAME;
    }
    if (!stillHere()) return;

    const user = sessionResult.user;
    const account = user.email || user.nickname || user.name || "";
    consent.set({
      phase: "ready",
      appName,
      redirectUri: info.redirectUri,
      scopes: info.scopes,
      account,
      oauthQuery: info.raw,
      state: info.state,
    });
  }

  async function submitConsent(accept: boolean): Promise<void> {
    const view = consent();
    if (view.phase !== "ready" || consentBusy()) return;
    consentBusy.set(true);
    consentAction.set(accept ? "accept" : "cancel");
    consentError.set(null);
    try {
      const result = await submitOAuthConsent(accept, view.oauthQuery);
      const url = typeof result.url === "string" ? result.url : "";
      if (result.redirect !== true || url.length === 0 || !isAllowedCallbackUrl(url)) {
        consentBusy.set(false);
        consentAction.set(null);
        consentError.set(CONSENT_COPY.submitFailed);
        return;
      }
      const params = new URL(url).searchParams;
      if (accept) {
        const code = params.get("code") ?? "";
        const returnedState = params.get("state");
        if (code.length === 0 || (view.state !== null && returnedState !== view.state)) {
          consentBusy.set(false);
          consentAction.set(null);
          consentError.set(CONSENT_COPY.submitFailed);
          return;
        }
      }
      if (!(await deliverCallback(url))) {
        consentBusy.set(false);
        consentAction.set(null);
        consentError.set(CONSENT_COPY.submitFailed);
        return;
      }
      // The callback URL is now with the system (a new tab or the top-level
      // page hands the scheme to the native app): this page enters a terminal
      // state with no actions and no further requests, so a single-use code
      // cannot be submitted again.
      consentBusy.set(false);
      consentAction.set(null);
      consentError.set(null);
      consent.set({ phase: accept ? "accepted" : "cancelled" });
    } catch (error) {
      const failure = failureOf(error);
      if (failure === "unauthenticated") {
        consentBusy.set(false);
        consentAction.set(null);
        navigate({ name: "login", next: "/", oauthQuery: view.oauthQuery, mode: "sign-in" });
      } else if (failure === "expired") {
        consentBusy.set(false);
        consentAction.set(null);
        consent.set({ phase: "expired" });
      } else if (failure === "abnormal") {
        consentBusy.set(false);
        consentAction.set(null);
        consent.set({ phase: "abnormal" });
      } else {
        consentBusy.set(false);
        consentAction.set(null);
        consentError.set(CONSENT_COPY.submitFailed);
      }
    }
  }

  async function switchAccount(): Promise<void> {
    const view = consent();
    if (view.phase !== "ready" || consentBusy()) return;
    consentBusy.set(true);
    consentError.set(null);
    try {
      await signOutWeb();
      session.set(null);
      clearPrivateState();
      clearUserPreferences();
      preferredCityId.set(null);
      navigate({ name: "login", next: "/", oauthQuery: view.oauthQuery, mode: "sign-in" });
    } catch {
      consentBusy.set(false);
      consentError.set(CONSENT_COPY.submitFailed);
    }
  }

  // ---- Routing ----------------------------------------------------------

  function loginDestination(nextPath: string): Route {
    const target = parseRoute(nextPath);
    if (
      target === null ||
      target.name === "login" ||
      target.name === "consent" ||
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

  async function loadLoginSummary(next: Route & { name: "login" }): Promise<void> {
    if (next.oauthQuery !== null) return;
    const target = parseRoute(next.next);
    if (target === null || target.name !== "activity") {
      loginSummary.set(null);
      return;
    }
    const cached = activityCache[target.id];
    if (cached) {
      loginSummary.set(cached);
      return;
    }
    loginSummary.set(null);
    try {
      const loaded = await getActivity(target.id);
      activityCache[target.id] = loaded;
      const cur = route();
      if (cur.name === "login" && cur.oauthQuery === null && cur.next === next.next) {
        loginSummary.set(loaded);
      }
    } catch {
      // The summary is optional; the login form still works.
    }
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
    else if (next.name === "login") void loadLoginSummary(next);
    else if (next.name === "consent") void loadConsent(next.oauthQuery);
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
    else if (next.name === "verify_email") void runVerifyEmail(next.token);
    else if (next.name === "reset_password") startResetPassword(next.token);
  }

  function navigate(
    input: RouteInput,
    updateAddress = true,
    options: { history?: "push" | "replace"; recordBack?: boolean } = {},
  ): void {
    let next = normalizeRoute(input);
    if (runtime !== null) {
      // Native hosts never show the Web-only identity pages; `/login` renders
      // the in-app form, so any OAuth query is dropped.
      if (isWebOnlyIdentityRoute(next)) return;
      if (next.name === "login" && next.oauthQuery !== null) {
        next = { name: "login", next: next.next, oauthQuery: null, mode: next.mode };
      }
    }
    const previous = route();
    const nextPath = routeToPath(next);
    const previousPath = routeToPath(previous);
    if (options.recordBack !== false) {
      if (!updateAddress || isTopLevelRoute(next) || isIdentityRoute(next)) {
        backStack.set([]);
      } else if (previousPath !== nextPath && !isIdentityRoute(previous)) {
        const stack = backStack();
        const loopAt = stack.findIndex((entry) => routeToPath(entry.route) === nextPath);
        if (loopAt >= 0) {
          backStack.set(stack.slice(0, loopAt));
        } else {
          const entry: BackEntry = {
            route: previous,
            activityId: selectedActivityId(),
            placeId: selectedPlaceId(),
          };
          backStack.set([...stack, entry].slice(-BACK_STACK_LIMIT));
        }
      }
    }
    actionError.set(null);
    notice.set(null);
    loginError.set(null);
    route.set(next);
    resetConsent();
    confirmDialog.set(null);
    shareOpen.set(false);
    shareError.set(null);
    placeShareOpen.set(false);
    placeShareError.set(null);
    closePoster();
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
    announcementEditorOpen.set(false);
    withdrawDialogOpen.set(false);
    announcementError.set(null);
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
    } else if (next.name === "consent") {
      // The consent page keeps its own state until loadConsent resets it.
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

    if (next.name === "login") {
      password.set("");
      loginMode.set(next.mode);
      loginError.set(null);
    }
    if (next.name !== "login") loginSummary.set(null);

    if (updateAddress) writeAddress(nextPath, options.history ?? "push");
    enterRoute(next, previous);
  }

  function goBack(fallback: Route): void {
    const currentPath = routeToPath(route());
    const stack = backStack();
    let index = stack.length - 1;
    while (index >= 0 && routeToPath(stack[index].route) === currentPath) index--;
    if (index < 0) {
      backStack.set([]);
      navigate(fallback, true, { history: "replace", recordBack: false });
      return;
    }
    const target = stack[index];
    backStack.set(stack.slice(0, index));
    navigate(target.route, true, { history: "replace", recordBack: false });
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

  async function submitLogin(): Promise<void> {
    if (loginBusy()) return;
    const current = route();
    const emailValue = email().trim();
    if (emailValue.length === 0 || password().length === 0) {
      loginError.set("请输入邮箱和密码");
      return;
    }
    loginBusy.set(true);
    loginError.set(null);
    try {
      if (runtime !== null) {
        // Native hosts: authenticate in place and continue to `next`.
        if (loginMode() === "sign-up") {
          await runtime.signUpWithPassword(emailValue, password());
        } else {
          await runtime.signInWithPassword(emailValue, password());
        }
        const user = await runtime.getSession();
        session.set(user);
        sessionReady.set(true);
        password.set("");
        const nextPath = current.name === "login" ? current.next : "/";
        navigate(loginDestination(nextPath));
        return;
      }
      const result =
        loginMode() === "sign-up"
          ? await signUpWithEmail(emailValue, password())
          : await signInWithEmail(emailValue, password());
      if (result.user && typeof result.user.id === "string") {
        session.set({
          id: result.user.id,
          email: result.user.email ?? null,
          name: result.user.name ?? null,
          nickname: result.user.nickname ?? null,
        });
        sessionReady.set(true);
      } else {
        void loadSession();
      }
      password.set("");
      if (current.name === "login" && current.oauthQuery !== null) {
        // Native sign-in: never read `next`; continue to consent with the
        // signed query exactly as received.
        navigate({ name: "consent", oauthQuery: current.oauthQuery });
      } else {
        const nextPath = current.name === "login" ? current.next : "/";
        navigate(loginDestination(nextPath));
      }
    } catch (error) {
      loginError.set(errorText(error));
    } finally {
      loginBusy.set(false);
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
      navigate({ name: "login", next: routeToPath(target), oauthQuery: null, mode: "sign-in" });
      return;
    }
    if (key === "trips") {
      tripsWhen.set("upcoming");
      tripsRole.set(null);
    }
    navigate(target);
  }

  // ---- Narrow mobile gestures (#50) --------------------------------------
  // Bottom tab swipes and left-edge back swipes: native phone hosts, narrow
  // layout, no dialog open. Guest Web tab roots also allow swiping between
  // tabs; the browser retains its own back gesture on detail pages.
  type SwipeLatch = "idle" | "rejected" | "claimed";
  const swipe: {
    startX: number;
    startY: number;
    started: boolean;
    lastX: number;
    lastY: number;
    lastTime: number;
    vx: number;
    latch: SwipeLatch;
    kind: "tab" | "back" | null;
    tab: TabKey | null;
    startPath: string;
    token: number;
  } = {
    startX: 0,
    startY: 0,
    started: false,
    lastX: 0,
    lastY: 0,
    lastTime: 0,
    vx: 0,
    latch: "idle",
    kind: null,
    tab: null,
    startPath: "",
    token: 0,
  };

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

  function narrowGestureTabIndex(cur: Route): number {
    if (!isTopLevelRoute(cur)) return -1;
    return GESTURE_TAB_ORDER.indexOf(cur.name as GestureTabKey);
  }

  /**
   * Native main-thread pan activation for the swipe surface: it claims
   * horizontal drags before a pressable card or the vertical scroll view
   * takes them (and cancels the press), and fails vertical drags so lists
   * keep scrolling. On pages with a top back link it only activates from the
   * left edge rightwards; the platform's edge zone is 20 points.
   */
  function narrowPanActivation(): PanActivation | undefined {
    // Headless test engines report platform version "0.0" and have no native
    // pan activation; they take the JS responder path below. Real iOS/Android
    // hosts have an OS version and activate on the main thread.
    if (platform.version === "0.0") return undefined;
    if (!narrowGesturesAllowed() || narrowGestureOverlayOpen()) return undefined;
    const cur = route();
    if (narrowGestureTabIndex(cur) >= 0) {
      return { activeOffsetX: 12, failOffsetY: 10 };
    }
    if (narrowGestureBackAction(cur) !== null) {
      return { activeOffsetX: 12, failOffsetY: 10, direction: "right", edge: "left" };
    }
    return undefined;
  }

  /** The route change the page's own top back link performs, or null when the page has none. */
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

  function swipeWidth(): number {
    const width = windowSize().width;
    return width > 0 ? width : 390;
  }

  /** Blends the pointer's velocity from consecutive move samples (points/s). */
  function swipeSample(event: GestureResponderEvent, release = false): void {
    const dt = event.timestamp - swipe.lastTime;
    if (dt <= 0) return;
    const instant = ((event.pageX - swipe.lastX) / dt) * 1000;
    // On release a finger that rested keeps its last speed only briefly; the
    // lift of a flick comes a frame after its last move and keeps its speed.
    if (release) {
      if (dt > 60) swipe.vx = swipe.vx * 0.2 + instant * 0.8;
      return;
    }
    swipe.vx = swipe.vx * 0.35 + instant * 0.65;
    swipe.lastX = event.pageX;
    swipe.lastY = event.pageY;
    swipe.lastTime = event.timestamp;
  }

  function reboundSwipeDrag(): void {
    swipe.kind = null;
    swipe.tab = null;
    void dragX.timing(0, { duration: 180, easing: Easing.out(Easing.cubic) });
  }

  async function finishSwipe(args: {
    kind: "tab" | "back";
    tab: TabKey | null;
    dx: number;
    vx: number;
    width: number;
    startPath: string;
    token: number;
  }): Promise<void> {
    const unchanged = (): boolean =>
      swipe.token === args.token && routeToPath(route()) === args.startPath;
    const commit =
      passesSwipeCommit({ dx: args.dx, vx: args.vx, width: args.width }) &&
      (args.kind === "tab" ? args.dx !== 0 : args.dx > 0);
    if (!commit || !unchanged()) {
      await dragX.timing(0, { duration: 180, easing: Easing.out(Easing.cubic) });
      return;
    }
    const leftward = args.dx < 0;
    const out = leftward ? -args.width : args.width;
    const slid = await dragX.timing(out, { duration: 160, easing: Easing.in(Easing.cubic) });
    if (!slid.finished || !unchanged()) {
      if (swipe.token === args.token) {
        await dragX.timing(0, { duration: 120, easing: Easing.out(Easing.cubic) });
      }
      return;
    }
    const cur = route();
    if (args.kind === "tab" && args.tab !== null) pressTab(args.tab);
    else if (args.kind === "back") narrowGestureBackAction(cur)?.();
    if (swipe.token !== args.token) return;
    dragX.set(leftward ? args.width * 0.18 : -args.width * 0.18);
    await dragX.timing(0, { duration: 180, easing: Easing.out(Easing.cubic) });
  }

  function swipeTouchStart(event: GestureResponderEvent): void {
    if (event.touches.length > 1) {
      const wasClaimed = swipe.latch === "claimed";
      swipe.latch = "rejected";
      swipe.kind = null;
      swipe.tab = null;
      swipe.started = false;
      if (wasClaimed) {
        swipe.token++;
        void dragX.stop();
        void dragX.timing(0, { duration: 180, easing: Easing.out(Easing.cubic) });
      }
      return;
    }
    swipe.startX = event.pageX;
    swipe.startY = event.pageY;
    swipe.started = true;
    swipe.lastX = event.pageX;
    swipe.lastY = event.pageY;
    swipe.lastTime = event.timestamp;
    swipe.vx = 0;
    swipe.latch = "idle";
    swipe.kind = null;
    swipe.tab = null;
  }

  const narrowSwipeResponder = PanResponder.create({
    onStartShouldSetPanResponderCapture: () => false,
    onStartShouldSetPanResponder: () => false,
    onMoveShouldSetPanResponderCapture: () => false,
    onMoveShouldSetPanResponder: (event, gesture) => {
      if (swipe.latch !== "idle") return false;
      if (!narrowGesturesAllowed() || narrowGestureOverlayOpen() || event.touches.length !== 1) {
        swipe.latch = "rejected";
        return false;
      }
      const startX = swipe.started ? swipe.startX : event.pageX - gesture.dx;
      const startY = swipe.started ? swipe.startY : event.pageY - gesture.dy;
      const cur = route();
      const decision = decideNarrowSwipe({
        startX,
        dx: event.pageX - startX,
        dy: event.pageY - startY,
        tabIndex: narrowGestureTabIndex(cur),
        canEdgeBack: narrowGestureBackAction(cur) !== null,
      });
      if (decision.status === "undecided") return false;
      if (decision.status === "rejected") {
        swipe.latch = "rejected";
        return false;
      }
      swipe.latch = "claimed";
      swipe.kind = decision.status;
      swipe.tab = decision.status === "tab" ? (decision.tab as TabKey) : null;
      swipe.startPath = routeToPath(cur);
      swipe.startX = startX;
      swipe.startY = startY;
      swipe.started = true;
      swipe.lastX = event.pageX;
      swipe.lastY = event.pageY;
      swipe.lastTime = event.timestamp;
      swipe.vx = 0;
      swipe.token++;
      return true;
    },
    onPanResponderGrant: (event) => {
      // With `panActivation` the platform grants the responder directly (the
      // should-set question is skipped); decide from the touch's origin here.
      if (swipe.latch === "idle") {
        const cur = route();
        const startX = swipe.started ? swipe.startX : event.pageX;
        const startY = swipe.started ? swipe.startY : event.pageY;
        const decision = decideNarrowSwipe({
          startX,
          dx: event.pageX - startX,
          dy: event.pageY - startY,
          tabIndex: narrowGestureTabIndex(cur),
          canEdgeBack: narrowGestureBackAction(cur) !== null,
        });
        if (decision.status === "tab" || decision.status === "back") {
          swipe.latch = "claimed";
          swipe.kind = decision.status;
          swipe.tab = decision.status === "tab" ? (decision.tab as TabKey) : null;
          swipe.startPath = routeToPath(cur);
          swipe.startX = startX;
          swipe.startY = startY;
          swipe.started = true;
          swipe.lastX = event.pageX;
          swipe.lastY = event.pageY;
          swipe.lastTime = event.timestamp;
          swipe.vx = 0;
          swipe.token++;
        } else {
          swipe.latch = "rejected";
        }
      }
      if (swipe.latch !== "claimed") return;
      void dragX.stop();
      dragX.set(swipeDragOffset(event.pageX - swipe.startX, swipeWidth()));
    },
    onPanResponderMove: (event) => {
      if (swipe.latch !== "claimed") return;
      swipeSample(event);
      dragX.set(swipeDragOffset(event.pageX - swipe.startX, swipeWidth()));
    },
    onPanResponderRelease: (event) => {
      if (swipe.latch !== "claimed") return;
      swipeSample(event, true);
      const dx = event.pageX - swipe.startX;
      const vx = swipe.vx;
      const kind = swipe.kind;
      const tab = swipe.tab;
      swipe.latch = "rejected";
      swipe.kind = null;
      swipe.tab = null;
      if (kind === null) {
        reboundSwipeDrag();
        return;
      }
      void finishSwipe({
        kind,
        tab,
        dx,
        vx,
        width: swipeWidth(),
        startPath: swipe.startPath,
        token: swipe.token,
      });
    },
    onPanResponderReject: () => {
      swipe.latch = "rejected";
      swipe.kind = null;
      swipe.tab = null;
    },
    onPanResponderTerminate: () => {
      if (swipe.latch !== "claimed") return;
      reboundSwipeDrag();
    },
    onPanResponderTerminationRequest: () => swipe.latch !== "claimed",
  });

  const narrowSwipeHandlers: TouchProps = {
    ...narrowSwipeResponder.panHandlers,
    onTouchStartCapture: swipeTouchStart,
  };

  function publicPathForLogin(): string {
    const cur = route();
    if (mobileGuest() && cur.name === "places" && placesSearchTimer !== null) {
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
      cur.name === "consent" ||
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
    clearPrivateState();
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

  let appBackgrounded = false;
  effect(() => {
    if (runtime === null) return;
    const state = lifecycle();
    if (state !== "active") {
      appBackgrounded = true;
      return;
    }
    if (!appBackgrounded) return;
    appBackgrounded = false;
    untracked(() => {
      void refreshNativeProfile();
    });
  });

  // Desktop guests use the draw pools. D01 uses paginated data for
  // members and narrow guests. Reload on breakpoint changes, return and
  // city switches; never before the session check settles.
  effect(() => {
    const cur = route();
    const ready = sessionReady();
    if (!ready) {
      // Starts on /consent, /verify-email or /reset-password never ran the
      // session check; if the visitor then reaches the shell without signing
      // in, run it now instead of staying on the startup state.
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
    if (previous !== null || id === null) clearPrivateState();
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

  // Foreground polling: visible pages refresh every ~20s; hidden pauses.
  effect(() => {
    const id = session()?.id ?? null;
    const state = lifecycle();
    if (id === null || state !== "active") return;
    const timer = setInterval(() => {
      if (lifecycle() !== "active") return;
      void pollForeground();
    }, FOREGROUND_POLL_MS);
    return () => clearInterval(timer);
  });

  // Returning to the foreground refreshes conversations as a complete
  // snapshot so conversations the server no longer exposes are pruned.
  let conversationsBackgrounded = false;
  effect(() => {
    const state = lifecycle();
    if (state !== "active") {
      conversationsBackgrounded = true;
      return;
    }
    if (!conversationsBackgrounded) return;
    conversationsBackgrounded = false;
    if (session() === null) return;
    untracked(() => {
      void refreshConversationsFullQuiet();
    });
  });

  // Offline hint + automatic send-queue drain when the route returns: the
  // outbox pauses while offline (no failed attempts), and a recovered network
  // flushes due items and refreshes the visible route.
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

  // Hydrate the cached preference from device storage (`nsh/storage`) once at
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
    const state = lifecycle();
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

  // Account appearance sync when returning from the background (all hosts).
  let appearanceBackgrounded = false;
  effect(() => {
    const state = lifecycle();
    if (state !== "active") {
      appearanceBackgrounded = true;
      return;
    }
    if (!appearanceBackgrounded) return;
    appearanceBackgrounded = false;
    const id = session()?.id ?? null;
    if (id !== null) void syncAccountAppearance(id);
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

  if (start.name === "consent") {
    void loadConsent(start.oauthQuery);
  } else if (start.name === "login") {
    void loadSession();
    void loadLoginSummary(start);
  } else if (start.name === "verify_email") {
    void runVerifyEmail(start.token);
  } else if (start.name === "reset_password") {
    startResetPassword(start.token);
  } else {
    void loadSession();
    void catalog.ensureCities().catch(() => undefined);
    enterRoute(start);
  }

  const consentScopes = (): ReturnType<typeof scopeCopy> => {
    const view = consent();
    return view.phase === "ready" ? scopeCopy(view.scopes) : { identity: null, offline: false };
  };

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
    navigate({ name: "login", next: "/", oauthQuery: null, mode: "sign-in" });
  }

  const messagesScreenProps: MessagesScreenProps = {
    route,
    narrow,
    session,
    currentCityId,
    accountNickname,
    activityCache,
    navigate,
    goBack,
    unread,
    conversations,
    conversationsCursor,
    conversationsLoading,
    conversationsLoadingMore,
    conversationsError,
    conversation,
    conversationLoading,
    conversationError,
    conversationAccessLost,
    conversationLostKind,
    conversationLostActivityId,
    messages,
    messagesCursor,
    messagesLoading,
    messagesLoadingOlder,
    messagesError,
    directContextId,
    directContextActivity,
    composerText,
    sendBusy,
    sendError,
    failedSend,
    outboxItems,
    askActivity,
    askActivityLoading,
    askActivityError,
    askBody,
    askBusy,
    askError,
    hasDecoration,
    onLoadConversations: (reset) => loadConversations(reset),
    onLoadConversation: (id) => loadConversation(id),
    onLoadOlderMessages: loadOlderMessages,
    onOpenAnnouncementEditor: openAnnouncementEditor,
    onUnblockPeer: unblockPeer,
    onRetryFailedSend: retryFailedSend,
    onSubmitMessage: submitMessage,
    onRetryOutbox: retryOutbox,
    onDiscardOutbox: discardOutbox,
    onSubmitAskHost: submitAskHost,
    directAwaitingReply,
    canCompose,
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
          <Text class="text-base text-muted-foreground">登录后查看。</Text>
          <View
            testID="require-login"
            role="button"
            onPress={() => {
              const cur = route();
              navigate({
                name: "login",
                next: routeToPath(cur),
                oauthQuery: null,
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
    meScreenProps,
    narrow,
    tags,
    decorations: () => appearanceResolved().decorations,
    discoverFilterState,
    discoverItems,
    tagSheetOpen,
    tagSheetDraft,
    onCloseTagSheet: closeTagSheet,
    onToggleTagSheetDraft: toggleTagSheetDraft,
    onConfirmTagSheet: confirmTagSheet,
    placesTagSheetOpen,
    placesTagSheetDraft,
    onClosePlaceTagSheet: closePlaceTagSheet,
    onTogglePlaceTagSheetDraft: togglePlaceTagSheetDraft,
    onConfirmPlaceTagSheet: confirmPlaceTagSheet,
    profileEditing,
    cityDialogOpen,
    cityDraft,
    cities,
    citiesError,
    citiesLoaded,
    currentCityId,
    onApplyCity: applyCity,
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
    onRunPosterAction: runPosterAction,
    onRetryPoster: retryPoster,
    onClosePoster: closePoster,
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
    hasDecoration,
  };

  const pageContentProps: PageContentScreenProps = {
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
    draftAccessors,
    messagesScreenProps,
    meScreenProps,
    tags,
    typePulse,
    appearanceResolved,
    appearancePref,
    appearanceSyncError,
    setFestiveDecorations,
    setThemePreference,
    setModePreference,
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
    placesItems,
    placesCursor,
    placesLoading,
    placesLoadingMore,
    placesError,
    placesFilterState,
    selectedPlaceId,
    desktopPlaces,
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
    loadPlace,
    loadPlaceActivities,
    currentDraft,
    publishStep,
    publishBusy,
    publishError,
    publishResult,
    nextPublishStep,
    submitPublish,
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
    hasDecoration,
  };

  const shellProps: ShellScreenProps = {
    route,
    narrow,
    mobileGuest,
    session,
    me,
    networkOnline,
    profileEditing,
    profileNotice,
    narrowPanActivation,
    narrowSwipeHandlers,
    dragX,
    selectedTab,
    pressTab,
    unread,
    cityName,
    openCityDialog,
    navigate,
    publicPathForLogin,
    accountNickname,
    accountInitial,
    pageContent: () => pageContent(pageContentProps),
    renderDialogs: () => renderDialogs(dialogsProps),
    profileEditPage: () => profileEditPage(meScreenProps),
    appearanceResolved,
    effectiveScheme,
    appearancePref,
    onSetFestiveDecorations: setFestiveDecorations,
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
    hasDecoration,
  };

  return (
    <View class="flex-1 bg-background">
      <If when={route().name === "consent"}>
        <ConsentScreen
          consent={consent}
          consentScopes={consentScopes}
          consentBusy={consentBusy}
          consentAction={consentAction}
          consentError={consentError}
          hasDecoration={hasDecoration}
          onCloseThisPage={closeThisPage}
          onSwitchAccount={switchAccount}
          onSubmitConsent={submitConsent}
        />
      </If>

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
              nativeRuntime={runtime !== null}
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
