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
  Scroll,
  signal,
  Text,
  token,
  untracked,
  UrlScheme,
  View,
  windowSize,
} from "nsh";
import type { GestureResponderEvent, PanActivation, TouchProps } from "nsh";
import { Dialog, Input } from "nsh/base";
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
  listMyActivities,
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
import { accountAvatarUrl, defaultAvatarUrl, randomAvatarSeed, sessionFromProfile } from "./avatar";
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
  type ValidDraft,
} from "./activity-form";
import {
  discoverActiveFilterLabel,
  discoverTagSheetConfirmLabel,
  discoverTypeEmoji,
  type DiscoverTagGroupId,
} from "./discover-filters";
import {
  commonDiscoverTags,
  discoverTagEmoji,
  groupDiscoverTags,
  hasPlaceFilters,
  isPlaceFilterType,
  normalizePlaceSearchQuery,
  placeCardTags,
  placeSuitableText,
  selectedDiscoverTags,
  toggleDiscoverTagId,
  type PlaceFilterState,
} from "./place-filters";
import {
  activityDateLine,
  activityListTime,
  activityTimeRange,
  cityDisplayName,
  tripDateLabel,
} from "./format";
import {
  ACTION_COPY,
  ACTIVITY_TYPES,
  actionCopy,
  activityCardStatus,
  activityTypeLabel,
  activityStateCopy,
  cannotJoinReason,
  CONSENT_COPY,
  consentDescription,
  consentTitle,
  currentAccountLabel,
  directChatTitle,
  EDIT_COPY,
  errorMessage,
  groupAnnouncementLabel,
  hostCredit,
  lifecycleDescription,
  lifecycleLabel,
  ME_COPY,
  noticeDetailBody,
  noticeDetailLead,
  noticeDetailTitle,
  noticeKindBadge,
  noticeRowSubtitle,
  noticeRowTitle,
  PHASE2_COPY,
  PLACE_COPY,
  POSTER_COPY,
  PUBLISH_COPY,
  spotsLabel,
  TRIPS_COPY,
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
import { GuestHome } from "./GuestHome";
import { AppearancePage } from "./AppearancePage";
import {
  buildActivityPoster,
  buildPlacePoster,
  canPosterActivity,
  placeShareUrl,
  type PosterModel,
} from "./poster";
import { PosterDialog, type PosterDialogState } from "./poster-dialog";
import { posterCopy, posterSave, posterShare, type PosterArtifact } from "./poster-export";
import { renderPoster } from "./poster-render";
import {
  appearanceTimerDelay,
  applyAppearanceTheme,
  guestColorsForTheme,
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
import { ChristmasTree, SantaLineArt, SnowCap, SnowDrift, SnowLayer } from "./festive";
import {
  decideNarrowSwipe,
  GESTURE_TAB_ORDER,
  passesSwipeCommit,
  swipeDragOffset,
  type GestureTabKey,
} from "./narrow-gestures";
import { setAppRuntime, type AppRuntime } from "./runtime";
import {
  LocalStoreClient,
  MESSAGE_RECENT_LIMIT,
  type LocalClientApi,
  type LocalStoreHandle,
  type LocalStoreHost,
  type MyActivitiesFilter,
  type OutboxAskHostItem,
  type OutboxItem,
  type OutboxMessageItem,
} from "./local-store";
import { BrandMark, PlaceCover, UserAvatar } from "./warm-ui";

export { PlaceCover, UserAvatar } from "./warm-ui";
import { GUEST_PAGE_LIMIT, drawPlace, fetchAllPages, readRecent, writeRecent } from "./guest-home";
import { clearUserPreferences, getPreference, PREFERENCE_KEYS, setPreference } from "./preferences";
import {
  CITIES_CACHE_KEY,
  decodeCityCacheItem,
  decodeTagCacheItem,
  readLocalCache,
  refreshLocalCache,
  TAGS_CACHE_KEY,
  writeLocalCache,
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

/** The API surface the local cache/outbox uses (same functions as online paths). */
const LOCAL_API: LocalClientApi = {
  listConversations: (params) => listConversations(params ?? {}),
  getConversation: (id) => getConversation(id),
  listMessages: (conversationId, params) => listMessages(conversationId, params ?? {}),
  listNotices: (params) => listNotices(params ?? {}),
  getNotice: (id) => getNotice(id),
  listMyActivities: (params) => listMyActivities(params ?? {}),
  getActivity: (id) => getActivity(id),
  sendMessage: (conversationId, input) => sendMessage(conversationId, input),
  askHost: (activityId, opKey, body) => askHost(activityId, opKey, body),
};

type TabKey = "discover" | "places" | "trips" | "messages" | "me";

const TABS: { key: TabKey; label: string }[] = [
  { key: "discover", label: "发现" },
  { key: "places", label: "地点" },
  { key: "trips", label: "行程" },
  { key: "messages", label: "消息" },
  { key: "me", label: "我的" },
];

/** The place-applicable activity types, in the discover chip order. */
const PLACE_TYPE_OPTIONS = ACTIVITY_TYPES.filter((entry) => isPlaceFilterType(entry.value));

/** Debounce before a typed place search is sent (#65). */
const PLACES_SEARCH_DEBOUNCE_MS = 300;

type ConfirmDialog =
  | { kind: "leave" }
  | { kind: "confirm" }
  | { kind: "cancel" }
  | { kind: "remove"; userId: string; nickname: string }
  | { kind: "signout" }
  | { kind: "signout_unsent"; count: number }
  | { kind: "discard_profile" };

type ConsentView =
  | { phase: "loading" }
  | {
      phase: "ready";
      appName: string;
      redirectUri: string;
      scopes: string[];
      account: string;
      oauthQuery: string;
      state: string | null;
    }
  | { phase: "expired" }
  | { phase: "abnormal" }
  | { phase: "failed" }
  // The callback URL was handed to the OS (NSH Web opens a new tab): this tab
  // stays in a terminal state, with no actions and no further requests.
  | { phase: "accepted" }
  | { phase: "cancelled" };

const FOREGROUND_POLL_MS = 20000;
const PROFILE_NOTICE_MS = 2500;
const CITY_PREF_KEY = PREFERENCE_KEYS.cityId;

function readCityPreference(): string | null {
  return getPreference(CITY_PREF_KEY);
}

function writeCityPreference(cityId: string): void {
  setPreference(CITY_PREF_KEY, cityId);
}

type VerifyPhase = "loading" | "success" | "expired" | "invalid" | "missing" | "network";
type ResetPhase = "missing" | "form" | "success" | "expired" | "invalid";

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

function PencilIcon() {
  return (
    <View style={{ width: 14, height: 14, position: "relative" }}>
      <View
        class="bg-(--ink-2)"
        style={{
          position: "absolute",
          width: 11,
          height: 1.8,
          borderRadius: 1,
          left: 1.5,
          top: 6.1,
          transform: "rotate(-45deg)",
        }}
      />
      <View
        class="bg-(--ink-2)"
        style={{
          position: "absolute",
          width: 4,
          height: 4,
          borderRadius: 1,
          left: 1.2,
          top: 8.8,
          transform: "rotate(-45deg)",
        }}
      />
    </View>
  );
}

function CloseIcon() {
  return (
    <View style={{ width: 18, height: 18, position: "relative" }}>
      <View
        class="bg-(--muted-foreground)"
        style={{
          position: "absolute",
          width: 16,
          height: 2,
          borderRadius: 1,
          left: 1,
          top: 8,
          transform: "rotate(45deg)",
        }}
      />
      <View
        class="bg-(--muted-foreground)"
        style={{
          position: "absolute",
          width: 16,
          height: 2,
          borderRadius: 1,
          left: 1,
          top: 8,
          transform: "rotate(-45deg)",
        }}
      />
    </View>
  );
}

function SearchIcon() {
  return (
    <View style={{ width: 16, height: 16, position: "relative" }}>
      <View
        class="border border-(--muted-foreground)"
        style={{ position: "absolute", width: 11, height: 11, borderRadius: 6, left: 1, top: 1 }}
      />
      <View
        class="bg-(--muted-foreground)"
        style={{
          position: "absolute",
          width: 6,
          height: 1.8,
          borderRadius: 1,
          left: 10,
          top: 12,
          transform: "rotate(45deg)",
        }}
      />
    </View>
  );
}

/** Real accounts have no nickname until the profile is edited; render a role fallback. */
function displayNickname(nickname: string | null | undefined, fallback: string): string {
  const trimmed = (nickname ?? "").trim();
  return trimmed.length > 0 ? trimmed : fallback;
}

function memberNickname(member: ActivityMember): string {
  return displayNickname(member.nickname, member.role === "host" ? "发起人" : "同行者");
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
  const narrow = (): boolean => windowSize().width < WIDE_BREAKPOINT;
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

  /** One shared top snow cap for every dialog; clear of the dialog's own padding. */
  function dialogSnow() {
    return (
      <If when={hasDecoration("snow")}>
        <SnowCap testID="festive-snow-cap-dialog" thickness={9} mounds={3} style={{ top: 0 }} />
      </If>
    );
  }

  function snowCap(testID: string, thickness = 9, mounds: 2 | 3 | 4 = 2) {
    return (
      <If when={hasDecoration("snow")}>
        <SnowCap testID={testID} thickness={thickness} mounds={mounds} />
      </If>
    );
  }
  // Light/dark actually shown: fixed preference wins, `system` follows the
  // device through NSH's reactive `colorScheme()`. Inline palettes read this.
  const effectiveScheme = (): "light" | "dark" =>
    resolveColorScheme(appearancePref().mode, colorScheme());

  // Session and shell data.
  const session = signal<WebSession["user"] | null>(null);
  const sessionReady = signal(false);
  // Cities/tags hydrate synchronously from the local SWR cache so the first
  // frame can render offline; a background refresh runs once per page entry.
  const cachedCities = readLocalCache<City>(CITIES_CACHE_KEY, decodeCityCacheItem, {
    now: clockNow(),
  });
  const cities = signal<City[]>(cachedCities?.data ?? []);
  const citiesLoaded = signal(cachedCities !== null);
  const citiesError = signal<string | null>(null);
  let citiesPromise: Promise<City[]> | null = null;
  let citiesFromCache = cachedCities !== null;
  let citiesRefreshPromise: Promise<boolean> | null = null;
  const cachedTags = readLocalCache<Tag>(TAGS_CACHE_KEY, decodeTagCacheItem, {
    now: clockNow(),
  });
  const tags = signal<Tag[]>(cachedTags?.data ?? []);
  const tagsLoaded = signal(cachedTags !== null);
  let tagsPromise: Promise<void> | null = null;
  let tagsFromCache = cachedTags !== null;
  let tagsRefreshPromise: Promise<boolean> | null = null;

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
  let localClient: LocalStoreClient | null = null;
  let localClientUserId: string | null = null;
  let localOpenSeq = 0;
  let localOpenPromise: Promise<LocalStoreClient | null> | null = null;
  let localOpenPromiseUserId: string | null = null;
  let localDisabledUserId: string | null = null;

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
    if (cur.name === "discover" && sessionReady() && session() === null) {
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
    };
  }

  function cityName(): string {
    const list = cities();
    const id = currentCityId();
    const found = list.find((city) => city.id === id);
    return cityDisplayName(found?.name ?? list[0]?.name ?? "深圳");
  }

  function revalidateCitiesFromCache(): void {
    if (!citiesFromCache || citiesRefreshPromise !== null) return;
    citiesRefreshPromise = refreshLocalCache<City>({
      key: CITIES_CACHE_KEY,
      fetchItems: getCities,
      onRefresh: (items) => {
        cities.set(items);
        citiesLoaded.set(true);
        citiesError.set(null);
        citiesFromCache = false;
      },
      now: clockNow(),
    })
      .catch(() => false)
      .finally(() => {
        citiesRefreshPromise = null;
      });
  }

  function revalidateTagsFromCache(): void {
    if (!tagsFromCache || tagsRefreshPromise !== null) return;
    tagsRefreshPromise = refreshLocalCache<Tag>({
      key: TAGS_CACHE_KEY,
      fetchItems: getTags,
      onRefresh: (items) => {
        tags.set(items);
        tagsLoaded.set(true);
        tagsFromCache = false;
      },
      now: clockNow(),
    })
      .catch(() => false)
      .finally(() => {
        tagsRefreshPromise = null;
      });
  }

  function revalidateCatalogFromCache(): void {
    revalidateCitiesFromCache();
    revalidateTagsFromCache();
  }

  async function ensureCities(): Promise<City[]> {
    if (citiesLoaded()) return cities();
    if (citiesPromise === null) {
      citiesError.set(null);
      const cached = readLocalCache<City>(CITIES_CACHE_KEY, decodeCityCacheItem, {
        now: clockNow(),
      });
      if (cached !== null) {
        cities.set(cached.data);
        citiesLoaded.set(true);
        citiesFromCache = true;
        return cities();
      }
      citiesPromise = getCities()
        .then((items) => {
          cities.set(items);
          citiesLoaded.set(true);
          citiesFromCache = false;
          writeLocalCache(CITIES_CACHE_KEY, items, { now: clockNow() });
          return items;
        })
        .catch((error: unknown) => {
          citiesError.set(errorText(error));
          throw error;
        })
        .finally(() => {
          citiesPromise = null;
        });
    }
    return citiesPromise;
  }

  async function ensureTags(): Promise<void> {
    if (tagsLoaded()) return;
    if (tagsPromise === null) {
      const cached = readLocalCache<Tag>(TAGS_CACHE_KEY, decodeTagCacheItem, {
        now: clockNow(),
      });
      if (cached !== null) {
        tags.set(cached.data);
        tagsLoaded.set(true);
        tagsFromCache = true;
        return;
      }
      tagsPromise = getTags()
        .then((items) => {
          tags.set(items);
          tagsLoaded.set(true);
          tagsFromCache = false;
          writeLocalCache(TAGS_CACHE_KEY, items, { now: clockNow() });
        })
        .catch(() => {
          // Tags are optional decoration for the filters.
        })
        .finally(() => {
          tagsPromise = null;
        });
    }
    return tagsPromise;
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
        const list = await ensureCities();
        if (seq !== discoverSeq) return;
        cityId = currentCityId() ?? list[0]?.id ?? null;
      } else {
        void ensureCities().catch(() => undefined);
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
      void ensureTags();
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

  // ---- Guest home (G01/G01W) -------------------------------------------

  function isGuestHome(): boolean {
    return route().name === "discover" && sessionReady() && session() === null;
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
    return guestCityForList(await ensureCities());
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
        const citiesTask = ensureCities().catch(() => [] as City[]);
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
        const citiesTask = ensureCities().catch(() => [] as City[]);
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
        const list = await ensureCities();
        if (seq !== placesSeq) return;
        cityId = currentCityId() ?? list[0]?.id ?? null;
      } else {
        void ensureCities().catch(() => undefined);
      }
      if (!cityId) {
        if (seq !== placesSeq) return;
        placesError.set("暂无可浏览的城市");
        return;
      }
      const page = await listLocations({
        cityId,
        q: cur.q,
        type: cur.type,
        tagIds: cur.tagIds,
        hasOpen: cur.hasOpen,
        cursor: reset ? null : placesCursor(),
        limit: PAGE_LIMIT,
      });
      if (seq !== placesSeq) return;
      const now = route();
      if (now.name !== "places") return;
      if (reset) {
        placesItems.set(page.items);
      } else {
        const seen = new Set(placesItems().map((item) => item.id));
        placesItems.set([...placesItems(), ...page.items.filter((item) => !seen.has(item.id))]);
      }
      placesCursor.set(page.next_cursor);
    } catch (error) {
      if (seq !== placesSeq) return;
      placesError.set(errorText(error));
    } finally {
      if (seq === placesSeq) {
        placesLoading.set(false);
        placesLoadingMore.set(false);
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

  async function loadPlace(id: string): Promise<void> {
    const seq = ++placeSeq;
    placeLoading.set(true);
    placeError.set(null);
    placeDetail.set(null);
    placeActivities.set([]);
    placeActivitiesCursor.set(null);
    placeActivitiesError.set(null);
    placeActivitiesLoading.set(false);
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

  function selectPlace(id: string): void {
    selectedPlaceId.set(id);
    actionError.set(null);
    notice.set(null);
    placeShareOpen.set(false);
    placeShareError.set(null);
    closePoster();
    void loadPlace(id);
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
    if (client !== null) {
      let cached: ActivityDetail | null = null;
      try {
        cached = await client.getCachedActivity(id);
      } catch {
        cached = null;
      }
      if (!activityShown(id)) return;
      if (cached !== null) {
        activityCache[id] = cached;
        detail.set(cached);
        loading.set(false);
        if (cached.viewer?.can_view_members === true) {
          void loadMembers(id);
        } else {
          members.set([]);
          membersError.set(null);
          membersLoading.set(false);
        }
      }
      try {
        const next = await client.syncActivity(id);
        activityCache[id] = next;
        if (!activityShown(id)) return;
        detail.set(next);
        if (next.viewer?.can_view_members === true) {
          void loadMembers(id);
        } else {
          members.set([]);
          membersError.set(null);
          membersLoading.set(false);
        }
      } catch (error) {
        if (!activityShown(id)) return;
        if (cached === null) {
          loadError.set(errorText(error));
          detail.set(null);
          members.set([]);
          membersError.set(null);
          membersLoading.set(false);
        }
      } finally {
        if (activityShown(id)) loading.set(false);
      }
      return;
    }
    try {
      const next = await getActivity(id);
      activityCache[id] = next;
      if (!activityShown(id)) return;
      detail.set(next);
      if (next.viewer?.can_view_members === true) {
        void loadMembers(id);
      } else {
        members.set([]);
        membersError.set(null);
        membersLoading.set(false);
      }
    } catch (error) {
      if (!activityShown(id)) return;
      loadError.set(errorText(error));
      detail.set(null);
      members.set([]);
      membersError.set(null);
      membersLoading.set(false);
    } finally {
      if (activityShown(id)) loading.set(false);
    }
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
      const list = await ensureCities();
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
    void ensureTags();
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
      void ensureTags();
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
    if (client !== null) {
      const filter: MyActivitiesFilter = {
        role: tripsRole() ?? "all",
        when: tripsWhen(),
      };
      if (reset) {
        try {
          const cached = await client.listCachedMyActivities(filter);
          if (seq !== tripsSeq || route().name !== "trips") return;
          if (cached.length > 0) {
            tripsItems.set(cached);
            tripsLoading.set(false);
          }
        } catch {
          // No usable cache; the network request below is the fallback.
        }
      }
      try {
        const result = reset
          ? await client.syncMyActivities(filter, PAGE_LIMIT)
          : await client.appendMyActivitiesPage(filter, tripsCursor(), PAGE_LIMIT);
        if (seq !== tripsSeq || route().name !== "trips") return;
        tripsItems.set(result.items);
        tripsCursor.set(result.nextCursor);
      } catch (error) {
        if (seq !== tripsSeq || route().name !== "trips") return;
        if (error instanceof ApiError && error.code === "unauthenticated") {
          session.set(null);
          me.set(null);
          tripsItems.set([]);
          tripsCursor.set(null);
          return;
        }
        if (!reset || tripsItems().length === 0) tripsError.set(errorText(error));
      } finally {
        if (seq === tripsSeq) {
          tripsLoading.set(false);
          tripsLoadingMore.set(false);
        }
      }
      return;
    }
    try {
      const page = await listMyActivities({
        when: tripsWhen(),
        role: tripsRole(),
        cursor: reset ? null : tripsCursor(),
        limit: PAGE_LIMIT,
      });
      if (seq !== tripsSeq || route().name !== "trips") return;
      if (reset) {
        tripsItems.set(page.items);
      } else {
        const seen = new Set(tripsItems().map((item) => item.id));
        tripsItems.set([...tripsItems(), ...page.items.filter((item) => !seen.has(item.id))]);
      }
      tripsCursor.set(page.next_cursor);
    } catch (error) {
      if (seq !== tripsSeq || route().name !== "trips") return;
      if (error instanceof ApiError && error.code === "unauthenticated") {
        session.set(null);
        me.set(null);
        tripsItems.set([]);
        tripsCursor.set(null);
        return;
      }
      tripsError.set(errorText(error));
    } finally {
      if (seq === tripsSeq) {
        tripsLoading.set(false);
        tripsLoadingMore.set(false);
      }
    }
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

  function tripStatusText(item: ActivityDetail): string {
    const role = item.viewer?.role ?? "none";
    const lifecycle = item.lifecycle;
    if (role === "host") {
      if (lifecycle === "pending_confirmation") return TRIPS_COPY.roleHostPending;
      return `${TRIPS_COPY.roleHostPrefix}${lifecycleLabel(lifecycle)}`;
    }
    if (role === "member") {
      if (lifecycle === "pending_confirmation") return TRIPS_COPY.statusJoined;
      return `${TRIPS_COPY.statusJoinedPrefix}${lifecycleLabel(lifecycle)}`;
    }
    if (role === "former_member") return TRIPS_COPY.formerMember;
    return lifecycleLabel(lifecycle);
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
      if (seq !== meSeq || route().name !== "me") return;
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
    const client = localClient;
    if (client === null) {
      confirmDialog.set({ kind: "signout" });
      return;
    }
    void client
      .listOutbox()
      .then((items) => {
        if (localClient !== client) return;
        outboxItems.set(items);
        const unsent = items.filter(
          (item) =>
            (item.state === "pending" || item.state === "sending" || item.state === "failed") &&
            item.error_code !== "conversation_gone",
        ).length;
        confirmDialog.set(
          unsent > 0 ? { kind: "signout_unsent", count: unsent } : { kind: "signout" },
        );
      })
      .catch(() => {
        if (localClient === client) confirmDialog.set({ kind: "signout" });
      });
  }

  async function signOutAccount(): Promise<void> {
    if (busy()) return;
    busy.set(true);
    pendingKind.set("signout");
    profileError.set(null);
    profileNotice.set(null);
    confirmDialog.set(null);
    const client = localClient;
    // Stop retrying sends before the session is revoked and the local
    // partition is destroyed.
    if (client !== null) client.pause();
    try {
      if (runtime !== null) await runtime.signOut();
      else await signOutWeb();
      await releaseLocalClient();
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
      if (client !== null && localClient === client) client.resume();
      profileError.set(ME_COPY.signOutFailed);
    } finally {
      busy.set(false);
      pendingKind.set(null);
    }
  }

  // ---- Local cache/send queue lifecycle (task #76) ----------------------

  function ensureLocalClient(): Promise<LocalStoreClient | null> {
    const host = localStoreHost;
    const userId = session()?.id ?? null;
    if (host === null || userId === null) return Promise.resolve(null);
    if (localClient !== null && localClientUserId === userId) return Promise.resolve(localClient);
    if (localDisabledUserId === userId) return Promise.resolve(null);
    if (localOpenPromise !== null && localOpenPromiseUserId === userId) return localOpenPromise;
    const promise = openLocalClient(host, userId);
    localOpenPromise = promise;
    localOpenPromiseUserId = userId;
    void promise.finally(() => {
      if (localOpenPromise === promise) {
        localOpenPromise = null;
        localOpenPromiseUserId = null;
      }
    });
    return promise;
  }

  async function openLocalClient(
    host: LocalStoreHost,
    userId: string,
  ): Promise<LocalStoreClient | null> {
    if (localClient !== null || localClientUserId !== null) await releaseLocalClient();
    const seq = ++localOpenSeq;
    let handle: LocalStoreHandle | null = null;
    try {
      handle = await host.open(userId);
      if (seq !== localOpenSeq) {
        await handle.destroy().catch(() => undefined);
        return null;
      }
      let client: LocalStoreClient | null = null;
      client = await LocalStoreClient.create(handle, LOCAL_API, {
        now: clockNow,
        onChange: () => {
          if (localClient === client && client !== null) {
            untracked(() => {
              void onLocalOutboxChanged(client!);
            });
          }
        },
        onSent: (item, message) => {
          if (localClient !== client) return;
          untracked(() => {
            onLocalItemSent(item, message);
          });
        },
      });
      handle = null;
      if (seq !== localOpenSeq) {
        await client.destroy().catch(() => undefined);
        return null;
      }
      localClient = client;
      localClientUserId = userId;
      await refreshLocalOutbox(client);
      if (localClient !== client) return null;
      client.setOnline(networkOnline());
      void client.flush();
      return client;
    } catch {
      if (handle !== null) await handle.destroy().catch(() => undefined);
      if (seq === localOpenSeq) localDisabledUserId = userId;
      return null;
    }
  }

  function releaseLocalClient(): Promise<void> {
    localOpenSeq++;
    localOpenPromise = null;
    localOpenPromiseUserId = null;
    const client = localClient;
    localClient = null;
    localClientUserId = null;
    localDisabledUserId = null;
    outboxItems.set([]);
    if (client === null) return Promise.resolve();
    client.pause();
    return client.destroy().catch(() => undefined);
  }

  async function removeActivityConversationsLocally(activityId: string): Promise<void> {
    const client = await localClientForSession();
    if (client === null) return;
    try {
      const removed = await client.removeCachedConversationsForActivity(activityId);
      if (localClient !== client) return;
      await refreshLocalOutbox(client);
      if (localClient !== client || removed.length === 0) return;
      const gone = new Set(removed);
      conversations.set(conversations().filter((item) => !gone.has(item.id)));
      const cur = route();
      if (cur.name === "conversation" && gone.has(cur.id)) markConversationGone(cur.id);
    } catch {
      // Leaving the activity still succeeds if local cleanup fails.
    }
  }

  async function refreshLocalOutbox(client: LocalStoreClient): Promise<void> {
    if (localClient !== client) return;
    try {
      const items = await client.listOutbox();
      if (localClient === client) outboxItems.set(items);
    } catch {
      // Keep the last outbox snapshot.
    }
  }

  async function onLocalOutboxChanged(client: LocalStoreClient): Promise<void> {
    await refreshLocalOutbox(client);
    if (localClient !== client) return;
    const cur = route();
    if (cur.name === "conversation" && conversation()?.id === cur.id) {
      try {
        const cachedConv = await client.getCachedConversation(cur.id);
        const cachedMsgs = await client.listCachedMessages(cur.id);
        if (localClient !== client) return;
        if (conversation()?.id !== cur.id) return;
        if (cachedConv !== null) conversation.set(cachedConv);
        messages.set(cachedMsgs);
        if (cachedConv !== null) ensureDirectContext(cachedConv, cachedMsgs);
      } catch {
        // Keep the current messages; the next sync will reconcile.
      }
    }
    if (
      cur.name === "messages" ||
      cur.name === "conversation" ||
      cur.name === "notices" ||
      cur.name === "notice"
    ) {
      try {
        const cachedConvs = await client.listCachedConversations();
        if (localClient !== client) return;
        const name = route().name;
        if (
          name !== "messages" &&
          name !== "conversation" &&
          name !== "notices" &&
          name !== "notice"
        ) {
          return;
        }
        if (cachedConvs.length > 0 || conversations().length === 0) conversations.set(cachedConvs);
      } catch {
        // Keep the current conversation list.
      }
    }
  }

  function onLocalItemSent(item: OutboxItem, message: Message): void {
    if (item.kind !== "ask_host") return;
    const cur = route();
    if (cur.name !== "ask_host" || cur.activityId !== item.activity_id) return;
    askBody.set("");
    askError.set(null);
    askBusy.set(false);
    askFailed.set(null);
    navigate({ name: "conversation", id: message.conversation_id });
  }

  function localClientForSession(): Promise<LocalStoreClient | null> {
    return localStoreHost === null ? Promise.resolve(null) : ensureLocalClient();
  }

  async function localOlderCursor(
    client: LocalStoreClient,
    conversationId: string,
    items: Message[],
  ): Promise<string | null> {
    const first = items[0];
    if (first === undefined) return null;
    try {
      const older = await client.repo.listMessages(conversationId, {
        before: first.id,
        limit: 1,
      });
      if (older.length > 0) return first.id;
    } catch {
      // Treat the cursor as unknown and let the server answer on demand.
    }
    return items.length >= MESSAGE_RECENT_LIMIT ? first.id : null;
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
        let cached: Conversation[] = [];
        try {
          cached = await client.listCachedConversations();
        } catch {
          cached = [];
        }
        if (seq !== conversationsSeq) return;
        if (cached.length > 0) {
          conversations.set(cached);
          conversationsLoading.set(false);
        }
        try {
          const result = await client.syncConversationsFull();
          if (seq !== conversationsSeq) return;
          conversations.set(result.items);
          conversationsCursor.set(null);
          conversationsLoading.set(false);
        } catch (error) {
          if (seq !== conversationsSeq) return;
          conversationsLoading.set(false);
          if (cached.length === 0) conversationsError.set(errorText(error));
        }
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
        const result = await client.syncConversations();
        if (seq !== conversationsSeq) return;
        const name = route().name;
        if (
          name !== "messages" &&
          name !== "conversation" &&
          name !== "notices" &&
          name !== "notice"
        ) {
          return;
        }
        conversations.set(result.items);
        conversationsCursor.set(null);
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
    if (client === null || localClient !== client) return;
    try {
      const result = await client.syncConversationsFull();
      if (seq !== conversationsSeq || localClient !== client) return;
      const name = route().name;
      if (
        name === "messages" ||
        name === "conversation" ||
        name === "notices" ||
        name === "notice"
      ) {
        conversations.set(result.items);
        conversationsCursor.set(null);
      }
      if (!result.pruned) return;
      await refreshLocalOutbox(client);
      if (localClient !== client) return;
      const cur = route();
      if (cur.name === "conversation" && !result.items.some((item) => item.id === cur.id)) {
        markConversationGone(cur.id);
      }
    } catch {
      // Foreground full refresh keeps the last good list.
    }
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
    const client = localClient;
    if (client !== null) {
      void client
        .removeCachedConversation(id)
        .then(() => refreshLocalOutbox(client))
        .catch(() => undefined);
    }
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
      const client = localClient;
      if (client !== null) {
        const known = conversation()?.id === conv.id ? conversation()! : conv;
        const updated: Conversation = {
          ...known,
          last_read_message_id: readId,
          unread_count: result.unread_count,
          first_unread_message_id: result.unread_count > 0 ? known.first_unread_message_id : null,
        };
        void client.cacheConversation(updated).catch(() => undefined);
      }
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
      try {
        const result = await client.syncMessages(id);
        if (seq !== conversationSeq || mseq !== messagesSeq) return;
        conversation.set(result.conversation);
        conversationError.set(null);
        conversationAccessLost.set(false);
        const all = await client.listCachedMessages(id);
        if (seq !== conversationSeq || mseq !== messagesSeq) return;
        messages.set(all);
        ensureDirectContext(result.conversation, all);
        const latest = all.length > 0 ? all[all.length - 1]! : null;
        if (latest) void advanceRead(result.conversation, latest.id);
        const cursor = await localOlderCursor(client, id, all);
        if (seq === conversationSeq && mseq === messagesSeq) messagesCursor.set(cursor);
      } catch (error) {
        if (seq !== conversationSeq) return;
        if (error instanceof ApiError && (error.status === 404 || error.code === "not_found")) {
          markConversationGone(id);
        } else {
          handleConversationError(id, error);
        }
      }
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
      let cachedConv: Conversation | null = null;
      let cachedMsgs: Message[] = [];
      try {
        cachedConv = await client.getCachedConversation(id);
        cachedMsgs = cachedConv === null ? [] : await client.listCachedMessages(id);
      } catch {
        cachedConv = null;
        cachedMsgs = [];
      }
      if (seq !== conversationSeq) return;
      if (cachedConv !== null && mseq === messagesSeq) {
        conversation.set(cachedConv);
        conversationLoading.set(false);
        messages.set(cachedMsgs);
        if (cachedMsgs.length > 0) {
          ensureDirectContext(cachedConv, cachedMsgs);
          const latest = cachedMsgs[cachedMsgs.length - 1]!;
          void advanceRead(cachedConv, latest.id);
        }
        const cursor = await localOlderCursor(client, id, cachedMsgs);
        if (seq === conversationSeq && mseq === messagesSeq) messagesCursor.set(cursor);
      }
      if (seq !== conversationSeq || mseq !== messagesSeq) return;
      try {
        const result = await client.syncMessages(id);
        if (seq !== conversationSeq || mseq !== messagesSeq) return;
        conversation.set(result.conversation);
        conversationError.set(null);
        conversationAccessLost.set(false);
        conversationLoading.set(false);
        messagesLoading.set(false);
        const all = await client.listCachedMessages(id);
        if (seq !== conversationSeq || mseq !== messagesSeq) return;
        messages.set(all);
        ensureDirectContext(result.conversation, all);
        const latest = all.length > 0 ? all[all.length - 1]! : null;
        if (latest) void advanceRead(result.conversation, latest.id);
        const cursor = await localOlderCursor(client, id, all);
        if (seq === conversationSeq && mseq === messagesSeq) messagesCursor.set(cursor);
      } catch (error) {
        if (seq !== conversationSeq || mseq !== messagesSeq) return;
        conversationLoading.set(false);
        messagesLoading.set(false);
        if (error instanceof ApiError && error.code === "unauthenticated") {
          session.set(null);
          navigate({
            name: "login",
            next: routeToPath(route()),
            oauthQuery: null,
            mode: "sign-in",
          });
          return;
        }
        if (error instanceof ApiError && (error.status === 404 || error.code === "not_found")) {
          markConversationGone(id);
          return;
        }
        // Offline with a cached conversation: keep reading it.
        if (cachedConv !== null) return;
        handleConversationError(id, error);
      }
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
      try {
        const result = await client.fetchOlderMessages(conv.id, cursor);
        if (seq !== conversationSeq || mseq !== messagesSeq) return;
        const seen = new Set(messages().map((item) => item.id));
        const fresh = result.items.filter((item) => !seen.has(item.id));
        const merged = [...fresh, ...messages()];
        messages.set(merged);
        messagesCursor.set(result.hasMore ? (merged[0]?.id ?? null) : null);
      } catch (error) {
        if (seq !== conversationSeq || mseq !== messagesSeq) return;
        if (error instanceof ApiError && (error.status === 404 || error.code === "not_found")) {
          markConversationGone(conv.id);
        } else {
          messagesError.set(errorText(error));
        }
      } finally {
        if (seq === conversationSeq && mseq === messagesSeq) messagesLoadingOlder.set(false);
      }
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
      try {
        const result = await client.syncMessages(id);
        if (seq !== conversationSeq || mseq !== messagesSeq) return;
        const cur = route();
        if (cur.name !== "conversation" || cur.id !== id) return;
        conversation.set(result.conversation);
        conversationError.set(null);
        const all = await client.listCachedMessages(id);
        if (seq !== conversationSeq || mseq !== messagesSeq) return;
        const now = route();
        if (now.name !== "conversation" || now.id !== id) return;
        messages.set(all);
        ensureDirectContext(result.conversation, all);
        const latest = all.length > 0 ? all[all.length - 1]! : null;
        if (latest) void advanceRead(result.conversation, latest.id);
        const cursor = await localOlderCursor(client, id, all);
        if (seq === conversationSeq && mseq === messagesSeq) messagesCursor.set(cursor);
      } catch (error) {
        if (seq !== conversationSeq || mseq !== messagesSeq) return;
        if (error instanceof ApiError && (error.status === 404 || error.code === "not_found")) {
          if (route().name === "conversation") markConversationGone(id);
        }
      }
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
    const client = localClient;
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
      const items = await client.listOutbox();
      const failed = items.find(
        (item) =>
          item.kind === "message" &&
          item.conversation_id === conversationId &&
          item.body === body &&
          item.state === "failed",
      );
      if (failed !== undefined && failed.kind === "message") {
        if (failed.error_code === "op_key_conflict") {
          await client.replaceOutboxOpKey(failed.op_key);
        } else {
          await client.retryOutboxItem(failed.op_key);
        }
      } else {
        await client.enqueueMessage({
          conversation_id: conversationId,
          body,
          context_activity_id: null,
        });
      }
      if (composerText().trim() === body) composerText.set("");
      await refreshLocalOutbox(client);
    } catch (error) {
      sendError.set(errorText(error));
    }
  }

  async function retryOutbox(item: OutboxItem): Promise<void> {
    const client = localClient;
    if (client === null) return;
    if (item.error_code === "op_key_conflict") {
      await client.replaceOutboxOpKey(item.op_key);
    } else {
      await client.retryOutboxItem(item.op_key);
    }
    await refreshLocalOutbox(client);
  }

  async function discardOutbox(item: OutboxItem): Promise<void> {
    const client = localClient;
    if (client === null) return;
    await client.discardOutboxItem(item.op_key);
    await refreshLocalOutbox(client);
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
        let cached: Notice[] = [];
        let cachedUnread = 0;
        try {
          cached = await client.listCachedNotices();
          cachedUnread = await client.getCachedNoticesUnreadCount();
        } catch {
          cached = [];
          cachedUnread = 0;
        }
        if (seq !== noticesSeq) return;
        if (cached.length > 0) {
          notices.set(cached);
          noticesUnreadCount.set(cachedUnread);
          const currentUnread = unread();
          unread.set({
            ...currentUnread,
            notices: cachedUnread,
            total: currentUnread.direct + currentUnread.activity_group + cachedUnread,
          });
          noticesLoading.set(false);
        }
        try {
          const result = await client.syncNotices();
          if (seq !== noticesSeq) return;
          notices.set(result.items);
          noticesCursor.set(result.nextCursor);
          noticesUnreadCount.set(result.unreadCount);
          const currentUnread = unread();
          unread.set({
            ...currentUnread,
            notices: result.unreadCount,
            total: currentUnread.direct + currentUnread.activity_group + result.unreadCount,
          });
        } catch (error) {
          if (seq !== noticesSeq) return;
          if (cached.length === 0) noticesError.set(errorText(error));
        } finally {
          if (seq === noticesSeq) noticesLoading.set(false);
        }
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
      try {
        const result = await client.listMoreNotices(noticesCursor());
        if (seq !== noticesSeq) return;
        notices.set(result.items);
        noticesCursor.set(result.nextCursor);
        noticesUnreadCount.set(result.unreadCount);
        const currentUnread = unread();
        unread.set({
          ...currentUnread,
          notices: result.unreadCount,
          total: currentUnread.direct + currentUnread.activity_group + result.unreadCount,
        });
      } catch (error) {
        if (seq === noticesSeq) noticesError.set(errorText(error));
      } finally {
        if (seq === noticesSeq) noticesLoadingMore.set(false);
      }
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
      try {
        const result = await client.syncNotices();
        if (seq !== noticesSeq) return;
        notices.set(result.items);
        if (noticesCursor() === null) noticesCursor.set(result.nextCursor);
        noticesUnreadCount.set(result.unreadCount);
        const currentUnread = unread();
        unread.set({
          ...currentUnread,
          notices: result.unreadCount,
          total: currentUnread.direct + currentUnread.activity_group + result.unreadCount,
        });
      } catch {
        // Foreground refresh keeps the last good notices.
      }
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
    const client = localClient;
    try {
      const result = await markNoticeRead(item.id);
      const readAt = result.read_at ?? new Date().toISOString();
      if (client !== null && localClient === client) {
        try {
          await client.applyNoticeRead(item.id, readAt);
          const remaining = Math.max(0, noticesUnreadCount() - (wasUnread ? 1 : 0));
          await client.setCachedNoticesUnreadCount(remaining);
        } catch {
          // Cache write failures leave the next sync to reconcile.
        }
      }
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
    if (client !== null) {
      let cached: Notice | null = null;
      try {
        cached = await client.getCachedNotice(id);
      } catch {
        cached = null;
      }
      if (seq !== noticeSeq) return;
      if (cached !== null) {
        noticeDetail.set(cached);
        noticeLoading.set(false);
        try {
          const cachedActivity = await client.getCachedActivity(cached.activity.id);
          if (seq === noticeSeq && cachedActivity !== null) noticeActivity.set(cachedActivity);
        } catch {
          // Activity snapshot stays absent.
        }
        if (cached.read_at === null) void markNoticeReadById(cached);
      }
      try {
        const item = await client.syncNotice(id);
        if (seq !== noticeSeq) return;
        noticeDetail.set(item);
        noticeError.set(null);
        void client
          .syncActivity(item.activity.id)
          .then((activity) => {
            if (seq === noticeSeq) noticeActivity.set(activity);
          })
          .catch(() => undefined);
        if (item.read_at === null) void markNoticeReadById(item);
      } catch (error) {
        if (seq !== noticeSeq) return;
        if (error instanceof ApiError && error.code === "unauthenticated") {
          session.set(null);
          navigate({
            name: "login",
            next: routeToPath(route()),
            oauthQuery: null,
            mode: "sign-in",
          });
          return;
        }
        // Offline with a cached notice: keep reading it.
        if (cached === null) noticeError.set(PHASE2_COPY.noticeReadFailure);
      } finally {
        if (seq === noticeSeq) noticeLoading.set(false);
      }
      return;
    }
    try {
      const item = await getNotice(id);
      if (seq !== noticeSeq) return;
      noticeDetail.set(item);
      // The detail always reads the activity's current state; the notice never
      // grants access to a group or private content.
      void getActivity(item.activity.id)
        .then((activity) => {
          if (seq === noticeSeq) noticeActivity.set(activity);
        })
        .catch(() => undefined);
      if (item.read_at === null) void markNoticeReadById(item);
    } catch (error) {
      if (seq !== noticeSeq) return;
      if (error instanceof ApiError && error.code === "unauthenticated") {
        session.set(null);
        navigate({ name: "login", next: routeToPath(route()), oauthQuery: null, mode: "sign-in" });
        return;
      }
      noticeError.set(PHASE2_COPY.noticeReadFailure);
    } finally {
      if (seq === noticeSeq) noticeLoading.set(false);
    }
  }

  async function readAllNotices(): Promise<void> {
    if (session() === null) return;
    noticesError.set(null);
    const client = localClient;
    try {
      await markAllNoticesRead();
      const now = new Date().toISOString();
      if (client !== null && localClient === client) {
        try {
          await client.markAllNoticesRead(now);
          await client.setCachedNoticesUnreadCount(0);
        } catch {
          // Cache write failures leave the next sync to reconcile.
        }
      }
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
    if (client !== null) {
      let cached: ActivityDetail | null = null;
      try {
        cached = await client.getCachedActivity(activityId);
      } catch {
        cached = null;
      }
      if (seq !== askSeq) return;
      if (cached !== null) {
        askActivity.set(cached);
        askActivityLoading.set(false);
      }
      try {
        const current = await client.syncActivity(activityId);
        if (seq !== askSeq) return;
        askActivity.set(current);
        askActivityError.set(null);
      } catch (error) {
        if (seq !== askSeq) return;
        if (error instanceof ApiError && error.code === "unauthenticated") {
          session.set(null);
          navigate({
            name: "login",
            next: `/activities/${encodeURIComponent(activityId)}`,
            oauthQuery: null,
            mode: "sign-in",
          });
          return;
        }
        if (cached === null) askActivityError.set(errorText(error));
      } finally {
        if (seq === askSeq) askActivityLoading.set(false);
      }
      return;
    }
    try {
      const current = await getActivity(activityId);
      if (seq !== askSeq) return;
      askActivity.set(current);
    } catch (error) {
      if (seq !== askSeq) return;
      if (error instanceof ApiError && error.code === "unauthenticated") {
        session.set(null);
        navigate({
          name: "login",
          next: `/activities/${encodeURIComponent(activityId)}`,
          oauthQuery: null,
          mode: "sign-in",
        });
        return;
      }
      askActivityError.set(errorText(error));
    } finally {
      if (seq === askSeq) askActivityLoading.set(false);
    }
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
    const client = localClient;
    if (client !== null) {
      askBusy.set(true);
      askError.set(null);
      try {
        const items = await client.listOutbox();
        const failed = items.find(
          (item) =>
            item.kind === "ask_host" &&
            item.activity_id === cur.activityId &&
            item.body === body &&
            item.state === "failed",
        );
        if (failed !== undefined && failed.kind === "ask_host") {
          if (failed.error_code === "op_key_conflict") {
            await client.replaceOutboxOpKey(failed.op_key);
          } else {
            await client.retryOutboxItem(failed.op_key);
          }
        } else {
          await client.enqueueAskHost({ activity_id: cur.activityId, body });
        }
        if (askBody().trim() === body) askBody.set("");
        askFailed.set(null);
        await refreshLocalOutbox(client);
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
      const client = localClient;
      if (client !== null) void client.flush();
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

  function enterRoute(next: Route): void {
    // Show the local cities/tags cache first and refresh it at most once per
    // page entry; a failed refresh keeps the cache and is not retried here.
    const catalogPage = next.name === "discover" || next.name === "places" ? next.name : null;
    if (catalogPage !== null && catalogPage !== lastCatalogPage) revalidateCatalogFromCache();
    lastCatalogPage = catalogPage;
    if (next.name === "activity") void loadActivity(next.id);
    else if (next.name === "activity_edit") void loadEdit(next.id);
    else if (next.name === "publish") startPublish();
    else if (next.name === "places") {
      void loadPlaces(true);
      void ensureTags();
    } else if (next.name === "place") void loadPlace(next.id);
    else if (next.name === "trips") void loadTrips(true);
    else if (next.name === "me") void loadMe();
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

    if (next.name === "place") {
      selectedPlaceId.set(null);
      placeDetail.set(null);
    } else if (next.name === "places") {
      selectedPlaceId.set(null);
      placeDetail.set(null);
    } else {
      selectedPlaceId.set(null);
      placeDetail.set(null);
      placeError.set(null);
      placeLoading.set(false);
      placeActivities.set([]);
      placeActivitiesError.set(null);
      placeActivitiesLoading.set(false);
    }

    if (next.name === "login") {
      password.set("");
      loginMode.set(next.mode);
      loginError.set(null);
    }
    if (next.name !== "login") loginSummary.set(null);

    if (updateAddress) {
      try {
        UrlScheme.setUrl(nextPath, { history: options.history ?? "push" });
      } catch {
        // The address bar is best effort; in-app state still drives the flow.
      }
    }
    enterRoute(next);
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
    if (target.route.name === "places" && target.placeId !== null) {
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
    else if (key === "places") target = normalizeRoute({ name: "places", cityId });
    else target = { name: key };
    if ((key === "trips" || key === "messages" || key === "me") && session() === null) {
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
  // layout, no dialog open. The Web page and desktop hosts keep their own
  // back gestures and split panes.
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
    return runtime !== null && narrow() && (platform.os === "ios" || platform.os === "android");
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
    if (cur.name === "discover" && sessionReady() && session() === null) {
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
      cur.name === "reset_password"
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
    void releaseLocalClient();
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

  // Discover data follows the route and the resolved session: D01 for
  // signed-in members, guest pools for visitors. Runs on return and on
  // city switches; never before the session check settles.
  effect(() => {
    const cur = route();
    const ready = sessionReady();
    const user = session();
    if (!ready) {
      // Starts on /consent, /verify-email or /reset-password never ran the
      // session check; if the visitor then lands on discover without signing
      // in, run it now instead of staying on the startup state.
      if (cur.name === "discover") {
        untracked(() => {
          void loadSession();
        });
      }
      return;
    }
    if (cur.name !== "discover") return;
    if (user === null) {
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

  // Clear private views and caches whenever the signed-in user changes.
  effect(() => {
    const id = session()?.id ?? null;
    if (id === lastSessionId) return;
    const previous = lastSessionId;
    lastSessionId = id;
    if (previous !== null || id === null) clearPrivateState();
    if (id === null && previous !== null) void releaseLocalClient();
    if (id !== null) {
      void ensureLocalClient();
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
    const online = networkOnline();
    const client = localClient;
    if (client === null) return;
    client.setOnline(online);
    if (online && session() !== null) {
      untracked(() => {
        void client.flush();
        void pollForeground();
      });
    }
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
    void ensureCities().catch(() => undefined);
    enterRoute(start);
  }

  const consentScopes = (): ReturnType<typeof scopeCopy> => {
    const view = consent();
    return view.phase === "ready" ? scopeCopy(view.scopes) : { identity: null, offline: false };
  };

  // ---- Render helpers ---------------------------------------------------

  function activityStatusTone(item: ActivityPublic): "pink" | "amber" | "green" | "muted" {
    if (item.lifecycle !== "pending_confirmation") {
      return item.lifecycle === "confirmed" || item.lifecycle === "in_progress" ? "green" : "muted";
    }
    if (item.spots_left <= 0) return "amber";
    if (!item.recruitment_open) return "muted";
    return "pink";
  }

  function activityCard(item: ActivityPublic, source: "discover" | "place") {
    const onPress = () => {
      if (source === "discover" && !narrow()) {
        selectActivity(item.id);
      } else {
        navigate({ name: "activity", id: item.id });
      }
    };
    return (
      <View
        testID={`activity-card-${item.id}`}
        role="button"
        accessibilityState={{
          selected: source === "discover" && selectedActivityId() === item.id,
        }}
        onPress={onPress}
        class={
          source === "discover" && selectedActivityId() === item.id
            ? "gap-1 rounded-(--radius-card) border border-(--amber-line) bg-(--amber-soft) p-4 shadow-card"
            : "gap-1 rounded-(--radius-card) border border-border bg-card p-4 shadow-card"
        }
      >
        <PlaceCover
          testID={`activity-cover-${item.id}`}
          place={{
            id: item.primary_location.id,
            name: item.primary_location.name,
            images:
              item.primary_location.cover_image === null ? [] : [item.primary_location.cover_image],
          }}
          style={{ width: "100%", height: 132, borderWidth: 1, borderColor: token("border") }}
          monogramSize={64}
          decorSize={104}
          radius={12}
        />
        <Text class="text-base font-bold text-foreground">{item.title}</Text>
        <Text testID={`activity-card-time-${item.id}`} class="text-sm text-muted-foreground">
          {activityListTime(item.starts_at, item.timezone)}
        </Text>
        <Text class="text-sm text-muted-foreground">
          {`${item.primary_location.name} · ${hostCredit(item.host.nickname)}`}
        </Text>
        <View
          class={
            activityStatusTone(item) === "pink"
              ? "self-start rounded-(--radius-chip) bg-(--pink) px-3 py-1"
              : activityStatusTone(item) === "amber"
                ? "self-start rounded-(--radius-chip) bg-(--amber-soft) px-3 py-1"
                : activityStatusTone(item) === "green"
                  ? "self-start rounded-(--radius-chip) bg-(--green-soft) px-3 py-1"
                  : "self-start rounded-(--radius-chip) bg-muted px-3 py-1"
          }
        >
          <Text
            testID={`activity-card-spots-${item.id}`}
            class={
              activityStatusTone(item) === "pink"
                ? "text-xs font-semibold text-(--pink-ink)"
                : activityStatusTone(item) === "amber"
                  ? "text-xs font-semibold text-(--amber-ink)"
                  : activityStatusTone(item) === "green"
                    ? "text-xs font-semibold text-(--green)"
                    : "text-xs font-semibold text-muted-foreground"
            }
          >
            {activityCardStatus(item)}
          </Text>
        </View>
      </View>
    );
  }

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

  function discoverTagGroupTone(group: DiscoverTagGroupId): { chip: string; text: string } {
    switch (group) {
      case "outdoor":
        return { chip: "border-(--green-soft) bg-(--green-soft)", text: "text-(--green)" };
      case "city":
        return {
          chip: "border-(--amber-border) bg-(--amber-soft)",
          text: "text-(--amber-ink)",
        };
      case "social":
        return { chip: "border-(--pink) bg-(--pink)", text: "text-(--pink-ink)" };
      default:
        return { chip: "border-border bg-muted", text: "text-(--ink-2)" };
    }
  }

  function discoverTypeRow() {
    return (
      <View class="flex-row items-center gap-2">
        <Scroll
          testID="discover-type-scroll"
          horizontal={true}
          scrollbar={false}
          class="flex-1"
          contentClass="flex-row items-center gap-2"
        >
          <Each of={ACTIVITY_TYPES} key={(entry) => entry.value}>
            {(entry) => {
              const option = entry();
              return (
                <View
                  testID={`filter-type-${option.value}`}
                  role="button"
                  accessibilityLabel={`玩法：${option.label}`}
                  accessibilityState={{ selected: discoverFilterState().type === option.value }}
                  onPress={() => pressDiscoverType(option.value)}
                  style={
                    discoverFilterState().type === option.value
                      ? { transform: [{ scale: typePulse }] }
                      : undefined
                  }
                  class={
                    discoverFilterState().type === option.value
                      ? "min-h-10 shrink-0 flex-row items-center gap-1 rounded-(--radius-chip) bg-primary px-3 py-1.5"
                      : "min-h-10 shrink-0 flex-row items-center gap-1 rounded-(--radius-chip) border border-border bg-card px-3 py-1.5"
                  }
                >
                  <Text class="text-sm">{discoverTypeEmoji(option.value)}</Text>
                  <Text
                    class={
                      discoverFilterState().type === option.value
                        ? "text-xs font-semibold text-primary-foreground"
                        : "text-xs text-(--ink-2)"
                    }
                  >
                    {option.label}
                  </Text>
                  <If when={discoverFilterState().type === option.value}>
                    <Text class="text-xs font-bold text-primary-foreground">✓</Text>
                  </If>
                </View>
              );
            }}
          </Each>
        </Scroll>
        <If when={hasDiscoverFilters()}>
          <View
            testID="filter-clear"
            role="button"
            accessibilityLabel="清除筛选"
            onPress={() => applyDiscoverFilters(null, [])}
            class="min-h-10 shrink-0 items-center justify-center rounded-(--radius-chip) bg-(--amber-soft) px-3 active:bg-(--amber-border)"
          >
            <Text class="text-xs font-semibold text-(--amber-ink)">清除</Text>
          </View>
        </If>
      </View>
    );
  }

  function discoverTagRow() {
    return (
      <If when={tags().length > 0}>
        <View class="flex-row items-center gap-2">
          <Scroll
            testID="discover-tag-scroll"
            horizontal={true}
            scrollbar={false}
            class="flex-1"
            contentClass="flex-row items-center gap-2"
          >
            <Each
              of={selectedDiscoverTags(tags(), discoverFilterState().tagIds)}
              key={(entry) => `selected-${entry.id}`}
            >
              {(entry) => {
                const tag = entry();
                return (
                  <View
                    testID={`filter-tag-${tag.id}`}
                    role="button"
                    accessibilityLabel={`已选标签：${tag.name}，点按取消`}
                    accessibilityState={{ selected: true }}
                    onPress={() => removeDiscoverTag(tag.id)}
                    class="min-h-10 shrink-0 flex-row items-center gap-1 rounded-(--radius-chip) bg-primary px-3 py-1.5"
                  >
                    <Text class="text-xs font-semibold text-primary-foreground">
                      {`${discoverTagEmoji(tag)} ${tag.name}`}
                    </Text>
                    <Text class="text-sm font-bold text-primary-foreground">×</Text>
                  </View>
                );
              }}
            </Each>
            <Each
              of={commonDiscoverTags(tags(), discoverFilterState().tagIds)}
              key={(entry) => `common-${entry.id}`}
            >
              {(entry) => {
                const tag = entry();
                return (
                  <View
                    testID={`filter-common-tag-${tag.id}`}
                    role="button"
                    accessibilityLabel={`标签：${tag.name}`}
                    accessibilityState={{ selected: false }}
                    onPress={() => addDiscoverTag(tag.id)}
                    class="min-h-10 shrink-0 flex-row items-center gap-1 rounded-(--radius-chip) border border-border bg-card px-3 py-1.5 active:bg-(--amber-soft)"
                  >
                    <Text class="text-xs text-(--ink-2)">
                      {`${discoverTagEmoji(tag)} ${tag.name}`}
                    </Text>
                  </View>
                );
              }}
            </Each>
          </Scroll>
          <View
            testID="filter-tags-open"
            role="button"
            accessibilityLabel={
              discoverFilterState().tagIds.length > 0
                ? `选择标签，已选 ${discoverFilterState().tagIds.length} 个`
                : "选择标签"
            }
            onPress={openTagSheet}
            class={
              discoverFilterState().tagIds.length > 0
                ? "min-h-10 shrink-0 items-center justify-center rounded-(--radius-chip) border border-(--amber-line) bg-(--amber-soft) px-3 active:bg-(--amber-border)"
                : "min-h-10 shrink-0 items-center justify-center rounded-(--radius-chip) border border-border bg-card px-3 active:bg-(--amber-soft)"
            }
          >
            <Text
              class={
                discoverFilterState().tagIds.length > 0
                  ? "text-xs font-semibold text-(--amber-ink)"
                  : "text-xs font-semibold text-(--ink-2)"
              }
            >
              {discoverFilterState().tagIds.length > 0
                ? `🏷 标签 · ${discoverFilterState().tagIds.length}`
                : "🏷 标签"}
            </Text>
          </View>
        </View>
      </If>
    );
  }

  function discoverFilters() {
    return (
      <View testID="discover-filters" class="gap-2">
        {discoverTypeRow()}
        {discoverTagRow()}
      </View>
    );
  }

  function tagSheetDialog() {
    return (
      <Dialog
        testID="tag-sheet"
        open={true}
        role="dialog"
        accessibilityLabel="选择标签"
        onOpenChange={(event) => {
          if (!event.open) closeTagSheet();
        }}
        class={
          narrow()
            ? "mt-auto w-full flex-col gap-0 overflow-hidden rounded-t-(--radius-panel) bg-card shadow-panel"
            : "mx-auto my-auto w-full max-w-[480px] flex-col gap-0 overflow-hidden rounded-(--radius-panel) bg-card shadow-panel"
        }
        style={{ maxHeight: Math.round(windowSize().height * (narrow() ? 0.78 : 0.85)) }}
        backdropTestID="tag-sheet-backdrop"
        backdropClass="bg-(--overlay)"
      >
        {dialogSnow()}
        <View class="flex-row items-start justify-between gap-3 px-5 pb-3 pt-4">
          <View class="flex-1 gap-1">
            <Text
              testID="tag-sheet-title"
              role="header"
              accessibilityLevel={1}
              class="text-xl font-extrabold tracking-tight text-foreground"
            >
              今天想怎么出门？
            </Text>
            <Text class="text-sm text-muted-foreground">
              挑几个今天想玩的，选中的标签都会满足。
            </Text>
          </View>
          <View
            testID="tag-sheet-close"
            role="button"
            accessibilityLabel="关闭标签选择"
            onPress={closeTagSheet}
            class="h-10 w-10 shrink-0 items-center justify-center rounded-full active:bg-(--amber-soft)"
          >
            <CloseIcon />
          </View>
        </View>
        <Scroll
          testID="tag-sheet-scroll"
          style={{
            maxHeight: Math.max(
              200,
              Math.round(windowSize().height * (narrow() ? 0.78 : 0.85)) - 180,
            ),
          }}
          contentClass="gap-4 px-5 pb-4"
        >
          <If when={tags().length === 0}>
            <Text class="text-sm text-muted-foreground">暂无标签</Text>
          </If>
          <Each of={groupDiscoverTags(tags())} key={(entry) => entry.id}>
            {(entry) => {
              const group = entry();
              const tone = discoverTagGroupTone(group.id);
              return (
                <View class="gap-2">
                  <Text class={`text-sm font-bold ${tone.text}`}>
                    {`${group.emoji} ${group.title}`}
                  </Text>
                  <View class="flex-row flex-wrap gap-2">
                    <Each of={group.tags} key={(tagEntry) => tagEntry.id}>
                      {(tagEntry) => {
                        const tag = tagEntry();
                        return (
                          <View
                            testID={`tag-option-${tag.id}`}
                            role="button"
                            accessibilityLabel={`${discoverTagEmoji(tag)} ${tag.name}`}
                            accessibilityState={{
                              selected: tagSheetDraft().includes(tag.id),
                            }}
                            onPress={() => toggleTagSheetDraft(tag.id)}
                            class={
                              tagSheetDraft().includes(tag.id)
                                ? "min-h-10 flex-row items-center gap-1 rounded-(--radius-chip) bg-primary px-3 py-1.5"
                                : `min-h-10 flex-row items-center gap-1 rounded-(--radius-chip) border px-3 py-1.5 ${tone.chip}`
                            }
                          >
                            <Text
                              class={
                                tagSheetDraft().includes(tag.id)
                                  ? "text-xs font-semibold text-primary-foreground"
                                  : `text-xs ${tone.text}`
                              }
                            >
                              {`${discoverTagEmoji(tag)} ${tag.name}`}
                            </Text>
                            <If when={tagSheetDraft().includes(tag.id)}>
                              <Text class="text-xs font-bold text-primary-foreground">✓</Text>
                            </If>
                          </View>
                        );
                      }}
                    </Each>
                  </View>
                </View>
              );
            }}
          </Each>
        </Scroll>
        <View class="flex-row gap-2 border-t border-border bg-card px-5 pb-5 pt-3">
          <View
            testID="tag-sheet-reset"
            role="button"
            accessibilityState={{ disabled: tagSheetDraft().length === 0 }}
            onPress={() => tagSheetDraft.set([])}
            class="min-h-11 items-center justify-center rounded-(--radius-chip) border border-border bg-card px-4 active:bg-(--amber-soft)"
          >
            <Text class="text-sm font-semibold text-(--ink-2)">重置</Text>
          </View>
          <View
            testID="tag-sheet-confirm"
            role="button"
            onPress={confirmTagSheet}
            class="min-h-11 flex-1 items-center justify-center rounded-(--radius-chip) bg-primary px-4 shadow-amber active:bg-(--amber-deep)"
          >
            <Text class="text-sm font-bold text-primary-foreground">
              {discoverTagSheetConfirmLabel(
                tagSheetDraft(),
                discoverFilterState().tagIds,
                discoverItems().length,
              )}
            </Text>
          </View>
        </View>
      </Dialog>
    );
  }

  function hasDiscoverFilters(): boolean {
    const state = discoverFilterState();
    return state.type !== null || state.tagIds.length > 0;
  }

  function discoverListContent() {
    return (
      <View class="gap-4">
        <Text class="text-xs font-semibold tracking-wide text-(--amber-ink)">
          发现 / 找可加入的活动
        </Text>
        <Text
          role="header"
          accessibilityLevel={1}
          class="text-2xl font-extrabold tracking-tight text-foreground"
        >
          想出门，和谁一起去？
        </Text>
        <Text testID="discover-summary" class="text-sm text-muted-foreground">
          {`${cityName()} · ${discoverItems().length} 个活动可加入`}
        </Text>
        <If when={hasDiscoverFilters()}>
          <Text testID="discover-active-filters" class="text-xs font-semibold text-(--amber-ink)">
            {discoverActiveFilterLabel(
              discoverFilterState().type,
              discoverFilterState().tagIds,
              tags(),
            ) ?? ""}
          </Text>
        </If>
        {discoverFilters()}

        <If when={discoverLoading()}>
          <Text testID="discover-loading" class="text-base text-muted-foreground">
            加载中…
          </Text>
        </If>

        <If when={!discoverLoading() && discoverError() !== null}>
          <Text testID="discover-error" class="text-base text-destructive">
            {discoverError() ?? ""}
          </Text>
          <View
            testID="discover-retry"
            role="button"
            onPress={() => {
              void loadDiscover(true);
            }}
            class="min-h-11 self-start items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-2 active:bg-(--amber-soft)"
          >
            <Text class="text-base font-semibold text-(--ink-2)">重试</Text>
          </View>
        </If>

        <If when={!discoverLoading() && discoverError() === null && discoverItems().length === 0}>
          <View
            testID="discover-empty"
            class="gap-2 rounded-(--radius-card) border border-border bg-card p-4 shadow-card"
          >
            <If when={hasDecoration("tree") || hasDecoration("santa")}>
              <View class="flex-row items-center gap-2">
                <If when={hasDecoration("tree")}>
                  <ChristmasTree testID="festive-tree" size={30} />
                </If>
                <If when={hasDecoration("santa")}>
                  <SantaLineArt testID="festive-santa" size={34} />
                </If>
              </View>
            </If>
            <Text class="text-base font-bold text-foreground">
              {ACTION_COPY.discoverEmptyTitle}
            </Text>
            <Text class="text-sm text-muted-foreground">{ACTION_COPY.discoverEmptyBody}</Text>
            <If when={hasDiscoverFilters()}>
              <View
                testID="discover-clear-filters"
                role="button"
                onPress={() => {
                  const base = route();
                  if (base.name !== "discover") return;
                  navigate({
                    name: "discover",
                    cityId: base.cityId ?? cities()[0]?.id ?? null,
                    type: null,
                    tagIds: [],
                  });
                }}
                class="min-h-11 self-start items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-4 py-2 active:bg-(--amber-soft)"
              >
                <Text class="text-sm font-semibold text-(--ink-2)">
                  {ACTION_COPY.discoverClearFilters}
                </Text>
              </View>
            </If>
          </View>
        </If>

        <If when={!discoverLoading() && discoverError() === null && discoverItems().length > 0}>
          <View role="list" class="gap-3">
            <Each of={discoverItems()} key={(entry) => entry.id}>
              {(entry) => activityCard(entry(), "discover")}
            </Each>
          </View>
          <If when={discoverCursor() !== null}>
            <View
              testID="discover-load-more"
              role="button"
              accessibilityState={{ disabled: discoverLoadingMore() }}
              onPress={() => {
                if (!discoverLoadingMore()) void loadDiscover(false);
              }}
              class="min-h-11 items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
            >
              <Text class="text-sm font-semibold text-(--ink-2)">
                {discoverLoadingMore() ? "加载中…" : ACTION_COPY.discoverLoadMore}
              </Text>
            </View>
          </If>
          <If when={discoverCursor() === null}>
            <Text testID="discover-end" class="text-center text-xs text-muted-foreground">
              {ACTION_COPY.discoverEnd}
            </Text>
          </If>
        </If>
      </View>
    );
  }

  function locationCard(item: LocationPublic) {
    const onPress = () => {
      if (route().name === "places" && !narrow()) {
        selectPlace(item.id);
      } else {
        navigate({ name: "place", id: item.id });
      }
    };
    const suitable = placeSuitableText(item.suitable_activity_types);
    const cardTags = placeCardTags(item.tags);
    return (
      <View
        testID={`location-card-${item.id}`}
        role="button"
        accessibilityState={{ selected: selectedPlaceId() === item.id }}
        onPress={onPress}
        class={
          selectedPlaceId() === item.id
            ? "gap-1 rounded-(--radius-card) border border-(--amber-line) bg-(--amber-soft) p-4 shadow-card"
            : "gap-1 rounded-(--radius-card) border border-border bg-card p-4 shadow-card"
        }
      >
        <PlaceCover
          place={item}
          style={{ width: "100%", height: 132, borderWidth: 1, borderColor: token("border") }}
          monogramSize={64}
          decorSize={104}
          radius={12}
        />
        <Text class="text-base font-bold text-foreground">{item.name}</Text>
        <If when={suitable !== null}>
          <Text
            testID={`location-suitable-${item.id}`}
            class="text-xs font-semibold text-(--amber-ink)"
          >
            {suitable ?? ""}
          </Text>
        </If>
        <Text class="text-sm text-muted-foreground">{item.description}</Text>
        <If when={cardTags.visible.length > 0}>
          <View testID={`location-tags-${item.id}`} class="flex-row flex-wrap items-center gap-1.5">
            <Each of={cardTags.visible} key={(tagEntry) => tagEntry.id}>
              {(tagEntry) => {
                const tag = tagEntry();
                return (
                  <View class="rounded-(--radius-chip) border border-border bg-muted px-2 py-0.5">
                    <Text class="text-xs text-(--ink-2)">{`${discoverTagEmoji(tag)} ${tag.name}`}</Text>
                  </View>
                );
              }}
            </Each>
            <If when={cardTags.extra > 0}>
              <Text
                testID={`location-tags-extra-${item.id}`}
                class="text-xs font-semibold text-muted-foreground"
              >
                {`+${cardTags.extra}`}
              </Text>
            </If>
          </View>
        </If>
        <Text testID={`location-count-${item.id}`} class="text-sm text-muted-foreground">
          {item.open_activity_count > 0 ? `${item.open_activity_count} 个活动可加入` : "暂无活动"}
        </Text>
      </View>
    );
  }

  function placesSearchRow() {
    return (
      <View
        testID="places-search-row"
        class={
          placesSearchFocused()
            ? "min-h-11 flex-row items-center gap-2 rounded-(--radius-field) border border-(--amber-line) bg-card px-3"
            : "min-h-11 flex-row items-center gap-2 rounded-(--radius-field) border border-(--input) bg-card px-3"
        }
        onFocusIn={() => placesSearchFocused.set(true)}
        onFocusOut={() => placesSearchFocused.set(false)}
      >
        <SearchIcon />
        <Input
          testID="places-search"
          value={placesSearchInput()}
          onChange={(event) => changePlacesSearch(event.value)}
          onSubmit={() => commitPlacesSearch(placesSearchInput())}
          placeholder={PLACE_COPY.searchPlaceholder}
          returnKeyType="search"
          autoCapitalize="none"
          autoCorrect={false}
          class="h-10 flex-1 bg-transparent text-base text-foreground placeholder:text-muted-foreground"
        />
        <If when={placesSearchInput().length > 0}>
          <View
            testID="places-search-clear"
            role="button"
            accessibilityLabel={PLACE_COPY.clearSearch}
            onPress={clearPlacesSearch}
            class="h-9 w-8 shrink-0 items-center justify-center rounded-full active:bg-(--amber-soft)"
          >
            <CloseIcon />
          </View>
        </If>
      </View>
    );
  }

  function placesTypeRow() {
    const state = placesFilterState();
    return (
      <View class="flex-row items-center gap-2">
        <Scroll
          testID="places-type-scroll"
          horizontal={true}
          scrollbar={false}
          class="flex-1"
          contentClass="flex-row items-center gap-2"
        >
          <Each of={PLACE_TYPE_OPTIONS} key={(entry) => entry.value}>
            {(entry) => {
              const option = entry();
              const selected = state.type === option.value;
              return (
                <View
                  testID={`places-type-${option.value}`}
                  role="button"
                  accessibilityLabel={`玩法：${option.label}`}
                  accessibilityState={{ selected }}
                  onPress={() => pressPlaceType(option.value)}
                  style={selected ? { transform: [{ scale: typePulse }] } : undefined}
                  class={
                    selected
                      ? "min-h-10 shrink-0 flex-row items-center gap-1 rounded-(--radius-chip) bg-primary px-3 py-1.5"
                      : "min-h-10 shrink-0 flex-row items-center gap-1 rounded-(--radius-chip) border border-border bg-card px-3 py-1.5"
                  }
                >
                  <Text class="text-sm">{discoverTypeEmoji(option.value)}</Text>
                  <Text
                    class={
                      selected
                        ? "text-xs font-semibold text-primary-foreground"
                        : "text-xs text-(--ink-2)"
                    }
                  >
                    {option.label}
                  </Text>
                  <If when={selected}>
                    <Text class="text-xs font-bold text-primary-foreground">✓</Text>
                  </If>
                </View>
              );
            }}
          </Each>
        </Scroll>
        <View
          testID="places-open-only"
          role="button"
          accessibilityLabel={PLACE_COPY.openOnly}
          accessibilityState={{ selected: state.hasOpen }}
          onPress={togglePlacesOpenOnly}
          class={
            state.hasOpen
              ? "min-h-10 shrink-0 flex-row items-center gap-1 rounded-(--radius-chip) bg-primary px-3 py-1.5"
              : "min-h-10 shrink-0 flex-row items-center gap-1 rounded-(--radius-chip) border border-border bg-card px-3 py-1.5"
          }
        >
          <Text
            class={
              state.hasOpen
                ? "text-xs font-semibold text-primary-foreground"
                : "text-xs text-(--ink-2)"
            }
          >
            {PLACE_COPY.openOnly}
          </Text>
          <If when={state.hasOpen}>
            <Text class="text-xs font-bold text-primary-foreground">✓</Text>
          </If>
        </View>
        <If when={hasPlaceFilters(state)}>
          <View
            testID="places-clear"
            role="button"
            accessibilityLabel={PLACE_COPY.clearFilters}
            onPress={clearPlaceFilters}
            class="min-h-10 shrink-0 items-center justify-center rounded-(--radius-chip) bg-(--amber-soft) px-3 active:bg-(--amber-border)"
          >
            <Text class="text-xs font-semibold text-(--amber-ink)">{PLACE_COPY.clearFilters}</Text>
          </View>
        </If>
      </View>
    );
  }

  function placesTagRow() {
    const state = placesFilterState();
    return (
      <If when={tags().length > 0}>
        <View class="flex-row items-center gap-2">
          <Scroll
            testID="places-tag-scroll"
            horizontal={true}
            scrollbar={false}
            class="flex-1"
            contentClass="flex-row items-center gap-2"
          >
            <Each
              of={selectedDiscoverTags(tags(), state.tagIds)}
              key={(entry) => `selected-${entry.id}`}
            >
              {(entry) => {
                const tag = entry();
                return (
                  <View
                    testID={`places-tag-${tag.id}`}
                    role="button"
                    accessibilityLabel={`已选标签：${tag.name}，点按取消`}
                    accessibilityState={{ selected: true }}
                    onPress={() => removePlaceTag(tag.id)}
                    class="min-h-10 shrink-0 flex-row items-center gap-1 rounded-(--radius-chip) bg-primary px-3 py-1.5"
                  >
                    <Text class="text-xs font-semibold text-primary-foreground">
                      {`${discoverTagEmoji(tag)} ${tag.name}`}
                    </Text>
                    <Text class="text-sm font-bold text-primary-foreground">×</Text>
                  </View>
                );
              }}
            </Each>
            <Each
              of={commonDiscoverTags(tags(), state.tagIds)}
              key={(entry) => `common-${entry.id}`}
            >
              {(entry) => {
                const tag = entry();
                return (
                  <View
                    testID={`places-tag-common-${tag.id}`}
                    role="button"
                    accessibilityLabel={`标签：${tag.name}`}
                    accessibilityState={{ selected: false }}
                    onPress={() => addPlaceTag(tag.id)}
                    class="min-h-10 shrink-0 flex-row items-center gap-1 rounded-(--radius-chip) border border-border bg-card px-3 py-1.5 active:bg-(--amber-soft)"
                  >
                    <Text class="text-xs text-(--ink-2)">
                      {`${discoverTagEmoji(tag)} ${tag.name}`}
                    </Text>
                  </View>
                );
              }}
            </Each>
          </Scroll>
          <View
            testID="places-tags-open"
            role="button"
            accessibilityLabel={
              state.tagIds.length > 0 ? `选择标签，已选 ${state.tagIds.length} 个` : "选择标签"
            }
            onPress={openPlaceTagSheet}
            class={
              state.tagIds.length > 0
                ? "min-h-10 shrink-0 items-center justify-center rounded-(--radius-chip) border border-(--amber-line) bg-(--amber-soft) px-3 active:bg-(--amber-border)"
                : "min-h-10 shrink-0 items-center justify-center rounded-(--radius-chip) border border-border bg-card px-3 active:bg-(--amber-soft)"
            }
          >
            <Text
              class={
                state.tagIds.length > 0
                  ? "text-xs font-semibold text-(--amber-ink)"
                  : "text-xs font-semibold text-(--ink-2)"
              }
            >
              {state.tagIds.length > 0
                ? `${PLACE_COPY.tagsOpen} · ${state.tagIds.length}`
                : PLACE_COPY.tagsOpen}
            </Text>
          </View>
        </View>
      </If>
    );
  }

  function placesFilters() {
    return (
      <View testID="places-filters" class="gap-2">
        {placesTypeRow()}
        {placesTagRow()}
      </View>
    );
  }

  function placesTagSheetDialog() {
    const draft = placesTagSheetDraft();
    return (
      <Dialog
        testID="places-tag-sheet"
        open={true}
        role="dialog"
        accessibilityLabel={PLACE_COPY.tagSheetTitle}
        onOpenChange={(event) => {
          if (!event.open) closePlaceTagSheet();
        }}
        class={
          narrow()
            ? "mt-auto w-full flex-col gap-0 overflow-hidden rounded-t-(--radius-panel) bg-card shadow-panel"
            : "mx-auto my-auto w-full max-w-[480px] flex-col gap-0 overflow-hidden rounded-(--radius-panel) bg-card shadow-panel"
        }
        style={{ maxHeight: Math.round(windowSize().height * (narrow() ? 0.78 : 0.85)) }}
        backdropTestID="places-tag-sheet-backdrop"
        backdropClass="bg-(--overlay)"
      >
        {dialogSnow()}
        <View class="flex-row items-start justify-between gap-3 px-5 pb-3 pt-4">
          <View class="flex-1 gap-1">
            <Text
              testID="places-tag-sheet-title"
              role="header"
              accessibilityLevel={1}
              class="text-xl font-extrabold tracking-tight text-foreground"
            >
              {PLACE_COPY.tagSheetTitle}
            </Text>
            <Text class="text-sm text-muted-foreground">{PLACE_COPY.tagSheetSubtitle}</Text>
          </View>
          <View
            testID="places-tag-sheet-close"
            role="button"
            accessibilityLabel={PLACE_COPY.tagSheetCancel}
            onPress={closePlaceTagSheet}
            class="h-10 w-10 shrink-0 items-center justify-center rounded-full active:bg-(--amber-soft)"
          >
            <CloseIcon />
          </View>
        </View>
        <Scroll
          testID="places-tag-sheet-scroll"
          style={{
            maxHeight: Math.max(
              200,
              Math.round(windowSize().height * (narrow() ? 0.78 : 0.85)) - 200,
            ),
          }}
          contentClass="gap-4 px-5 pb-4"
        >
          <If when={tags().length === 0}>
            <Text class="text-sm text-muted-foreground">暂无标签</Text>
          </If>
          <Each of={groupDiscoverTags(tags())} key={(entry) => entry.id}>
            {(entry) => {
              const group = entry();
              const tone = discoverTagGroupTone(group.id);
              return (
                <View class="gap-2">
                  <Text class={`text-sm font-bold ${tone.text}`}>
                    {`${group.emoji} ${group.title}`}
                  </Text>
                  <View class="flex-row flex-wrap gap-2">
                    <Each of={group.tags} key={(tagEntry) => tagEntry.id}>
                      {(tagEntry) => {
                        const tag = tagEntry();
                        const selected = draft.includes(tag.id);
                        return (
                          <View
                            testID={`places-tag-option-${tag.id}`}
                            role="button"
                            accessibilityLabel={`${discoverTagEmoji(tag)} ${tag.name}`}
                            accessibilityState={{ selected }}
                            onPress={() => togglePlaceTagSheetDraft(tag.id)}
                            class={
                              selected
                                ? "min-h-10 flex-row items-center gap-1 rounded-(--radius-chip) bg-primary px-3 py-1.5"
                                : `min-h-10 flex-row items-center gap-1 rounded-(--radius-chip) border px-3 py-1.5 ${tone.chip}`
                            }
                          >
                            <Text
                              class={
                                selected
                                  ? "text-xs font-semibold text-primary-foreground"
                                  : `text-xs ${tone.text}`
                              }
                            >
                              {`${discoverTagEmoji(tag)} ${tag.name}`}
                            </Text>
                            <If when={selected}>
                              <Text class="text-xs font-bold text-primary-foreground">✓</Text>
                            </If>
                          </View>
                        );
                      }}
                    </Each>
                  </View>
                </View>
              );
            }}
          </Each>
        </Scroll>
        <View class="flex-row gap-2 border-t border-border bg-card px-5 pb-5 pt-3">
          <View
            testID="places-tag-reset"
            role="button"
            accessibilityState={{ disabled: draft.length === 0 }}
            onPress={() => placesTagSheetDraft.set([])}
            class="min-h-11 items-center justify-center rounded-(--radius-chip) border border-border bg-card px-3 active:bg-(--amber-soft)"
          >
            <Text class="text-sm font-semibold text-(--ink-2)">{PLACE_COPY.tagSheetReset}</Text>
          </View>
          <View
            testID="places-tag-cancel"
            role="button"
            onPress={closePlaceTagSheet}
            class="min-h-11 items-center justify-center rounded-(--radius-chip) border border-border bg-card px-3 active:bg-(--amber-soft)"
          >
            <Text class="text-sm font-semibold text-(--ink-2)">{PLACE_COPY.tagSheetCancel}</Text>
          </View>
          <View
            testID="places-tag-apply"
            role="button"
            onPress={confirmPlaceTagSheet}
            class="min-h-11 flex-1 items-center justify-center rounded-(--radius-chip) bg-primary px-4 shadow-amber active:bg-(--amber-deep)"
          >
            <Text class="text-sm font-bold text-primary-foreground">
              {PLACE_COPY.tagSheetApply}
            </Text>
          </View>
        </View>
      </Dialog>
    );
  }

  function placesListContent() {
    return (
      <View class="gap-4">
        <Text class="text-xs font-semibold tracking-wide text-(--amber-ink)">地点 / 地点列表</Text>
        <Text
          role="header"
          accessibilityLevel={1}
          class="text-2xl font-extrabold tracking-tight text-foreground"
        >
          {`逛${cityName()}的地点`}
        </Text>
        {placesSearchRow()}
        {placesFilters()}

        <If when={placesLoading()}>
          <Text testID="places-loading" class="text-base text-muted-foreground">
            加载中…
          </Text>
        </If>

        <If when={!placesLoading() && placesError() !== null}>
          <Text testID="places-error" class="text-base text-destructive">
            {placesError() ?? ""}
          </Text>
          <View
            testID="places-retry"
            role="button"
            onPress={() => {
              void loadPlaces(true);
            }}
            class="min-h-11 self-start items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-2 active:bg-(--amber-soft)"
          >
            <Text class="text-base font-semibold text-(--ink-2)">重试</Text>
          </View>
        </If>

        <If when={!placesLoading() && placesError() === null && placesItems().length === 0}>
          <If when={hasPlaceFilters(placesFilterState())}>
            <View
              testID="places-empty-filtered"
              class="gap-3 rounded-(--radius-card) border border-border bg-card p-4 shadow-card"
            >
              <View class="gap-2">
                <Text class="text-base font-bold text-foreground">
                  {PLACE_COPY.filteredEmptyTitle}
                </Text>
                <Text class="text-sm text-muted-foreground">{PLACE_COPY.filteredEmptyBody}</Text>
              </View>
              <View
                testID="places-empty-clear"
                role="button"
                onPress={clearPlaceFilters}
                class="min-h-11 self-start items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-4 py-2 active:bg-(--amber-soft)"
              >
                <Text class="text-sm font-semibold text-(--ink-2)">
                  {PLACE_COPY.clearConditions}
                </Text>
              </View>
            </View>
          </If>
          <If when={!hasPlaceFilters(placesFilterState())}>
            <View
              testID="places-empty"
              class="gap-2 rounded-(--radius-card) border border-border bg-card p-4 shadow-card"
            >
              <If when={hasDecoration("tree")}>
                <ChristmasTree testID="festive-tree" size={30} />
              </If>
              <Text class="text-base font-bold text-foreground">这座城市还没有开放的地点</Text>
              <Text class="text-sm text-muted-foreground">等有新的地点开放后再来看看。</Text>
            </View>
          </If>
        </If>

        <If when={!placesLoading() && placesError() === null && placesItems().length > 0}>
          <View role="list" class="gap-3">
            <Each of={placesItems()} key={(entry) => entry.id}>
              {(entry) => locationCard(entry())}
            </Each>
          </View>
          <If when={placesCursor() !== null}>
            <View
              testID="places-load-more"
              role="button"
              accessibilityState={{ disabled: placesLoadingMore() }}
              onPress={() => {
                if (!placesLoadingMore()) void loadPlaces(false);
              }}
              class="min-h-11 items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
            >
              <Text class="text-sm font-semibold text-(--ink-2)">
                {placesLoadingMore() ? "加载中…" : "加载更多地点"}
              </Text>
            </View>
          </If>
        </If>
      </View>
    );
  }

  function placeDetailContent() {
    const place = placeDetail();
    const activities = placeActivities();
    const suitable = placeSuitableText(place?.suitable_activity_types);
    const placeTags = place?.tags ?? [];
    return (
      <View class="gap-4">
        <View class="flex-row items-center justify-between gap-2">
          <If when={route().name === "place"}>
            <View
              testID="place-back"
              role="button"
              onPress={() => goBack(placesRouteForBack())}
              class="min-h-11 justify-center px-1"
            >
              <Text class="text-sm text-muted-foreground">{ACTION_COPY.back}</Text>
            </View>
          </If>
          <If when={!placeLoading() && placeError() === null && place !== null}>
            <View
              testID="place-share"
              role="button"
              onPress={openPlaceShare}
              class="ml-auto min-h-11 flex-row items-center rounded-(--radius-chip) px-2 py-1"
            >
              <Text class="text-sm font-semibold text-(--amber-ink) underline underline-offset-2">
                {POSTER_COPY.placeShare}
              </Text>
            </View>
          </If>
        </View>
        <If when={notice() !== null}>
          <Text testID="notice" class="text-base text-foreground">
            {notice() ?? ""}
          </Text>
        </If>
        <If when={placeLoading()}>
          <Text testID="place-loading" class="text-base text-muted-foreground">
            加载中…
          </Text>
        </If>

        <If when={!placeLoading() && placeError() !== null}>
          <Text testID="place-error" class="text-base text-destructive">
            {placeError() ?? ""}
          </Text>
          <View
            testID="place-retry"
            role="button"
            onPress={() => {
              const id = currentPlaceId();
              if (id !== null) void loadPlace(id);
            }}
            class="min-h-11 self-start items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-2 active:bg-(--amber-soft)"
          >
            <Text class="text-base font-semibold text-(--ink-2)">重试</Text>
          </View>
        </If>

        <If when={!placeLoading() && placeError() === null && place !== null}>
          <PlaceCover
            testID="place-detail-cover"
            place={place ?? { id: "", name: "" }}
            style={{ width: "100%", height: 136, borderWidth: 1, borderColor: token("border") }}
            monogramSize={72}
            decorSize={116}
            radius={12}
          />
          <Text class="text-xs font-semibold tracking-wide text-(--amber-ink)">
            地点 / 地点介绍
          </Text>
          <Text
            testID="place-name"
            role="header"
            accessibilityLevel={1}
            class="text-2xl font-extrabold tracking-tight text-foreground"
          >
            {place?.name ?? ""}
          </Text>
          <Text testID="place-description" class="text-base text-foreground">
            {place && place.description.length > 0 ? place.description : "暂无介绍"}
          </Text>
          <If when={place !== null && place.address !== null && place.address.length > 0}>
            <Text testID="place-address" class="text-sm text-muted-foreground">
              {place?.address ?? ""}
            </Text>
          </If>
          <If when={suitable !== null}>
            <Text testID="place-suitable" class="text-sm font-semibold text-(--amber-ink)">
              {suitable ?? ""}
            </Text>
          </If>
          <If when={placeTags.length > 0}>
            <View testID="place-tags" class="flex-row flex-wrap items-center gap-1.5">
              <Each of={placeTags} key={(tagEntry) => tagEntry.id}>
                {(tagEntry) => {
                  const tag = tagEntry();
                  return (
                    <View class="rounded-(--radius-chip) border border-border bg-card px-3 py-1">
                      <Text class="text-xs text-(--ink-2)">
                        {`${discoverTagEmoji(tag)} ${tag.name}`}
                      </Text>
                    </View>
                  );
                }}
              </Each>
            </View>
          </If>

          <View class="gap-1">
            <Text class="text-lg font-bold text-foreground">这里的活动</Text>
            <Text testID="place-activity-count" class="text-sm text-muted-foreground">
              {`${place?.open_activity_count ?? 0} 个活动`}
            </Text>
          </View>

          <If when={placeActivitiesLoading() && activities.length === 0}>
            <Text testID="place-activities-loading" class="text-base text-muted-foreground">
              加载中…
            </Text>
          </If>

          <If when={placeActivitiesError() !== null}>
            <Text testID="place-activities-error" class="text-base text-destructive">
              {placeActivitiesError() ?? ""}
            </Text>
            <View
              testID="place-activities-retry"
              role="button"
              onPress={() => {
                const id = currentPlaceId();
                if (id !== null) void loadPlaceActivities(id, true);
              }}
              class="min-h-11 self-start items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-2 active:bg-(--amber-soft)"
            >
              <Text class="text-base font-semibold text-(--ink-2)">重试</Text>
            </View>
          </If>

          <If
            when={
              !placeActivitiesLoading() &&
              placeActivitiesError() === null &&
              activities.length === 0
            }
          >
            <View
              testID="place-empty"
              class="gap-3 rounded-(--radius-card) border border-border bg-card p-4 shadow-card"
            >
              <Text class="text-base font-bold text-foreground">
                {ACTION_COPY.placeActivitiesEmptyTitle}
              </Text>
              <Text class="text-sm text-muted-foreground">
                {narrow()
                  ? ACTION_COPY.placeActivitiesEmptyBody
                  : ACTION_COPY.placeActivitiesEmptyBodyWide}
              </Text>
              <View class="flex-row flex-wrap gap-2">
                <View
                  testID="place-see-places"
                  role="button"
                  onPress={() => {
                    selectedPlaceId.set(null);
                    navigate({ name: "places", cityId: currentCityId() });
                  }}
                  class="min-h-11 items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-4 py-2 active:bg-(--amber-soft)"
                >
                  <Text class="text-sm font-semibold text-(--ink-2)">
                    {ACTION_COPY.placeSeeOtherPlaces}
                  </Text>
                </View>
                <View
                  testID="place-see-all"
                  role="button"
                  onPress={() =>
                    navigate({
                      name: "discover",
                      cityId: currentCityId(),
                      type: null,
                      tagIds: [],
                    })
                  }
                  class="min-h-11 items-center justify-center rounded-(--radius-chip) bg-primary px-4 py-2 shadow-amber active:bg-(--amber-deep)"
                >
                  <Text class="text-sm font-bold text-primary-foreground">
                    {narrow() ? ACTION_COPY.placeSeeAll : ACTION_COPY.placeSeeAllWide}
                  </Text>
                </View>
              </View>
            </View>
          </If>

          <If when={placeActivitiesError() === null && activities.length > 0}>
            <View role="list" class="gap-3">
              <Each of={placeActivities()} key={(entry) => entry.id}>
                {(entry) => activityCard(entry(), "place")}
              </Each>
            </View>
            <If when={placeActivitiesCursor() !== null}>
              <View
                testID="place-load-more"
                role="button"
                accessibilityState={{ disabled: placeActivitiesLoading() }}
                onPress={() => {
                  const id = currentPlaceId();
                  if (id !== null && !placeActivitiesLoading()) {
                    void loadPlaceActivities(id, false);
                  }
                }}
                class="min-h-11 items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
              >
                <Text class="text-sm font-semibold text-(--ink-2)">
                  {placeActivitiesLoading() ? "加载中…" : "加载更多活动"}
                </Text>
              </View>
            </If>
          </If>
        </If>
      </View>
    );
  }

  function joinedStatusText(current: ActivityDetail): string {
    if (current.viewer?.role === "host") return "你是发起人";
    if (current.lifecycle === "pending_confirmation") return ACTION_COPY.memberPending;
    if (current.lifecycle === "confirmed") return "已加入，活动已成行";
    if (current.lifecycle === "in_progress") return "已加入，活动进行中";
    if (current.lifecycle === "ended") return "已加入，活动已结束";
    if (current.lifecycle === "cancelled") return "已加入，活动已取消";
    return "已加入";
  }

  function lifecycleTone(lifecycle: string): "pink" | "green" | "muted" {
    if (lifecycle === "pending_confirmation") return "pink";
    if (lifecycle === "confirmed" || lifecycle === "in_progress") return "green";
    return "muted";
  }

  function detailSpotsText(current: ActivityDetail): string {
    if (current.lifecycle === "pending_confirmation" && current.spots_left <= 0) {
      return `已满员 · ${current.going_count}/${current.capacity} 人`;
    }
    return spotsLabel(current.going_count, current.capacity, Math.max(0, current.spots_left));
  }

  function activityDetailContent() {
    const current = detail();
    const viewer = current?.viewer ?? null;
    const lifecycle = current?.lifecycle ?? "";
    const timezone = current?.timezone ?? "Asia/Shanghai";
    const publicCanJoin =
      current !== null &&
      current.lifecycle === "pending_confirmation" &&
      current.recruitment_open &&
      current.spots_left > 0;
    const stateCopy = current ? activityStateCopy(current.lifecycle, current.spots_left) : null;
    const tipId = memberTipId();
    const hasRemovableMembers =
      viewer?.can_remove_members === true && members().some((entry) => entry.role === "member");
    return (
      <View class="gap-5">
        <If when={route().name === "activity"}>
          <View
            testID="activity-back"
            role="button"
            onPress={() => goBack(discoverRouteForBack())}
            class="min-h-11 self-start flex-row items-center rounded-(--radius-chip) px-2 active:bg-(--amber-soft)"
          >
            <Text class="text-sm font-semibold text-(--ink-2)">{ACTION_COPY.back}</Text>
          </View>
        </If>
        <If when={loading()}>
          <Text testID="loading" class="text-base text-muted-foreground">
            加载中…
          </Text>
        </If>

        <If when={!loading() && loadError() !== null}>
          <Text testID="load-error" class="text-base text-destructive">
            {loadError() ?? ""}
          </Text>
          <View
            testID="activity-retry"
            role="button"
            onPress={() => {
              const id = currentActivityId();
              if (id !== null) void loadActivity(id);
            }}
            class="min-h-11 self-start items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-2 active:bg-(--amber-soft)"
          >
            <Text class="text-base font-semibold text-(--ink-2)">重试</Text>
          </View>
        </If>

        <If when={!loading() && loadError() === null && current !== null}>
          <View class="gap-2">
            <Text class="text-xs font-semibold tracking-wide text-(--amber-ink)">
              {`活动详情 / ${activityTypeLabel(current?.type ?? "")}`}
            </Text>
            <Text
              testID="activity-title"
              class="text-2xl font-extrabold tracking-tight text-foreground"
            >
              {current?.title ?? ""}
            </Text>
            <View class="flex-row flex-wrap items-center gap-2 pt-1">
              <View
                class={
                  lifecycleTone(lifecycle) === "pink"
                    ? "rounded-(--radius-chip) bg-(--pink) px-3 py-1"
                    : lifecycleTone(lifecycle) === "green"
                      ? "rounded-(--radius-chip) bg-(--green-soft) px-3 py-1"
                      : "rounded-(--radius-chip) bg-muted px-3 py-1"
                }
              >
                <Text
                  testID="activity-lifecycle"
                  class={
                    lifecycleTone(lifecycle) === "pink"
                      ? "text-xs font-semibold text-(--pink-ink)"
                      : lifecycleTone(lifecycle) === "green"
                        ? "text-xs font-semibold text-(--green)"
                        : "text-xs font-semibold text-muted-foreground"
                  }
                >
                  {lifecycleLabel(lifecycle)}
                </Text>
              </View>
              <View
                testID={
                  lifecycle === "pending_confirmation" && (current?.spots_left ?? 0) <= 0
                    ? "activity-full-badge"
                    : undefined
                }
                class={
                  lifecycle === "pending_confirmation" &&
                  (current?.spots_left ?? 0) > 0 &&
                  current?.recruitment_open === true
                    ? "rounded-(--radius-chip) bg-(--pink) px-3 py-1"
                    : lifecycle === "pending_confirmation" && (current?.spots_left ?? 0) <= 0
                      ? "rounded-(--radius-chip) bg-(--amber-soft) px-3 py-1"
                      : "rounded-(--radius-chip) bg-muted px-3 py-1"
                }
              >
                <Text
                  testID="activity-spots"
                  class={
                    lifecycle === "pending_confirmation" &&
                    (current?.spots_left ?? 0) > 0 &&
                    current?.recruitment_open === true
                      ? "text-xs font-semibold text-(--pink-ink)"
                      : lifecycle === "pending_confirmation" && (current?.spots_left ?? 0) <= 0
                        ? "text-xs font-semibold text-(--amber-ink)"
                        : "text-xs font-semibold text-muted-foreground"
                  }
                >
                  {current ? detailSpotsText(current) : ""}
                </Text>
              </View>
            </View>
            <If when={lifecycleDescription(lifecycle).length > 0}>
              <Text testID="activity-lifecycle-note" class="text-sm text-muted-foreground">
                {lifecycleDescription(lifecycle)}
              </Text>
            </If>
          </View>

          <View class="gap-3 rounded-(--radius-card) border border-border bg-card p-4 shadow-card">
            <View class="flex-row items-center justify-between gap-2">
              <Text
                testID="activity-date"
                class="flex-1 text-xs font-semibold tracking-wide text-(--amber-ink)"
              >
                {activityDateLine(current?.starts_at ?? "", timezone)}
              </Text>
              <View class="rounded-(--radius-chip) bg-muted px-2.5 py-1">
                <Text testID="activity-going" class="text-xs font-medium text-(--ink-2)">
                  {`${current?.going_count ?? 0} / ${current?.capacity ?? 0} 人同行`}
                </Text>
              </View>
            </View>
            <Text
              testID="activity-time"
              class="text-2xl font-extrabold tracking-tight text-foreground"
            >
              {activityTimeRange(current?.starts_at ?? "", current?.ends_at ?? "", timezone)}
            </Text>
            <View class="h-px w-full bg-(--line-2)" />
            <View class="gap-0.5">
              <View class="flex-row items-center gap-2">
                <Text class="text-xs font-semibold text-muted-foreground">主地点</Text>
                <Text
                  testID="activity-location"
                  class="flex-1 text-base font-semibold text-foreground"
                >
                  {current?.primary_location.name ?? ""}
                </Text>
              </View>
              <If when={(current?.primary_location.address ?? "").length > 0}>
                <Text testID="activity-address" class="text-xs text-muted-foreground">
                  {current?.primary_location.address ?? ""}
                </Text>
              </If>
            </View>
          </View>

          <View class="gap-2">
            <Text class="text-base font-bold text-foreground">路线与说明</Text>
            <Text testID="activity-description" class="text-base leading-relaxed text-(--ink-2)">
              {current && current.description.length > 0
                ? current.description
                : "发起人还没有补充说明。"}
            </Text>
            <If when={(current?.tags ?? []).length > 0}>
              <View class="flex-row flex-wrap gap-2 pt-1">
                <Each of={current?.tags ?? []} key={(entry) => entry.id}>
                  {(entry) => (
                    <View class="rounded-(--radius-chip) border border-border bg-card px-3 py-1">
                      <Text class="text-xs text-(--ink-2)">{entry().name}</Text>
                    </View>
                  )}
                </Each>
              </View>
            </If>
          </View>

          <View class="flex-row items-center justify-between gap-2 rounded-(--radius-card) border border-border bg-card px-4 shadow-card">
            <Text testID="activity-host" class="text-sm text-(--ink-2)">
              {(() => {
                const name = displayNickname(current?.host.nickname, "");
                return name.length > 0 ? `发起人　${name}` : "发起人";
              })()}
            </Text>
            <View
              testID="share-activity"
              role="button"
              onPress={openShare}
              class="min-h-11 flex-row items-center rounded-(--radius-chip) px-3 py-1 active:bg-(--amber-soft)"
            >
              <Text class="text-sm font-semibold text-(--amber-ink) underline underline-offset-2">
                分享活动 ↗
              </Text>
            </View>
          </View>

          <If when={viewer?.can_view_members === true}>
            <View class="gap-4">
              <View class="flex-row items-center justify-between gap-2">
                <Text class="text-base font-bold text-foreground">{ACTION_COPY.membersTitle}</Text>
                <If when={members().length > 0}>
                  <Text class="text-xs text-muted-foreground">{`${members().length} 人`}</Text>
                </If>
              </View>
              <If when={membersLoading() && members().length === 0}>
                <Text testID="members-loading" class="text-sm text-muted-foreground">
                  加载中…
                </Text>
              </If>
              <If when={membersError() !== null}>
                <Text testID="members-error" class="text-sm text-destructive">
                  {membersError() ?? ""}
                </Text>
                <View
                  testID="members-retry"
                  role="button"
                  onPress={() => {
                    const id = current?.id;
                    if (id) void loadMembers(id);
                  }}
                  class="min-h-11 self-start items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-4 py-2 active:bg-(--amber-soft)"
                >
                  <Text class="text-sm font-semibold text-(--ink-2)">重试</Text>
                </View>
              </If>
              <If when={members().length > 0}>
                <View
                  role="list"
                  class="flex-row flex-wrap items-center gap-2 rounded-(--radius-card) border border-border bg-card p-4 shadow-card"
                >
                  <Each of={members()} key={(entry) => entry.user_id}>
                    {(entry) => {
                      const member = entry();
                      const name = memberNickname(member);
                      const label =
                        member.role === "host" ? `${name} · ${ACTION_COPY.hostRole}` : name;
                      const removable =
                        viewer?.can_remove_members === true && member.role === "member";
                      const tipOpen = tipId === member.user_id;
                      return (
                        <View style={{ position: "relative" }}>
                          <If when={tipOpen}>
                            <View
                              style={{
                                position: "absolute",
                                top: -32,
                                left: -56,
                                right: -56,
                                alignItems: "center",
                                pointerEvents: "none",
                                zIndex: 30,
                              }}
                            >
                              <View
                                testID={`member-tip-${member.user_id}`}
                                class="rounded-(--radius-chip) bg-foreground px-2.5 py-1 shadow-card"
                              >
                                <Text class="text-xs font-semibold text-background">{label}</Text>
                              </View>
                            </View>
                          </If>
                          <View
                            testID={`member-${member.user_id}`}
                            role={removable ? "button" : undefined}
                            accessibilityLabel={label}
                            onPress={() => {
                              if (removable) {
                                memberTipId.set(null);
                                openConfirm({
                                  kind: "remove",
                                  userId: member.user_id,
                                  nickname: name,
                                });
                              } else {
                                memberTipId.set(
                                  memberTipId() === member.user_id ? null : member.user_id,
                                );
                              }
                            }}
                            onMouseEnter={() => memberTipId.set(member.user_id)}
                            onMouseLeave={() => {
                              if (memberTipId() === member.user_id) memberTipId.set(null);
                            }}
                            onPressUp={() => {
                              if (memberTipId() === member.user_id) memberTipId.set(null);
                            }}
                            onLongPress={() => memberTipId.set(member.user_id)}
                            onFocusIn={() => memberTipId.set(member.user_id)}
                            onFocusOut={() => {
                              if (memberTipId() === member.user_id) memberTipId.set(null);
                            }}
                            class={
                              member.role === "host"
                                ? "rounded-full border-2 border-(--amber-line) bg-card p-[3px] active:opacity-80"
                                : "rounded-full border-2 border-border bg-card p-[3px] active:opacity-80"
                            }
                          >
                            <UserAvatar
                              userId={member.user_id}
                              avatarUrl={member.avatar_url}
                              name={name}
                              initial={name.slice(0, 1)}
                              sizeClass="h-9 w-9"
                              textClass="text-sm font-semibold text-foreground"
                            />
                          </View>
                        </View>
                      );
                    }}
                  </Each>
                </View>
                <If when={hasRemovableMembers}>
                  <Text class="text-xs text-muted-foreground">
                    悬停或按住头像看名字 · 点按成员头像可移除
                  </Text>
                </If>
              </If>
            </View>
          </If>

          <If when={notice() !== null}>
            <View class="rounded-(--radius-field) border border-(--amber-border) bg-(--amber-soft) px-3 py-2">
              <Text testID="notice" class="text-sm font-medium text-(--amber-ink)">
                {notice() ?? ""}
              </Text>
            </View>
          </If>
          <If when={actionError() !== null}>
            <View class="rounded-(--radius-field) border border-(--pink) bg-(--pink) px-3 py-2">
              <Text testID="action-error" class="text-sm font-medium text-(--pink-ink)">
                {actionError() ?? ""}
              </Text>
            </View>
          </If>

          <If when={viewer === null}>
            <View class="gap-2">
              <If when={publicCanJoin}>
                <Text class="text-sm text-muted-foreground">{ACTION_COPY.anonymousHint}</Text>
                <View
                  testID="login-to-join"
                  role="button"
                  onPress={() => {
                    const id = current?.id;
                    if (id) {
                      navigate({
                        name: "login",
                        next: `/activities/${encodeURIComponent(id)}`,
                        oauthQuery: null,
                        mode: "sign-in",
                      });
                    }
                  }}
                  class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) bg-primary px-5 py-3 shadow-amber active:bg-(--amber-deep)"
                >
                  <Text class="text-base font-bold text-primary-foreground">加入活动</Text>
                </View>
              </If>
              <If when={!publicCanJoin}>
                <Text testID="activity-state" class="text-base text-muted-foreground">
                  {stateCopy ?? "当前无法加入"}
                </Text>
                <View
                  testID="see-other-activities"
                  role="button"
                  onPress={() =>
                    navigate({
                      name: "discover",
                      cityId: currentCityId(),
                      type: null,
                      tagIds: [],
                    })
                  }
                  class="min-h-11 self-start items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-4 py-2 active:bg-(--amber-soft)"
                >
                  <Text class="text-sm font-semibold text-(--ink-2)">看看其他活动</Text>
                </View>
              </If>
            </View>
          </If>

          <If when={viewer !== null && viewer.joined !== true}>
            <View class="gap-2">
              <If when={viewer?.can_join === true}>
                <Text class="text-sm text-muted-foreground">
                  {actionCopy(ACTION_COPY.signInReturnHint, {
                    spots: current?.spots_left ?? 0,
                  })}
                </Text>
                <View
                  testID="join"
                  role="button"
                  accessibilityState={{ disabled: busy() }}
                  onPress={() => {
                    if (!busy()) void join();
                  }}
                  class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) bg-primary px-5 py-3 shadow-amber active:bg-(--amber-deep)"
                >
                  <Text class="text-base font-bold text-primary-foreground">
                    {busy() && pendingKind() === "join" ? "加入中…" : "加入活动"}
                  </Text>
                </View>
                <Text class="text-xs text-muted-foreground">{ACTION_COPY.joinNote}</Text>
              </If>
              <If when={viewer?.can_join !== true}>
                <Text testID="cannot-join" class="text-base text-muted-foreground">
                  {current
                    ? cannotJoinReason({
                        spots_left: current.spots_left,
                        recruitment_open: current.recruitment_open,
                        lifecycle: current.lifecycle,
                        viewer: current.viewer,
                      })
                    : ""}
                </Text>
                <If when={stateCopy !== null && lifecycle !== "pending_confirmation"}>
                  <Text testID="activity-state" class="text-sm text-muted-foreground">
                    {stateCopy ?? ""}
                  </Text>
                </If>
                <If
                  when={
                    lifecycle === "pending_confirmation" ||
                    lifecycle === "confirmed" ||
                    lifecycle === "cancelled" ||
                    lifecycle === "ended" ||
                    lifecycle === "unformed" ||
                    lifecycle === "in_progress"
                  }
                >
                  <View
                    testID="see-other-activities"
                    role="button"
                    onPress={() =>
                      navigate({
                        name: "discover",
                        cityId: currentCityId(),
                        type: null,
                        tagIds: [],
                      })
                    }
                    class="min-h-11 self-start items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-4 py-2 active:bg-(--amber-soft)"
                  >
                    <Text class="text-sm font-semibold text-(--ink-2)">看看其他活动</Text>
                  </View>
                </If>
              </If>
            </View>
          </If>

          <If when={viewer?.can_ask_host === true && viewer?.joined !== true}>
            <View
              testID="ask-host"
              role="button"
              onPress={() => {
                const id = current?.id;
                if (id) navigate({ name: "ask_host", activityId: id });
              }}
              class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
            >
              <Text class="text-base font-semibold text-(--ink-2)">问发起人</Text>
            </View>
          </If>

          <If
            when={
              viewer !== null &&
              viewer.joined === true &&
              viewer.role !== "host" &&
              current !== null
            }
          >
            <View class="gap-3 rounded-(--radius-card) border border-border bg-card p-4 shadow-card">
              <View class="gap-1">
                <Text testID="joined-status" class="text-base font-bold text-foreground">
                  {current ? joinedStatusText(current) : ""}
                </Text>
                <Text class="text-sm text-muted-foreground">
                  {lifecycle === "pending_confirmation"
                    ? ACTION_COPY.memberNote
                    : lifecycleDescription(lifecycle)}
                </Text>
              </View>
              <If when={viewer?.can_read_group === true && viewer?.conversation_id !== null}>
                <View
                  testID="enter-group"
                  role="button"
                  onPress={() => {
                    const conversationId = viewer?.conversation_id;
                    if (conversationId) {
                      navigate({ name: "conversation", id: conversationId });
                    }
                  }}
                  class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) bg-primary px-5 py-3 shadow-amber active:bg-(--amber-deep)"
                >
                  <Text class="text-base font-bold text-primary-foreground">
                    {ACTION_COPY.enterGroup}
                  </Text>
                </View>
              </If>
              <If when={viewer?.can_leave === true}>
                <View
                  testID="leave"
                  role="button"
                  accessibilityState={{ disabled: busy() }}
                  onPress={() => openConfirm({ kind: "leave" })}
                  class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-destructive bg-card px-5 py-3 active:bg-(--pink)"
                >
                  <Text class="text-base font-semibold text-destructive">{ACTION_COPY.leave}</Text>
                </View>
              </If>
            </View>
          </If>

          <If when={viewer?.role === "host"}>
            <View class="gap-3 rounded-(--radius-card) border border-border bg-card p-4 shadow-card">
              <View class="gap-1">
                <View class="flex-row items-center justify-between gap-2">
                  <Text class="text-base font-bold text-foreground">
                    {ACTION_COPY.hostManageTitle}
                  </Text>
                  <Text
                    testID="joined-status"
                    class="rounded-(--radius-chip) bg-(--amber-soft) px-2.5 py-1 text-xs font-semibold text-(--amber-ink)"
                  >
                    {current ? joinedStatusText(current) : ""}
                  </Text>
                </View>
                <Text class="text-xs text-muted-foreground">
                  {`${current?.going_count ?? 0} / ${current?.capacity ?? 0} 人 · 仅发起人可管理`}
                </Text>
              </View>
              <If when={viewer?.can_confirm === true}>
                <View
                  testID="confirm"
                  role="button"
                  accessibilityState={{ disabled: busy() }}
                  onPress={() => openConfirm({ kind: "confirm" })}
                  class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) bg-primary px-5 py-3 shadow-amber active:bg-(--amber-deep)"
                >
                  <Text class="text-base font-bold text-primary-foreground">
                    {busy() && pendingKind() === "confirm" ? "处理中…" : ACTION_COPY.confirm}
                  </Text>
                </View>
              </If>
              <If when={lifecycle === "pending_confirmation" && viewer?.can_confirm === true}>
                <Text class="text-xs text-muted-foreground">
                  确认成行后立即停止招募，不再接受加入。
                </Text>
              </If>
              <If when={stateCopy !== null && viewer?.can_confirm !== true}>
                <Text testID="activity-state" class="text-sm text-muted-foreground">
                  {stateCopy ?? ""}
                </Text>
              </If>
              <View class="flex-row gap-2">
                <If when={viewer?.can_edit === true}>
                  <View
                    testID="edit-activity"
                    role="button"
                    onPress={() => {
                      const id = current?.id;
                      if (id) navigate({ name: "activity_edit", id });
                    }}
                    class="min-h-11 flex-1 items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-4 py-3 active:bg-(--amber-soft)"
                  >
                    <Text class="text-base font-semibold text-(--ink-2)">
                      {ACTION_COPY.editActivity}
                    </Text>
                  </View>
                </If>
                <If when={viewer?.can_cancel === true}>
                  <View
                    testID="cancel-activity"
                    role="button"
                    accessibilityState={{ disabled: busy() }}
                    onPress={() => openConfirm({ kind: "cancel" })}
                    class="min-h-11 flex-1 items-center justify-center rounded-(--radius-chip) border-[1.5px] border-destructive bg-card px-4 py-3 active:bg-(--pink)"
                  >
                    <Text class="text-base font-semibold text-destructive">
                      {busy() && pendingKind() === "cancel"
                        ? "处理中…"
                        : ACTION_COPY.cancelActivity}
                    </Text>
                  </View>
                </If>
              </View>
            </View>
          </If>
        </If>
      </View>
    );
  }

  function loginGate(title: string, prompt: string, nextPath: string) {
    return (
      <View class="gap-3 rounded-(--radius-card) border border-border bg-card p-5 shadow-card">
        <Text
          role="header"
          accessibilityLevel={1}
          class="text-2xl font-extrabold tracking-tight text-foreground"
        >
          {title}
        </Text>
        <Text class="text-base text-muted-foreground">{prompt}</Text>
        <View
          testID="require-login"
          role="button"
          onPress={() =>
            navigate({ name: "login", next: nextPath, oauthQuery: null, mode: "sign-in" })
          }
          class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) bg-primary px-5 py-3 shadow-amber active:bg-(--amber-deep)"
        >
          <Text class="text-base font-bold text-primary-foreground">登录</Text>
        </View>
      </View>
    );
  }

  function draftScheduleText(): string {
    return `${draftStartDate()} ${draftStartTime()} — ${draftEndDate()} ${draftEndTime()}`;
  }

  function draftTagNames(ids: string[]): string {
    const names = tags()
      .filter((tag) => ids.includes(tag.id))
      .map((tag) => tag.name);
    return names.length > 0 ? names.join("、") : "未选标签";
  }

  function draftFields(prefix: "publish" | "edit", keyLocked: boolean) {
    return (
      <View class="gap-4">
        <View class="gap-1">
          <Text class="text-sm font-semibold text-(--ink-2)">{PUBLISH_COPY.titleLabel}</Text>
          <Input
            testID={`${prefix}-title`}
            value={draftTitle()}
            onChange={(e) => draftTitle.set(e.value)}
            placeholder={PUBLISH_COPY.titlePlaceholder}
            class="h-11 w-full rounded-(--radius-field) border border-(--input) bg-card px-3 text-base text-foreground placeholder:text-muted-foreground focus:border-(--ring) focus:ring-2 focus:ring-(--ring)"
          />
        </View>

        <View class="gap-1">
          <Text class="text-sm font-semibold text-(--ink-2)">
            {keyLocked ? EDIT_COPY.lockedLocationLabel : PUBLISH_COPY.locationLabel}
          </Text>
          <If when={keyLocked}>
            <View class="min-h-11 justify-center rounded-(--radius-field) border border-border bg-muted px-3 py-2">
              <Text testID={`${prefix}-location`} class="text-base text-foreground">
                {draftLocationLabel()}
              </Text>
            </View>
          </If>
          <If when={!keyLocked}>
            <View
              testID={`${prefix}-location`}
              role="button"
              onPress={openLocationPicker}
              class="min-h-11 flex-row items-center justify-between rounded-(--radius-field) border border-(--input) bg-card px-3 py-2"
            >
              <Text class="text-base text-foreground">{draftLocationLabel()}</Text>
              <Text class="text-sm text-muted-foreground">选择 ⌄</Text>
            </View>
          </If>
          <If when={publishLocationsError() !== null}>
            <Text testID={`${prefix}-locations-error`} class="text-xs text-destructive">
              {publishLocationsError() ?? ""}
            </Text>
          </If>
        </View>

        <View class="gap-1">
          <Text class="text-sm font-semibold text-(--ink-2)">
            {keyLocked ? EDIT_COPY.lockedScheduleLabel : PUBLISH_COPY.scheduleLabel}
          </Text>
          <If when={keyLocked}>
            <View class="min-h-11 justify-center rounded-(--radius-field) border border-border bg-muted px-3 py-2">
              <Text testID={`${prefix}-schedule`} class="text-base text-foreground">
                {draftScheduleText()}
              </Text>
            </View>
          </If>
          <If when={!keyLocked}>
            <View class="flex-row gap-2">
              <Input
                testID={`${prefix}-start-date`}
                value={draftStartDate()}
                onChange={(e) => draftStartDate.set(e.value)}
                placeholder={PUBLISH_COPY.startDatePlaceholder}
                class="h-11 flex-1 rounded-(--radius-field) border border-(--input) bg-card px-3 text-base text-foreground placeholder:text-muted-foreground focus:border-(--ring) focus:ring-2 focus:ring-(--ring)"
              />
              <Input
                testID={`${prefix}-start-time`}
                value={draftStartTime()}
                onChange={(e) => draftStartTime.set(e.value)}
                placeholder={PUBLISH_COPY.startTimePlaceholder}
                class="h-11 w-[130px] rounded-(--radius-field) border border-(--input) bg-card px-3 text-base text-foreground placeholder:text-muted-foreground focus:border-(--ring) focus:ring-2 focus:ring-(--ring)"
              />
            </View>
            <View class="flex-row gap-2">
              <Input
                testID={`${prefix}-end-date`}
                value={draftEndDate()}
                onChange={(e) => draftEndDate.set(e.value)}
                placeholder={PUBLISH_COPY.endDatePlaceholder}
                class="h-11 flex-1 rounded-(--radius-field) border border-(--input) bg-card px-3 text-base text-foreground placeholder:text-muted-foreground focus:border-(--ring) focus:ring-2 focus:ring-(--ring)"
              />
              <Input
                testID={`${prefix}-end-time`}
                value={draftEndTime()}
                onChange={(e) => draftEndTime.set(e.value)}
                placeholder={PUBLISH_COPY.endTimePlaceholder}
                class="h-11 w-[130px] rounded-(--radius-field) border border-(--input) bg-card px-3 text-base text-foreground placeholder:text-muted-foreground focus:border-(--ring) focus:ring-2 focus:ring-(--ring)"
              />
            </View>
          </If>
        </View>

        <View class="gap-1">
          <Text class="text-sm font-semibold text-(--ink-2)">{PUBLISH_COPY.capacityLabel}</Text>
          <Input
            testID={`${prefix}-capacity`}
            value={draftCapacity()}
            onChange={(e) => draftCapacity.set(e.value)}
            placeholder={PUBLISH_COPY.capacityPlaceholder}
            keyboardType="number-pad"
            class="h-11 w-full rounded-(--radius-field) border border-(--input) bg-card px-3 text-base text-foreground placeholder:text-muted-foreground focus:border-(--ring) focus:ring-2 focus:ring-(--ring)"
          />
        </View>

        <View class="gap-2">
          <Text class="text-sm font-semibold text-(--ink-2)">{PUBLISH_COPY.typeLabel}</Text>
          <Text class="text-xs text-muted-foreground">{PUBLISH_COPY.typeSingle}</Text>
          <View class="flex-row flex-wrap gap-2">
            <Each of={ACTIVITY_TYPES} key={(entry) => entry.value}>
              {(entry) => (
                <View
                  testID={`${prefix}-type-${entry().value}`}
                  role="button"
                  accessibilityState={{ selected: draftType() === entry().value }}
                  onPress={() => draftType.set(entry().value)}
                  class={
                    draftType() === entry().value
                      ? "min-h-11 items-center justify-center rounded-(--radius-chip) bg-primary px-4 py-2"
                      : "min-h-11 items-center justify-center rounded-(--radius-chip) border border-border bg-card px-4 py-2"
                  }
                >
                  <Text
                    class={
                      draftType() === entry().value
                        ? "text-sm font-semibold text-primary-foreground"
                        : "text-sm text-(--ink-2)"
                    }
                  >
                    {entry().label}
                  </Text>
                </View>
              )}
            </Each>
          </View>
          <Text class="text-xs text-muted-foreground">{PUBLISH_COPY.tagsMulti}</Text>
          <If when={tags().length === 0}>
            <Text testID={`${prefix}-tags-empty`} class="text-xs text-muted-foreground">
              {PUBLISH_COPY.tagsEmpty}
            </Text>
          </If>
          <View class="flex-row flex-wrap gap-2">
            <Each of={tags()} key={(entry) => entry.id}>
              {(entry) => (
                <View
                  testID={`${prefix}-tag-${entry().id}`}
                  role="button"
                  accessibilityState={{ selected: draftTagIds().includes(entry().id) }}
                  onPress={() => toggleDraftTag(entry().id)}
                  class={
                    draftTagIds().includes(entry().id)
                      ? "min-h-11 items-center justify-center rounded-(--radius-chip) bg-primary px-4 py-2"
                      : "min-h-11 items-center justify-center rounded-(--radius-chip) border border-border bg-card px-4 py-2"
                  }
                >
                  <Text
                    class={
                      draftTagIds().includes(entry().id)
                        ? "text-sm font-semibold text-primary-foreground"
                        : "text-sm text-(--ink-2)"
                    }
                  >
                    {entry().name}
                  </Text>
                </View>
              )}
            </Each>
          </View>
        </View>

        <View class="gap-1">
          <View
            testID={`${prefix}-multi-stop`}
            role="button"
            accessibilityState={{ selected: draftMultiStop() }}
            onPress={() => draftMultiStop.set(!draftMultiStop())}
            class="min-h-11 flex-row items-center gap-2 self-start rounded-(--radius-chip) border border-border bg-card px-3 py-2"
          >
            <Text class="text-base text-foreground">{draftMultiStop() ? "☑" : "☐"}</Text>
            <Text class="text-base text-foreground">{PUBLISH_COPY.multiStopLabel}</Text>
          </View>
          <Text class="text-xs text-muted-foreground">{PUBLISH_COPY.multiStopHint}</Text>
        </View>

        <View class="gap-1">
          <Text class="text-sm font-semibold text-(--ink-2)">{PUBLISH_COPY.descriptionLabel}</Text>
          <Input
            testID={`${prefix}-description`}
            value={draftDescription()}
            onChange={(e) => draftDescription.set(e.value)}
            placeholder={PUBLISH_COPY.descriptionPlaceholder}
            multiline={true}
            class="min-h-24 w-full rounded-(--radius-field) border border-(--input) bg-card px-3 py-2 text-base text-foreground placeholder:text-muted-foreground focus:border-(--ring) focus:ring-2 focus:ring-(--ring)"
          />
        </View>
      </View>
    );
  }

  function draftSummaryCard(prefix: string, value: ValidDraft, timezone: string) {
    return (
      <View
        testID={`${prefix}-summary`}
        class="gap-2 rounded-(--radius-card) border border-border bg-card p-4 shadow-card"
      >
        <Text testID={`${prefix}-summary-title`} class="text-lg font-bold text-foreground">
          {value.title}
        </Text>
        <Text testID={`${prefix}-summary-description`} class="text-base text-foreground">
          {value.description.length > 0 ? value.description : PUBLISH_COPY.noDescription}
        </Text>
        <Text testID={`${prefix}-summary-date`} class="text-sm text-muted-foreground">
          {activityDateLine(value.starts_at, timezone)}
        </Text>
        <Text testID={`${prefix}-summary-time`} class="text-base font-bold text-foreground">
          {activityTimeRange(value.starts_at, value.ends_at, timezone)}
        </Text>
        <Text testID={`${prefix}-summary-location`} class="text-sm text-foreground">
          {`主地点　${draftLocationLabel()}`}
        </Text>
        <Text testID={`${prefix}-summary-type`} class="text-sm text-foreground">
          {`主要玩法　${activityTypeLabel(value.type)}`}
        </Text>
        <Text testID={`${prefix}-summary-tags`} class="text-sm text-muted-foreground">
          {`标签　${draftTagNames(value.tag_ids)}`}
        </Text>
        <Text testID={`${prefix}-summary-capacity`} class="text-sm text-foreground">
          {`总容量 ${value.capacity} 人`}
        </Text>
        <If when={value.is_multi_stop}>
          <Text testID={`${prefix}-summary-multi-stop`} class="text-sm text-muted-foreground">
            {PUBLISH_COPY.multiStopLabel}
          </Text>
        </If>
      </View>
    );
  }

  function draftErrorBlock(prefix: string, error: DraftError | null, withReload: boolean) {
    return (
      <If when={error !== null}>
        <View
          testID={`${prefix}-error`}
          class="gap-1 rounded-(--radius-field) border border-destructive bg-card p-3"
        >
          <Text class="text-base font-semibold text-destructive">{error?.title ?? ""}</Text>
          <If when={(error?.hint ?? "").length > 0}>
            <Text class="text-sm text-muted-foreground">{error?.hint ?? ""}</Text>
          </If>
          <If when={withReload && editErrorReload()}>
            <View
              testID={`${prefix}-reload`}
              role="button"
              onPress={() => {
                void reloadEdit();
              }}
              class="min-h-11 self-start items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-4 py-2 active:bg-(--amber-soft)"
            >
              <Text class="text-sm font-semibold text-(--ink-2)">{EDIT_COPY.reload}</Text>
            </View>
          </If>
        </View>
      </If>
    );
  }

  function publishContent() {
    if (session() === null) {
      return loginGate(PUBLISH_COPY.loginTitle, PUBLISH_COPY.loginPrompt, "/activities/new");
    }
    if (publishStep() === "done") return publishSuccessContent();
    if (publishStep() === "review") return publishReviewContent();
    return publishFormContent();
  }

  function publishFormContent() {
    return (
      <View class="gap-4">
        <Text class="text-xs font-semibold tracking-wide text-(--amber-ink)">
          {PUBLISH_COPY.formEyebrow}
        </Text>
        <Text
          role="header"
          accessibilityLevel={1}
          class="text-2xl font-extrabold tracking-tight text-foreground"
        >
          {PUBLISH_COPY.formTitle}
        </Text>
        {draftFields("publish", false)}
        {draftErrorBlock("publish", publishError(), false)}
        <View class="gap-2">
          <View
            testID="publish-next"
            role="button"
            accessibilityState={{ disabled: publishBusy() }}
            onPress={nextPublishStep}
            class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) bg-primary px-5 py-3 shadow-amber active:bg-(--amber-deep)"
          >
            <Text class="text-base font-bold text-primary-foreground">{PUBLISH_COPY.next}</Text>
          </View>
          <View
            testID="publish-cancel"
            role="button"
            onPress={() => navigate({ name: "trips" })}
            class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
          >
            <Text class="text-base font-semibold text-(--ink-2)">{PUBLISH_COPY.cancel}</Text>
          </View>
        </View>
      </View>
    );
  }

  function publishReviewContent() {
    const checked = validateActivityDraft(currentDraft(), "Asia/Shanghai");
    if (!checked.ok) return publishFormContent();
    return (
      <View class="gap-4">
        <Text class="text-xs font-semibold tracking-wide text-(--amber-ink)">
          {PUBLISH_COPY.reviewEyebrow}
        </Text>
        <Text
          role="header"
          accessibilityLevel={1}
          class="text-2xl font-extrabold tracking-tight text-foreground"
        >
          {PUBLISH_COPY.reviewTitle}
        </Text>
        {draftSummaryCard("publish", checked.value, "Asia/Shanghai")}
        <Text testID="publish-review-note" class="text-sm text-muted-foreground">
          {PUBLISH_COPY.reviewNote}
        </Text>
        <Text class="text-sm text-muted-foreground">{PUBLISH_COPY.reviewPublishNote}</Text>
        <Text testID="publish-unpublished" class="text-sm text-muted-foreground">
          {PUBLISH_COPY.unpublished}
        </Text>
        {draftErrorBlock("publish", publishError(), false)}
        <View class="gap-2">
          <View
            testID="publish-submit"
            role="button"
            accessibilityState={{ disabled: publishBusy() }}
            onPress={() => {
              void submitPublish();
            }}
            class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) bg-primary px-5 py-3 shadow-amber active:bg-(--amber-deep)"
          >
            <Text class="text-base font-bold text-primary-foreground">
              {publishBusy() ? PUBLISH_COPY.submitting : PUBLISH_COPY.submit}
            </Text>
          </View>
          <View
            testID="publish-back"
            role="button"
            onPress={() => {
              publishError.set(null);
              publishStep.set("form");
            }}
            class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
          >
            <Text class="text-base font-semibold text-(--ink-2)">{PUBLISH_COPY.back}</Text>
          </View>
        </View>
      </View>
    );
  }

  function publishSuccessContent() {
    const created = publishResult();
    const timezone = created?.timezone || "Asia/Shanghai";
    return (
      <View class="gap-4">
        <Text class="text-xs font-semibold tracking-wide text-(--amber-ink)">
          {PUBLISH_COPY.successEyebrow}
        </Text>
        <Text
          testID="publish-success-title"
          role="header"
          accessibilityLevel={1}
          class="text-2xl font-extrabold tracking-tight text-foreground"
        >
          {PUBLISH_COPY.successTitle}
        </Text>
        <Text testID="publish-success-body" class="text-base text-muted-foreground">
          {PUBLISH_COPY.successBody}
        </Text>
        <View
          testID="publish-success-summary"
          class="gap-2 rounded-(--radius-card) border border-border bg-card p-4 shadow-card"
        >
          <Text class="text-lg font-bold text-foreground">{created?.title ?? ""}</Text>
          <Text class="text-sm text-muted-foreground">
            {activityDateLine(created?.starts_at ?? "", timezone)}
          </Text>
          <Text class="text-base font-bold text-foreground">
            {activityTimeRange(created?.starts_at ?? "", created?.ends_at ?? "", timezone)}
          </Text>
          <Text class="text-sm text-foreground">
            {`主地点　${created?.primary_location.name ?? ""}`}
          </Text>
        </View>
        <View class="gap-2">
          <View
            testID="publish-manage"
            role="button"
            onPress={() => {
              const id = publishResult()?.id;
              if (id) navigate({ name: "activity", id });
            }}
            class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) bg-primary px-5 py-3 shadow-amber active:bg-(--amber-deep)"
          >
            <Text class="text-base font-bold text-primary-foreground">{PUBLISH_COPY.manage}</Text>
          </View>
          <View
            testID="publish-view"
            role="button"
            onPress={() => {
              const id = publishResult()?.id;
              if (id) navigate({ name: "activity", id });
            }}
            class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
          >
            <Text class="text-base font-semibold text-(--ink-2)">{PUBLISH_COPY.viewPublic}</Text>
          </View>
        </View>
      </View>
    );
  }

  function editContent() {
    const cur = route();
    const id = editId() ?? (cur.name === "activity_edit" ? cur.id : null);
    if (session() === null) {
      return loginGate(
        EDIT_COPY.loginTitle,
        EDIT_COPY.loginPrompt,
        id !== null ? `/activities/${encodeURIComponent(id)}/edit` : "/trips",
      );
    }
    if (editLoading()) {
      return (
        <Text testID="edit-loading" class="text-base text-muted-foreground">
          {EDIT_COPY.loading}
        </Text>
      );
    }
    if (editLoadError() !== null) {
      return (
        <View class="gap-3">
          <Text class="text-xs font-semibold tracking-wide text-(--amber-ink)">
            {EDIT_COPY.eyebrow}
          </Text>
          <Text
            role="header"
            accessibilityLevel={1}
            class="text-2xl font-extrabold tracking-tight text-foreground"
          >
            {EDIT_COPY.title}
          </Text>
          <Text testID="edit-load-error" class="text-base text-destructive">
            {editLoadError() ?? ""}
          </Text>
          <View
            testID="edit-back-activity"
            role="button"
            onPress={() => {
              if (id !== null) navigate({ name: "activity", id });
              else navigate({ name: "trips" });
            }}
            class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
          >
            <Text class="text-base font-semibold text-(--ink-2)">{EDIT_COPY.backToActivity}</Text>
          </View>
        </View>
      );
    }
    if (editStep() === "review") return editReviewContent();
    const original = editOriginal();
    return (
      <View class="gap-4">
        <Text class="text-xs font-semibold tracking-wide text-(--amber-ink)">
          {EDIT_COPY.eyebrow}
        </Text>
        <Text
          role="header"
          accessibilityLevel={1}
          class="text-2xl font-extrabold tracking-tight text-foreground"
        >
          {EDIT_COPY.title}
        </Text>
        <If when={editKeyLocked()}>
          <Text testID="edit-locked-note" class="text-sm text-muted-foreground">
            {EDIT_COPY.lockedHint}
          </Text>
        </If>
        {draftFields("edit", editKeyLocked())}
        {draftErrorBlock("edit", editError(), true)}
        <View class="gap-2">
          <View
            testID="edit-next"
            role="button"
            accessibilityState={{ disabled: editBusy() }}
            onPress={nextEditStep}
            class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) bg-primary px-5 py-3 shadow-amber active:bg-(--amber-deep)"
          >
            <Text class="text-base font-bold text-primary-foreground">{EDIT_COPY.next}</Text>
          </View>
          <View
            testID="edit-cancel"
            role="button"
            onPress={() => {
              if (original !== null) navigate({ name: "activity", id: original.id });
              else navigate({ name: "trips" });
            }}
            class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
          >
            <Text class="text-base font-semibold text-(--ink-2)">{EDIT_COPY.cancel}</Text>
          </View>
        </View>
      </View>
    );
  }

  function editReviewContent() {
    const original = editOriginal();
    if (original === null) {
      return (
        <Text testID="edit-loading" class="text-base text-muted-foreground">
          {EDIT_COPY.loading}
        </Text>
      );
    }
    const timezone = original.timezone || "Asia/Shanghai";
    const checked = validateActivityDraft(currentDraft(), timezone);
    if (!checked.ok) {
      return (
        <View class="gap-4">
          {draftErrorBlock("edit", checked.error, false)}
          <View
            testID="edit-back"
            role="button"
            onPress={() => editStep.set("form")}
            class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
          >
            <Text class="text-base font-semibold text-(--ink-2)">{EDIT_COPY.back}</Text>
          </View>
        </View>
      );
    }
    const value = checked.value;
    const labels = changedFieldLabels(original, value);
    const descriptionChanged = value.description !== original.description;
    return (
      <View class="gap-4">
        <Text class="text-xs font-semibold tracking-wide text-(--amber-ink)">
          {EDIT_COPY.reviewEyebrow}
        </Text>
        <Text
          role="header"
          accessibilityLevel={1}
          class="text-2xl font-extrabold tracking-tight text-foreground"
        >
          {EDIT_COPY.reviewTitle}
        </Text>
        <View
          testID="edit-diff"
          class="gap-2 rounded-(--radius-card) border border-border bg-card p-4 shadow-card"
        >
          <Text class="text-base font-bold text-foreground">
            {`${EDIT_COPY.changedPrefix}${labels.join("、")}`}
          </Text>
          <Text class="text-xs text-muted-foreground">{EDIT_COPY.unchangedNote}</Text>
        </View>
        <If when={descriptionChanged}>
          <View class="gap-1 rounded-(--radius-field) bg-muted p-4">
            <Text class="text-xs text-muted-foreground">{EDIT_COPY.originalDescription}</Text>
            <Text testID="edit-old-description" class="text-base text-foreground">
              {original.description.length > 0 ? original.description : PUBLISH_COPY.noDescription}
            </Text>
          </View>
          <View class="gap-1 rounded-(--radius-field) bg-muted p-4">
            <Text class="text-xs text-muted-foreground">{EDIT_COPY.newDescription}</Text>
            <Text testID="edit-new-description" class="text-base text-foreground">
              {value.description.length > 0 ? value.description : PUBLISH_COPY.noDescription}
            </Text>
          </View>
        </If>
        <Text testID="edit-review-title" class="text-sm text-muted-foreground">
          {`活动标题　${value.title}`}
        </Text>
        <Text class="text-sm text-muted-foreground">
          {`${activityDateLine(value.starts_at, timezone)}　${activityTimeRange(value.starts_at, value.ends_at, timezone)}`}
        </Text>
        <Text class="text-sm text-muted-foreground">
          {`总容量 ${value.capacity} 人　·　${draftLocationLabel()}`}
        </Text>
        {draftErrorBlock("edit", editError(), true)}
        <View class="gap-2">
          <View
            testID="edit-save"
            role="button"
            accessibilityState={{ disabled: editBusy() }}
            onPress={() => {
              void submitEdit();
            }}
            class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) bg-primary px-5 py-3 shadow-amber active:bg-(--amber-deep)"
          >
            <Text class="text-base font-bold text-primary-foreground">
              {editBusy() ? EDIT_COPY.saving : EDIT_COPY.save}
            </Text>
          </View>
          <View
            testID="edit-back"
            role="button"
            onPress={() => {
              editError.set(null);
              editErrorReload.set(false);
              editStep.set("form");
            }}
            class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
          >
            <Text class="text-base font-semibold text-(--ink-2)">{EDIT_COPY.back}</Text>
          </View>
          <View
            testID="edit-discard"
            role="button"
            onPress={() => navigate({ name: "activity", id: original.id })}
            class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
          >
            <Text class="text-base font-semibold text-(--ink-2)">{EDIT_COPY.discard}</Text>
          </View>
        </View>
      </View>
    );
  }

  function tripCard(item: ActivityDetail) {
    const timezone = item.timezone || "Asia/Shanghai";
    return (
      <View
        testID={`trip-item-${item.id}`}
        role="button"
        onPress={() => navigate({ name: "activity", id: item.id })}
        class="gap-1 rounded-(--radius-card) border border-border bg-card p-4 shadow-card"
      >
        <Text testID={`trip-date-${item.id}`} class="text-xs text-muted-foreground">
          {tripDateLabel(item.starts_at, timezone)}
        </Text>
        <Text testID={`trip-title-${item.id}`} class="text-base font-bold text-foreground">
          {item.title}
        </Text>
        <Text class="text-sm text-muted-foreground">
          {`${activityTimeRange(item.starts_at, item.ends_at, timezone)} · ${item.primary_location.name}`}
        </Text>
        <View
          class={
            item.lifecycle === "confirmed" || item.lifecycle === "in_progress"
              ? "self-start rounded-(--radius-chip) bg-(--green-soft) px-3 py-1"
              : item.lifecycle === "pending_confirmation"
                ? "self-start rounded-(--radius-chip) bg-(--pink) px-3 py-1"
                : "self-start rounded-(--radius-chip) bg-muted px-3 py-1"
          }
        >
          <Text
            testID={`trip-status-${item.id}`}
            class={
              item.lifecycle === "confirmed" || item.lifecycle === "in_progress"
                ? "text-xs font-semibold text-(--green)"
                : item.lifecycle === "pending_confirmation"
                  ? "text-xs font-semibold text-(--pink-ink)"
                  : "text-xs font-semibold text-muted-foreground"
            }
          >
            {tripStatusText(item)}
          </Text>
        </View>
        <Text class="text-sm text-muted-foreground">{TRIPS_COPY.viewDetail}</Text>
      </View>
    );
  }

  // ---- Phase 2 views ----------------------------------------------------

  function conversationTitle(conv: Conversation): string {
    if (conv.kind === "activity_group") {
      const title = conv.activity?.title ?? "活动群";
      return `${title} · 活动群`;
    }
    return directChatTitle(displayNickname(conv.peer?.nickname, "对方"));
  }

  function conversationPreview(conv: Conversation): string {
    const last = conv.last_message;
    if (!last) return "还没有消息";
    const preview = last.preview.trim();
    if (preview.length === 0) {
      if (last.kind === "activity_confirmed") return "系统 · 活动已确认成行";
      if (last.kind === "announcement_changed") return "系统 · 群公告已更新";
      if (last.kind === "announcement_withdrawn") return "系统 · 群公告已撤下";
      return "消息不可见";
    }
    return last.sender_nickname ? `${last.sender_nickname}：${preview}` : preview;
  }

  function messageSystemLabel(kind: string): string {
    if (kind === "activity_confirmed") return "系统　·　活动已确认成行";
    if (kind === "announcement_changed") return "系统　·　群公告已更新";
    if (kind === "announcement_withdrawn") return "系统　·　群公告已撤下";
    return "系统";
  }

  function formatNoticeWhen(iso: string, timezone: string): string {
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return "";
    try {
      const formatter = new Intl.DateTimeFormat("en-CA", {
        timeZone: timezone || "Asia/Shanghai",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      });
      const collect = (date: Date): Record<string, string> => {
        const found: Record<string, string> = {};
        for (const part of formatter.formatToParts(date)) {
          if (part.type !== "literal") found[part.type] = part.value;
        }
        return found;
      };
      const parts = collect(new Date(ms));
      const now = collect(new Date());
      const time = `${parts["hour"] ?? "00"}:${parts["minute"] ?? "00"}`;
      if (
        parts["year"] === now["year"] &&
        parts["month"] === now["month"] &&
        parts["day"] === now["day"]
      ) {
        return `今天 ${time}`;
      }
      return `${Number(parts["month"] ?? "1")} 月 ${Number(parts["day"] ?? "1")} 日 ${time}`;
    } catch {
      return "";
    }
  }

  function messagesListContent() {
    const items = conversations();
    const noticeCount = unread().notices;
    const cur = route();
    return (
      <View testID="messages-page" class="gap-4">
        <Text class="text-xs font-semibold tracking-wide text-(--amber-ink)">
          {PHASE2_COPY.messagesEyebrow}
        </Text>
        <View class="flex-row items-center justify-between gap-2">
          <Text
            testID="messages-title"
            role="header"
            accessibilityLevel={1}
            class="text-2xl font-extrabold tracking-tight text-foreground"
          >
            {PHASE2_COPY.messagesTitle}
          </Text>
        </View>

        <View
          testID="messages-notices-entry"
          role="button"
          onPress={() => navigate({ name: "notices" })}
          class="flex-row items-center gap-3 rounded-(--radius-card) border border-border bg-card p-4 shadow-card"
        >
          <View class="h-9 w-9 items-center justify-center rounded-full bg-muted">
            <Text class="text-base font-bold text-foreground">通</Text>
          </View>
          <View class="flex-1 gap-0">
            <Text class="text-base font-bold text-foreground">正式通知</Text>
            <Text class="text-sm text-muted-foreground">{PHASE2_COPY.noticesRowSubtitle}</Text>
          </View>
          <If when={noticeCount > 0}>
            <View
              testID="messages-notices-badge"
              class="min-w-5 items-center justify-center rounded-full bg-destructive px-1.5 py-0.5"
            >
              <Text class="text-xs font-semibold text-destructive-foreground">
                {String(noticeCount)}
              </Text>
            </View>
          </If>
        </View>

        <Text class="text-sm font-semibold text-(--ink-2)">{PHASE2_COPY.conversationsSection}</Text>

        <If when={conversationsLoading() && items.length === 0}>
          <Text testID="messages-loading" class="text-sm text-muted-foreground">
            {PHASE2_COPY.loading}
          </Text>
        </If>
        <If when={conversationsError() !== null && items.length === 0}>
          <Text testID="messages-error" class="text-sm text-destructive">
            {conversationsError() ?? ""}
          </Text>
          <View
            testID="messages-retry"
            role="button"
            onPress={() => {
              void loadConversations(true);
            }}
            class="min-h-11 self-start items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-4 py-2 active:bg-(--amber-soft)"
          >
            <Text class="text-sm font-semibold text-(--ink-2)">{PHASE2_COPY.retry}</Text>
          </View>
        </If>
        <If when={!conversationsLoading() && conversationsError() === null && items.length === 0}>
          <View
            testID="messages-empty"
            class="gap-2 rounded-(--radius-card) border border-border bg-card p-4 shadow-card"
          >
            <If when={hasDecoration("tree")}>
              <ChristmasTree testID="festive-tree" size={30} />
            </If>
            <Text class="text-base font-bold text-foreground">
              {PHASE2_COPY.conversationsEmptyTitle}
            </Text>
            <Text class="text-sm text-muted-foreground">{PHASE2_COPY.conversationsEmptyBody}</Text>
          </View>
        </If>

        <View role="list" class="gap-2">
          <Each of={items} key={(entry) => entry.id}>
            {(entry) => {
              const item = entry();
              const selected = cur.name === "conversation" && cur.id === item.id;
              return (
                <View
                  testID={`conversation-${item.id}`}
                  role="button"
                  accessibilityState={{ selected }}
                  onPress={() => navigate({ name: "conversation", id: item.id })}
                  class={
                    selected
                      ? "flex-row items-center gap-3 rounded-(--radius-card) border border-(--amber-line) bg-(--amber-soft) p-4 shadow-card"
                      : item.unread_count > 0
                        ? "flex-row items-center gap-3 rounded-(--radius-card) border border-border border-l-2 border-l-(--amber-line) bg-card p-4 shadow-card"
                        : "flex-row items-center gap-3 rounded-(--radius-card) border border-border bg-card p-4 shadow-card"
                  }
                >
                  <If when={item.kind === "activity_group"}>
                    <View class="h-10 w-10 items-center justify-center rounded-full bg-muted">
                      <Text class="text-sm font-semibold text-foreground">群</Text>
                    </View>
                  </If>
                  <If when={item.kind === "direct"}>
                    <UserAvatar
                      userId={item.peer?.user_id}
                      avatarUrl={item.peer?.avatar_url}
                      name={displayNickname(item.peer?.nickname, "对方")}
                      initial={displayNickname(item.peer?.nickname, "对方").slice(0, 1)}
                      sizeClass="h-10 w-10"
                      textClass="text-sm font-semibold text-foreground"
                    />
                  </If>
                  <View class="flex-1 gap-0">
                    <Text class="text-base font-bold text-foreground">
                      {conversationTitle(item)}
                    </Text>
                    <Text class="text-sm text-muted-foreground">{conversationPreview(item)}</Text>
                  </View>
                  <If when={item.unread_count > 0}>
                    <View
                      testID={`conversation-unread-${item.id}`}
                      class="min-w-5 items-center justify-center rounded-full bg-destructive px-1.5 py-0.5"
                    >
                      <Text class="text-xs font-semibold text-destructive-foreground">
                        {String(item.unread_count)}
                      </Text>
                    </View>
                  </If>
                </View>
              );
            }}
          </Each>
        </View>

        <If when={conversationsCursor() !== null}>
          <View
            testID="messages-load-more"
            role="button"
            accessibilityState={{ disabled: conversationsLoadingMore() }}
            onPress={() => {
              if (!conversationsLoadingMore()) void loadConversations(false);
            }}
            class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-4 py-2 active:bg-(--amber-soft)"
          >
            <Text class="text-sm font-semibold text-(--ink-2)">
              {conversationsLoadingMore() ? PHASE2_COPY.loading : "加载更多"}
            </Text>
          </View>
        </If>
      </View>
    );
  }

  function messagesGuideContent() {
    return (
      <View
        testID="messages-guide"
        class="gap-2 rounded-(--radius-card) border border-border bg-card p-5 shadow-card"
      >
        <Text class="text-lg font-bold text-foreground">{PHASE2_COPY.messagesTitle}</Text>
        <Text class="text-sm text-muted-foreground">{PHASE2_COPY.conversationsSection}</Text>
      </View>
    );
  }

  function outboxBubbleList(items: OutboxItem[], prefix: string) {
    return (
      <If when={items.length > 0}>
        <View testID={`${prefix}-list`} class="gap-2">
          <Each of={items} key={(entry) => entry.op_key}>
            {(entry) => {
              const item = entry();
              const failed = item.state === "failed";
              return (
                <View testID={`${prefix}-item-${item.op_key}`} role="row" class="items-end gap-1">
                  <Text class="text-xs text-muted-foreground">{failed ? "我 · 未发送" : "我"}</Text>
                  <View
                    class={
                      failed
                        ? "max-w-[85%] gap-1 rounded-(--radius-field) border border-destructive bg-card px-4 py-2"
                        : "max-w-[85%] rounded-(--radius-field) bg-primary/70 px-4 py-2"
                    }
                  >
                    <Text
                      testID={`${prefix}-body-${item.op_key}`}
                      class={
                        failed
                          ? "text-base text-foreground"
                          : "text-base font-semibold text-primary-foreground"
                      }
                    >
                      {item.body}
                    </Text>
                    <Text
                      testID={`${prefix}-state-${item.op_key}`}
                      class={
                        failed
                          ? "text-xs font-semibold text-destructive"
                          : "text-xs text-primary-foreground"
                      }
                    >
                      {failed ? PHASE2_COPY.sendFailedTitle : PHASE2_COPY.sending}
                    </Text>
                    <If when={failed}>
                      <Text class="text-xs text-muted-foreground">
                        {PHASE2_COPY.sendFailedBody}
                      </Text>
                      <If when={item.error_code !== null}>
                        <Text class="text-xs text-muted-foreground">
                          {errorMessage(item.error_code ?? "")}
                        </Text>
                      </If>
                      <View class="mt-1 flex-row gap-2">
                        <View
                          testID={`${prefix}-retry-${item.op_key}`}
                          role="button"
                          onPress={() => {
                            void retryOutbox(item);
                          }}
                          class="min-h-9 items-center justify-center rounded-(--radius-chip) bg-primary px-3 py-1.5 active:bg-(--amber-deep)"
                        >
                          <Text class="text-sm font-bold text-primary-foreground">
                            {PHASE2_COPY.retrySend}
                          </Text>
                        </View>
                        <View
                          testID={`${prefix}-discard-${item.op_key}`}
                          role="button"
                          onPress={() => {
                            void discardOutbox(item);
                          }}
                          class="min-h-9 items-center justify-center rounded-(--radius-chip) border border-border bg-card px-3 py-1.5 active:bg-(--amber-soft)"
                        >
                          <Text class="text-sm font-semibold text-(--ink-2)">丢弃</Text>
                        </View>
                      </View>
                    </If>
                  </View>
                </View>
              );
            }}
          </Each>
        </View>
      </If>
    );
  }

  function askHostContent() {
    const cur = route();
    const activity = askActivity();
    const host = displayNickname(activity?.host.nickname, "发起人");
    const title = directChatTitle(host);
    const queuedOutbox = outboxItems().filter(
      (item): item is OutboxAskHostItem =>
        item.kind === "ask_host" && cur.name === "ask_host" && item.activity_id === cur.activityId,
    );
    const goActivity = () => {
      if (cur.name === "ask_host") {
        goBack({ name: "activity", id: cur.activityId });
      }
    };
    return (
      <View testID="ask-host-page" class="gap-4">
        <Text class="text-xs font-semibold tracking-wide text-(--amber-ink)">
          {PHASE2_COPY.directEyebrow}
        </Text>
        <Text
          testID="ask-host-title"
          role="header"
          accessibilityLevel={1}
          class="text-2xl font-extrabold tracking-tight text-foreground"
        >
          {title}
        </Text>
        <If when={askActivityLoading() && activity === null}>
          <Text testID="ask-host-loading" class="text-sm text-muted-foreground">
            {PHASE2_COPY.loading}
          </Text>
        </If>
        <If when={askActivityError() !== null && activity === null}>
          <Text testID="ask-host-load-error" class="text-sm text-destructive">
            {askActivityError() ?? ""}
          </Text>
          <View
            testID="ask-host-back-activity"
            role="button"
            onPress={goActivity}
            class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
          >
            <Text class="text-base font-semibold text-(--ink-2)">{PHASE2_COPY.backToActivity}</Text>
          </View>
        </If>
        <If when={activity !== null}>
          <View
            testID="ask-host-context"
            role="button"
            onPress={goActivity}
            class="gap-1 rounded-(--radius-field) bg-muted p-3"
          >
            <Text class="text-xs text-muted-foreground">{PHASE2_COPY.fromActivity}</Text>
            <Text class="text-sm text-foreground">
              {`${activity?.title ?? ""}${activity ? `  ${activityListTime(activity.starts_at, activity.timezone)}` : ""}　·　${PHASE2_COPY.viewActivityPlan}`}
            </Text>
          </View>
          <View class="gap-1">
            <Text class="text-base font-bold text-foreground">{PHASE2_COPY.firstMessageTitle}</Text>
            <Text class="text-sm text-muted-foreground">{PHASE2_COPY.firstMessagePrompt}</Text>
          </View>
          <Input
            testID="ask-host-body"
            value={askBody()}
            onChange={(e) => {
              askBody.set(e.value);
              askError.set(null);
            }}
            placeholder={PHASE2_COPY.messageInputPlaceholder}
            multiline={true}
            class="min-h-24 w-full rounded-(--radius-field) border border-(--input) bg-card px-3 py-2 text-base text-foreground placeholder:text-muted-foreground focus:border-(--ring) focus:ring-2 focus:ring-(--ring)"
          />
          <Text class="text-xs text-muted-foreground">{PHASE2_COPY.firstMessageHint}</Text>
          <If when={askError() !== null}>
            <Text testID="ask-host-error" class="text-sm text-destructive">
              {askError() ?? ""}
            </Text>
          </If>
          {outboxBubbleList(queuedOutbox, "ask-outbox")}
          <View
            testID="ask-first-submit"
            role="button"
            accessibilityState={{ disabled: askBusy() }}
            onPress={() => {
              void submitAskHost();
            }}
            class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) bg-primary px-5 py-3 shadow-amber active:bg-(--amber-deep)"
          >
            <Text class="text-base font-bold text-primary-foreground">
              {askBusy() ? PHASE2_COPY.sending : PHASE2_COPY.askFirst}
            </Text>
          </View>
          <View
            testID="ask-host-back-activity"
            role="button"
            onPress={goActivity}
            class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
          >
            <Text class="text-base font-semibold text-(--ink-2)">{PHASE2_COPY.backToActivity}</Text>
          </View>
        </If>
      </View>
    );
  }

  function conversationContent() {
    const cur = route();
    const conv = conversation();
    const isGroup = conv?.kind === "activity_group";
    const cachedHost = conv?.activity_id
      ? activityCache[conv.activity_id]?.host.nickname
      : undefined;
    const hostName =
      conv?.membership?.role === "host" ? accountNickname() : displayNickname(cachedHost, "发起人");
    const items = messages();
    const me = session()?.id ?? null;
    const awaiting = conv !== null && directAwaitingReply(conv);
    const composerAllowed = canCompose(conv);
    const title = conv
      ? conv.kind === "activity_group"
        ? conversationTitle(conv)
        : directChatTitle(displayNickname(conv.peer?.nickname, "对方"))
      : "";
    const contextActivity = directContextActivity();
    const contextId = directContextId();
    const lostActivityId = conversationLostActivityId();
    const lostDirect = conversationLostKind() === "direct";
    const queuedOutbox = outboxItems().filter(
      (item): item is OutboxMessageItem =>
        item.kind === "message" && item.conversation_id === conv?.id,
    );
    return (
      <View testID="conversation-page" class="gap-4">
        <If when={conversationAccessLost()}>
          <View
            testID="group-access-lost"
            class="gap-3 rounded-(--radius-card) border border-border bg-card p-4 shadow-card"
          >
            <If when={lostDirect}>
              <Text
                testID="conversation-lost-title"
                role="header"
                accessibilityLevel={1}
                class="text-xl font-extrabold tracking-tight text-foreground"
              >
                会话不存在或无法查看
              </Text>
              <Text class="text-base text-muted-foreground">对方或会话已不可用。</Text>
              <View
                testID="conversation-back"
                role="button"
                onPress={() => goBack({ name: "messages" })}
                class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) bg-primary px-5 py-3 shadow-amber active:bg-(--amber-deep)"
              >
                <Text class="text-base font-bold text-primary-foreground">
                  {PHASE2_COPY.noticesBack}
                </Text>
              </View>
            </If>
            <If when={!lostDirect}>
              <Text class="text-sm text-muted-foreground">{PHASE2_COPY.groupAccessLostTitle}</Text>
              <Text
                testID="group-access-lost-title"
                role="header"
                accessibilityLevel={1}
                class="text-xl font-extrabold tracking-tight text-foreground"
              >
                {PHASE2_COPY.groupAccessLostBody}
              </Text>
              <Text class="text-base text-muted-foreground">
                {PHASE2_COPY.groupAccessLostDetail}
              </Text>
              <View
                testID="view-public-activity"
                role="button"
                onPress={() => {
                  if (lostActivityId) navigate({ name: "activity", id: lostActivityId });
                  else
                    navigate({
                      name: "discover",
                      cityId: currentCityId(),
                      type: null,
                      tagIds: [],
                    });
                }}
                class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) bg-primary px-5 py-3 shadow-amber active:bg-(--amber-deep)"
              >
                <Text class="text-base font-bold text-primary-foreground">
                  {PHASE2_COPY.viewPublicActivity}
                </Text>
              </View>
              <View
                testID="conversation-back"
                role="button"
                onPress={() => goBack({ name: "messages" })}
                class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
              >
                <Text class="text-base font-semibold text-(--ink-2)">
                  {PHASE2_COPY.noticesBack}
                </Text>
              </View>
            </If>
          </View>
        </If>

        <If when={!conversationAccessLost() && conversationLoading()}>
          <Text testID="conversation-loading" class="text-base text-muted-foreground">
            {PHASE2_COPY.loading}
          </Text>
        </If>

        <If
          when={!conversationAccessLost() && !conversationLoading() && conversationError() !== null}
        >
          <Text testID="conversation-error" class="text-base text-destructive">
            {conversationError() ?? ""}
          </Text>
          <View
            testID="conversation-retry"
            role="button"
            onPress={() => {
              if (cur.name === "conversation") void loadConversation(cur.id);
            }}
            class="min-h-11 self-start items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-4 py-2 active:bg-(--amber-soft)"
          >
            <Text class="text-sm font-semibold text-(--ink-2)">{PHASE2_COPY.retry}</Text>
          </View>
        </If>

        <If
          when={
            !conversationAccessLost() &&
            !conversationLoading() &&
            conversationError() === null &&
            conv !== null
          }
        >
          <View class="flex-row items-center justify-between gap-2">
            <If when={narrow()}>
              <View
                testID="conversation-back"
                role="button"
                onPress={() => goBack({ name: "messages" })}
                class="min-h-11 justify-center px-1"
              >
                <Text class="text-sm text-muted-foreground">{PHASE2_COPY.noticesBack}</Text>
              </View>
            </If>
          </View>

          <Text class="text-xs font-semibold tracking-wide text-(--amber-ink)">
            {isGroup ? PHASE2_COPY.groupEyebrow : PHASE2_COPY.directEyebrow}
          </Text>
          <Text
            testID="conversation-title"
            role="header"
            accessibilityLevel={1}
            class="text-2xl font-extrabold tracking-tight text-foreground"
          >
            {title}
          </Text>

          <If when={isGroup !== true && contextId !== null}>
            <View
              testID="conversation-context"
              role="button"
              onPress={() => {
                if (contextId) navigate({ name: "activity", id: contextId });
              }}
              class="gap-1 rounded-(--radius-field) bg-muted p-3"
            >
              <Text class="text-xs text-muted-foreground">{PHASE2_COPY.fromActivity}</Text>
              <Text class="text-sm text-foreground">
                {`${contextActivity?.title ?? ""}${contextActivity ? `  ${activityListTime(contextActivity.starts_at, contextActivity.timezone)}` : ""}　·　${PHASE2_COPY.viewActivityPlan}`}
              </Text>
            </View>
          </If>

          <If when={isGroup && conv?.announcement !== null && conv?.announcement !== undefined}>
            <View
              testID="announcement-bar"
              class="gap-2 rounded-(--radius-field) border border-(--amber-border) bg-(--amber-soft) p-3"
            >
              <Text class="text-xs font-semibold text-(--amber-ink)">
                {groupAnnouncementLabel(hostName)}
              </Text>
              <Text testID="announcement-body" class="text-base text-foreground">
                {conv?.announcement?.body ?? ""}
              </Text>
              <If when={conv?.can_change_announcement === true}>
                <View
                  testID="edit-announcement"
                  role="button"
                  onPress={openAnnouncementEditor}
                  class="min-h-11 self-start items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-3 py-2 active:bg-(--amber-soft)"
                >
                  <Text class="text-sm font-semibold text-(--ink-2)">编辑公告</Text>
                </View>
              </If>
            </View>
          </If>

          <If
            when={
              isGroup &&
              conv?.can_change_announcement === true &&
              (conv?.announcement === null || conv?.announcement === undefined)
            }
          >
            <View
              testID="set-announcement"
              role="button"
              onPress={openAnnouncementEditor}
              class="min-h-11 self-start items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-3 py-2 active:bg-(--amber-soft)"
            >
              <Text class="text-sm font-semibold text-(--ink-2)">
                {PHASE2_COPY.announcementEditorTitle}
              </Text>
            </View>
          </If>

          <If when={isGroup && conv?.read_only === true}>
            <Text testID="read-only-banner" class="text-sm text-muted-foreground">
              {PHASE2_COPY.groupReadOnlyBanner}
            </Text>
          </If>

          <If when={messagesLoading() && items.length === 0}>
            <Text testID="messages-loading" class="text-sm text-muted-foreground">
              {PHASE2_COPY.loading}
            </Text>
          </If>
          <If when={messagesError() !== null}>
            <Text testID="messages-error" class="text-sm text-destructive">
              {messagesError() ?? ""}
            </Text>
          </If>
          <If when={messagesCursor() !== null && !messagesLoading()}>
            <View
              testID="load-older-messages"
              role="button"
              accessibilityState={{ disabled: messagesLoadingOlder() }}
              onPress={() => {
                void loadOlderMessages();
              }}
              class="min-h-11 self-center items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-4 py-2 active:bg-(--amber-soft)"
            >
              <Text class="text-sm font-semibold text-(--ink-2)">
                {messagesLoadingOlder() ? PHASE2_COPY.loading : PHASE2_COPY.loadMoreOlder}
              </Text>
            </View>
          </If>
          <If when={!messagesLoading() && messagesError() === null && items.length === 0}>
            <Text testID="conversation-empty" class="text-sm text-muted-foreground">
              还没有消息
            </Text>
          </If>

          <View testID="messages-list" role="list" class="gap-2">
            <Each of={items} key={(entry) => entry.id}>
              {(entry) => {
                const item = entry();
                const system =
                  item.kind === "announcement_changed" ||
                  item.kind === "announcement_withdrawn" ||
                  item.kind === "activity_confirmed";
                const mine = item.sender !== null && item.sender?.user_id === me;
                return system ? (
                  <View testID={`message-${item.id}`} role="row" class="items-center">
                    <Text class="text-xs text-muted-foreground">
                      {messageSystemLabel(item.kind)}
                    </Text>
                  </View>
                ) : (
                  <View
                    testID={`message-${item.id}`}
                    role="row"
                    class={mine ? "items-end gap-1" : "items-start gap-1"}
                  >
                    <Text class="text-xs text-muted-foreground">
                      {mine
                        ? item.kind === "dm_request"
                          ? "我 · 已发送"
                          : "我"
                        : displayNickname(item.sender?.nickname, isGroup ? "同行者" : "对方")}
                    </Text>
                    <View
                      class={
                        mine
                          ? "max-w-[85%] rounded-(--radius-field) bg-primary px-4 py-2"
                          : "max-w-[85%] rounded-(--radius-field) bg-muted px-4 py-2"
                      }
                    >
                      <Text
                        testID={`message-body-${item.id}`}
                        class={
                          mine
                            ? "text-base font-semibold text-primary-foreground"
                            : "text-base text-foreground"
                        }
                      >
                        {item.hidden || item.body === null ? "消息不可见" : item.body}
                      </Text>
                    </View>
                  </View>
                );
              }}
            </Each>
          </View>
          {outboxBubbleList(queuedOutbox, "outbox")}

          <If when={conv?.kind === "direct" && conv?.blocked_by_me === true}>
            <View
              testID="blocked-by-me-banner"
              class="gap-2 rounded-(--radius-field) border border-border bg-muted p-3"
            >
              <Text class="text-sm text-foreground">{PHASE2_COPY.blockedByMeBanner}</Text>
              <Text class="text-xs text-muted-foreground">{PHASE2_COPY.blockedByMeHint}</Text>
              <View
                testID="unblock-peer"
                role="button"
                onPress={() => {
                  const peerId = conv?.peer?.user_id;
                  if (peerId) void unblockPeer(peerId);
                }}
                class="min-h-11 self-start items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-3 py-2 active:bg-(--amber-soft)"
              >
                <Text class="text-sm font-semibold text-(--ink-2)">{PHASE2_COPY.unblock}</Text>
              </View>
              <If when={sendError() !== null}>
                <Text testID="send-error" class="text-sm text-destructive">
                  {sendError() ?? ""}
                </Text>
              </If>
            </View>
          </If>

          <If
            when={
              conv?.kind === "direct" && conv?.blocked_by_me !== true && conv?.blocked_me === true
            }
          >
            <Text testID="blocked-me-banner" class="text-sm text-muted-foreground">
              {PHASE2_COPY.blockedMeBanner}
            </Text>
          </If>

          <If when={conv?.kind === "direct" && awaiting}>
            <Text testID="awaiting-reply" class="text-sm text-muted-foreground">
              {PHASE2_COPY.awaitingReply}
            </Text>
          </If>

          <If
            when={
              conv?.read_only !== true &&
              conv?.blocked_by_me !== true &&
              conv?.blocked_me !== true &&
              !awaiting &&
              composerAllowed
            }
          >
            <If when={failedSend() !== null}>
              <View
                testID="send-failed"
                class="gap-2 rounded-(--radius-field) border border-destructive bg-card p-3"
              >
                <Text class="text-sm font-semibold text-destructive">
                  {PHASE2_COPY.sendFailedTitle}
                </Text>
                <Text class="text-xs text-muted-foreground">{PHASE2_COPY.sendFailedBody}</Text>
                <If when={failedSend()?.message !== undefined}>
                  <Text class="text-xs text-muted-foreground">{failedSend()?.message ?? ""}</Text>
                </If>
                <View
                  testID="retry-send"
                  role="button"
                  accessibilityState={{ disabled: sendBusy() }}
                  onPress={retryFailedSend}
                  class="min-h-11 self-start items-center justify-center rounded-(--radius-chip) bg-primary px-4 py-2 shadow-amber active:bg-(--amber-deep)"
                >
                  <Text class="text-sm font-bold text-primary-foreground">
                    {PHASE2_COPY.retrySend}
                  </Text>
                </View>
              </View>
            </If>
            <If when={sendError() !== null && failedSend() === null}>
              <Text testID="send-error" class="text-sm text-destructive">
                {sendError() ?? ""}
              </Text>
            </If>
            <Text class="text-xs text-muted-foreground">输入只保存在本账号的当前会话。</Text>
            <View class="flex-row items-end gap-2">
              <Input
                testID="message-input"
                value={composerText()}
                onChange={(e) => {
                  composerText.set(e.value);
                  if (sendError() !== null) sendError.set(null);
                }}
                placeholder={PHASE2_COPY.messageInputPlaceholder}
                multiline={true}
                class="min-h-11 flex-1 rounded-(--radius-field) border border-(--input) bg-card px-3 py-2 text-base text-foreground placeholder:text-muted-foreground focus:border-(--ring) focus:ring-2 focus:ring-(--ring)"
              />
              <View
                testID="message-send"
                role="button"
                accessibilityState={{
                  disabled: sendBusy() || composerText().trim().length === 0,
                }}
                onPress={submitMessage}
                class="min-h-11 items-center justify-center rounded-(--radius-chip) bg-primary px-4 py-2 shadow-amber active:bg-(--amber-deep)"
              >
                <Text class="text-base font-bold text-primary-foreground">
                  {sendBusy() ? PHASE2_COPY.sending : PHASE2_COPY.send}
                </Text>
              </View>
            </View>
          </If>

          <If
            when={
              !composerAllowed &&
              conv?.read_only !== true &&
              conv?.blocked_by_me !== true &&
              conv?.blocked_me !== true &&
              !awaiting
            }
          >
            <Text class="text-sm text-muted-foreground">暂时无法发送消息。</Text>
          </If>
        </If>
      </View>
    );
  }

  function filteredNotices(): Notice[] {
    return noticesFilter() === "unread"
      ? notices().filter((item) => item.read_at === null)
      : notices();
  }

  function noticesListContent() {
    const items = filteredNotices();
    return (
      <View testID="notices-page" class="gap-4">
        <View
          testID="notices-back"
          role="button"
          onPress={() => goBack({ name: "messages" })}
          class="min-h-11 self-start justify-center px-1"
        >
          <Text class="text-sm text-muted-foreground">{PHASE2_COPY.noticesBack}</Text>
        </View>
        <Text class="text-xs font-semibold tracking-wide text-(--amber-ink)">
          {PHASE2_COPY.noticesEyebrow}
        </Text>
        <View class="flex-row items-center justify-between gap-2">
          <View class="flex-row items-center gap-2">
            <Text
              testID="notices-title"
              role="header"
              accessibilityLevel={1}
              class="text-2xl font-extrabold tracking-tight text-foreground"
            >
              {PHASE2_COPY.noticesTitle}
            </Text>
            <If when={noticesUnreadCount() > 0}>
              <View
                testID="notices-unread-count"
                class="min-w-5 items-center justify-center rounded-full bg-destructive px-1.5 py-0.5"
              >
                <Text class="text-xs font-semibold text-destructive-foreground">
                  {String(noticesUnreadCount())}
                </Text>
              </View>
            </If>
          </View>
          <If when={noticesUnreadCount() > 0}>
            <View
              testID="notices-read-all"
              role="button"
              onPress={() => {
                void readAllNotices();
              }}
              class="min-h-11 items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-3 py-2 active:bg-(--amber-soft)"
            >
              <Text class="text-sm font-semibold text-(--ink-2)">{PHASE2_COPY.noticesReadAll}</Text>
            </View>
          </If>
        </View>
        <If when={noticesReadAllDone() && noticesUnreadCount() === 0}>
          <Text testID="notices-read-all-done" class="text-xs text-muted-foreground">
            {PHASE2_COPY.noticeReadAllDone}
          </Text>
        </If>
        <View class="flex-row gap-2">
          <View
            testID="notices-filter-all"
            role="tab"
            accessibilityState={{ selected: noticesFilter() === "all" }}
            onPress={() => noticesFilter.set("all")}
            class={
              noticesFilter() === "all"
                ? "min-h-11 flex-1 items-center justify-center rounded-(--radius-chip) bg-primary px-3 py-2"
                : "min-h-11 flex-1 items-center justify-center rounded-(--radius-chip) border border-border bg-card px-3 py-2"
            }
          >
            <Text
              class={
                noticesFilter() === "all"
                  ? "text-sm font-semibold text-primary-foreground"
                  : "text-sm text-(--ink-2)"
              }
            >
              {PHASE2_COPY.noticesAll}
            </Text>
          </View>
          <View
            testID="notices-filter-unread"
            role="tab"
            accessibilityState={{ selected: noticesFilter() === "unread" }}
            onPress={() => noticesFilter.set("unread")}
            class={
              noticesFilter() === "unread"
                ? "min-h-11 flex-1 items-center justify-center rounded-(--radius-chip) bg-primary px-3 py-2"
                : "min-h-11 flex-1 items-center justify-center rounded-(--radius-chip) border border-border bg-card px-3 py-2"
            }
          >
            <Text
              class={
                noticesFilter() === "unread"
                  ? "text-sm font-semibold text-primary-foreground"
                  : "text-sm text-(--ink-2)"
              }
            >
              {PHASE2_COPY.noticesUnread}
            </Text>
          </View>
        </View>

        <If when={noticesLoading() && notices().length === 0}>
          <Text testID="notices-loading" class="text-sm text-muted-foreground">
            {PHASE2_COPY.loading}
          </Text>
        </If>
        <If when={noticesError() !== null}>
          <Text testID="notices-error" class="text-sm text-destructive">
            {noticesError() ?? ""}
          </Text>
          <View
            testID="notices-retry"
            role="button"
            onPress={() => {
              void loadNotices(true);
            }}
            class="min-h-11 self-start items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-4 py-2 active:bg-(--amber-soft)"
          >
            <Text class="text-sm font-semibold text-(--ink-2)">{PHASE2_COPY.retry}</Text>
          </View>
        </If>
        <If when={!noticesLoading() && noticesError() === null && items.length === 0}>
          <View
            testID="notices-empty"
            class="gap-2 rounded-(--radius-card) border border-border bg-card p-4 shadow-card"
          >
            <Text class="text-base font-bold text-foreground">
              {noticesFilter() === "unread"
                ? PHASE2_COPY.noticesUnread
                : PHASE2_COPY.noticesEmptyTitle}
            </Text>
            <Text class="text-sm text-muted-foreground">{PHASE2_COPY.noticesEmptyBody}</Text>
          </View>
        </If>

        <View role="list" class="gap-2">
          <Each of={items} key={(entry) => entry.id}>
            {(entry) => {
              const item = entry();
              return (
                <View
                  testID={`notice-${item.id}`}
                  role="button"
                  onPress={() => navigate({ name: "notice", id: item.id })}
                  class={
                    item.read_at === null
                      ? "flex-row items-start gap-3 rounded-(--radius-card) border border-border border-l-2 border-l-(--amber-line) bg-card p-4 shadow-card"
                      : "flex-row items-start gap-3 rounded-(--radius-card) border border-border bg-card p-4 shadow-card"
                  }
                >
                  <View class="h-9 w-9 items-center justify-center rounded-full bg-muted">
                    <Text class="text-sm font-semibold text-foreground">
                      {noticeKindBadge(item.kind)}
                    </Text>
                  </View>
                  <View class="flex-1 gap-1">
                    <View class="flex-row items-center gap-2">
                      <Text class="flex-1 text-base font-bold text-foreground">
                        {noticeRowTitle(item.kind)}
                      </Text>
                      <If when={item.read_at === null}>
                        <View
                          testID={`notice-unread-${item.id}`}
                          class="h-2 w-2 rounded-full bg-(--amber-deep)"
                        ></View>
                      </If>
                    </View>
                    <Text class="text-sm text-muted-foreground">
                      {`${item.activity.title} · ${noticeRowSubtitle(item.kind)}`}
                    </Text>
                  </View>
                </View>
              );
            }}
          </Each>
        </View>

        <If when={noticesCursor() !== null}>
          <View
            testID="notices-load-more"
            role="button"
            accessibilityState={{ disabled: noticesLoadingMore() }}
            onPress={() => {
              if (!noticesLoadingMore()) void loadNotices(false);
            }}
            class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-4 py-2 active:bg-(--amber-soft)"
          >
            <Text class="text-sm font-semibold text-(--ink-2)">
              {noticesLoadingMore() ? PHASE2_COPY.loading : "加载更多"}
            </Text>
          </View>
        </If>
      </View>
    );
  }

  function noticeDetailContent() {
    const item = noticeDetail();
    const live = noticeActivity();
    const snapshot = item?.activity ?? null;
    const timezone = snapshot?.timezone ?? "Asia/Shanghai";
    const startsAt = live?.starts_at ?? snapshot?.starts_at ?? "";
    const endsAt = live?.ends_at ?? snapshot?.ends_at ?? "";
    const locationName = live?.primary_location.name ?? snapshot?.primary_location_name ?? "";
    const title = snapshot?.title ?? "";
    const removed = item?.kind === "member_removed";
    return (
      <View testID="notice-page" class="gap-4">
        <If when={noticeLoading()}>
          <Text testID="notice-loading" class="text-base text-muted-foreground">
            {PHASE2_COPY.loading}
          </Text>
        </If>
        <If when={!noticeLoading() && noticeError() !== null}>
          <Text testID="notice-error" class="text-base text-destructive">
            {noticeError() ?? ""}
          </Text>
          <View
            testID="notice-back"
            role="button"
            onPress={() => goBack({ name: "notices" })}
            class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
          >
            <Text class="text-base font-semibold text-(--ink-2)">{PHASE2_COPY.noticeBack}</Text>
          </View>
        </If>
        <If when={!noticeLoading() && noticeError() === null && item !== null}>
          <If when={narrow()}>
            <View
              testID="notice-back"
              role="button"
              onPress={() => goBack({ name: "notices" })}
              class="min-h-11 self-start justify-center px-1"
            >
              <Text class="text-sm text-muted-foreground">{PHASE2_COPY.noticeBack}</Text>
            </View>
          </If>
          <Text class="text-sm text-muted-foreground">
            {`正式通知　/　${formatNoticeWhen(item?.created_at ?? "", timezone)}`}
          </Text>
          <Text
            testID="notice-title"
            role="header"
            accessibilityLevel={1}
            class="text-2xl font-extrabold tracking-tight text-foreground"
          >
            {noticeDetailTitle(item?.kind ?? "")}
          </Text>
          <If when={removed !== true}>
            <Text testID="notice-lead" class="text-base text-foreground">
              {noticeDetailLead(item?.kind ?? "", title)}
            </Text>
            <Text testID="notice-body" class="text-base text-muted-foreground">
              {noticeDetailBody(item?.kind ?? "")}
            </Text>
          </If>
          <View class="gap-1 rounded-(--radius-field) bg-muted p-4">
            <Text testID="notice-date" class="text-sm text-muted-foreground">
              {activityDateLine(startsAt, timezone)}
            </Text>
            <Text testID="notice-time" class="text-lg font-bold text-foreground">
              {activityTimeRange(startsAt, endsAt, timezone)}
            </Text>
            <View class="flex-row gap-2">
              <Text class="text-sm text-muted-foreground">主地点</Text>
              <Text testID="notice-location" class="flex-1 text-sm text-foreground">
                {locationName}
              </Text>
            </View>
          </View>
          <If when={removed === true}>
            <Text testID="notice-removed-note" class="text-base text-muted-foreground">
              {`${title} · ${PHASE2_COPY.noticeRemovedDetail}`}
            </Text>
          </If>
          <If when={item?.read_at === null}>
            <View
              testID="notice-mark-read"
              role="button"
              onPress={() => {
                const current = noticeDetail();
                if (current) void markNoticeReadById(current);
              }}
              class="min-h-11 self-start items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-4 py-2 active:bg-(--amber-soft)"
            >
              <Text class="text-sm font-semibold text-(--ink-2)">
                {PHASE2_COPY.noticeReadAction}
              </Text>
            </View>
          </If>
          <View
            testID="notice-open-activity"
            role="button"
            onPress={() => {
              const activityId = item?.activity.id;
              if (activityId) navigate({ name: "activity", id: activityId });
            }}
            class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) bg-primary px-5 py-3 shadow-amber active:bg-(--amber-deep)"
          >
            <Text class="text-base font-bold text-primary-foreground">
              {removed ? PHASE2_COPY.viewPublicActivity : PHASE2_COPY.noticeOpenActivity}
            </Text>
          </View>
          <If when={removed === true}>
            <View
              testID="notice-back-bottom"
              role="button"
              onPress={() => goBack({ name: "notices" })}
              class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
            >
              <Text class="text-base font-semibold text-(--ink-2)">{PHASE2_COPY.noticeBack}</Text>
            </View>
          </If>
        </If>
      </View>
    );
  }

  function goToLogin(): void {
    navigate({ name: "login", next: "/", oauthQuery: null, mode: "sign-in" });
  }

  function renderVerifyEmail() {
    const phase = verifyPhase();
    const cur = route();
    return (
      <View testID="verify-page" class="w-full max-w-[420px] self-center gap-4 px-5 pb-8 pt-24">
        <View
          class="gap-4 rounded-(--radius-panel) border border-border bg-card p-6 shadow-card"
          style={{ position: "relative" }}
        >
          {snowCap("festive-snow-cap-verify", 11, 3)}
          <View class="flex-row items-center gap-2">
            <BrandMark size={28} hat={hasDecoration("santa_hat")} />
            <Text class="text-base font-extrabold tracking-tight text-foreground">GoMate</Text>
          </View>
          <If when={phase === "loading"}>
            <Text
              testID="verify-loading"
              role="header"
              accessibilityLevel={1}
              class="text-xl font-extrabold tracking-tight text-muted-foreground"
            >
              {PHASE2_COPY.verifyPending}
            </Text>
          </If>
          <If when={phase === "success"}>
            <View class="gap-1 rounded-(--radius-field) bg-(--green-soft) p-4">
              <Text
                testID="verify-success-title"
                role="header"
                accessibilityLevel={1}
                class="text-2xl font-extrabold tracking-tight text-(--green)"
              >
                {PHASE2_COPY.verifySuccessTitle}
              </Text>
              <Text testID="verify-success-body" class="text-base text-(--green)">
                {PHASE2_COPY.verifySuccessBody}
              </Text>
            </View>
            <View
              testID="verify-back-login"
              role="button"
              onPress={goToLogin}
              class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) bg-primary px-5 py-3 shadow-amber active:bg-(--amber-deep)"
            >
              <Text class="text-base font-bold text-primary-foreground">
                {PHASE2_COPY.verifyBackLogin}
              </Text>
            </View>
          </If>
          <If when={phase === "expired"}>
            <Text
              testID="verify-expired-title"
              role="header"
              accessibilityLevel={1}
              class="text-2xl font-extrabold tracking-tight text-foreground"
            >
              {PHASE2_COPY.verifyExpiredTitle}
            </Text>
            <Text testID="verify-expired-body" class="text-base text-muted-foreground">
              {PHASE2_COPY.verifyExpiredBody}
            </Text>
            <View
              testID="verify-reobtain"
              role="button"
              onPress={goToLogin}
              class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) bg-primary px-5 py-3 shadow-amber active:bg-(--amber-deep)"
            >
              <Text class="text-base font-bold text-primary-foreground">
                {PHASE2_COPY.resetRequestAgain}
              </Text>
            </View>
            <View
              testID="verify-back-login"
              role="button"
              onPress={goToLogin}
              class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
            >
              <Text class="text-base font-semibold text-(--ink-2)">
                {PHASE2_COPY.verifyBackLogin}
              </Text>
            </View>
          </If>
          <If when={phase === "invalid"}>
            <Text
              testID="verify-invalid-title"
              role="header"
              accessibilityLevel={1}
              class="text-2xl font-extrabold tracking-tight text-foreground"
            >
              {PHASE2_COPY.verifyInvalidTitle}
            </Text>
            <Text testID="verify-invalid-body" class="text-base text-muted-foreground">
              {PHASE2_COPY.verifyInvalidBody}
            </Text>
            <View
              testID="verify-reobtain"
              role="button"
              onPress={goToLogin}
              class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) bg-primary px-5 py-3 shadow-amber active:bg-(--amber-deep)"
            >
              <Text class="text-base font-bold text-primary-foreground">
                {PHASE2_COPY.resetRequestAgain}
              </Text>
            </View>
            <View
              testID="verify-back-login"
              role="button"
              onPress={goToLogin}
              class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
            >
              <Text class="text-base font-semibold text-(--ink-2)">
                {PHASE2_COPY.verifyBackLogin}
              </Text>
            </View>
          </If>
          <If when={phase === "missing"}>
            <Text
              testID="verify-missing-title"
              role="header"
              accessibilityLevel={1}
              class="text-2xl font-extrabold tracking-tight text-foreground"
            >
              {PHASE2_COPY.verifyMissingTitle}
            </Text>
            <Text testID="verify-missing-body" class="text-base text-muted-foreground">
              {PHASE2_COPY.verifyMissingBody}
            </Text>
            <View
              testID="verify-back-login"
              role="button"
              onPress={goToLogin}
              class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) bg-primary px-5 py-3 shadow-amber active:bg-(--amber-deep)"
            >
              <Text class="text-base font-bold text-primary-foreground">
                {PHASE2_COPY.verifyBackLogin}
              </Text>
            </View>
          </If>
          <If when={phase === "network"}>
            <Text
              testID="verify-network-title"
              role="header"
              accessibilityLevel={1}
              class="text-2xl font-extrabold tracking-tight text-foreground"
            >
              暂时无法验证邮箱
            </Text>
            <Text testID="verify-network-body" class="text-base text-muted-foreground">
              网络异常，请稍后重试。
            </Text>
            <View
              testID="verify-retry"
              role="button"
              onPress={() => {
                if (cur.name === "verify_email") void runVerifyEmail(cur.token);
              }}
              class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) bg-primary px-5 py-3 shadow-amber active:bg-(--amber-deep)"
            >
              <Text class="text-base font-bold text-primary-foreground">{PHASE2_COPY.retry}</Text>
            </View>
            <View
              testID="verify-back-login"
              role="button"
              onPress={goToLogin}
              class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
            >
              <Text class="text-base font-semibold text-(--ink-2)">
                {PHASE2_COPY.verifyBackLogin}
              </Text>
            </View>
          </If>
        </View>
      </View>
    );
  }

  function renderResetPassword() {
    const phase = resetPhase();
    return (
      <View testID="reset-page" class="w-full max-w-[420px] self-center gap-4 px-5 pb-8 pt-24">
        <View class="gap-4 rounded-(--radius-panel) border border-border bg-card p-6 shadow-card">
          <View class="flex-row items-center gap-2">
            <BrandMark size={28} hat={hasDecoration("santa_hat")} />
            <Text class="text-base font-extrabold tracking-tight text-foreground">GoMate</Text>
          </View>
          <If when={phase === "missing"}>
            <Text
              testID="reset-missing-title"
              role="header"
              accessibilityLevel={1}
              class="text-2xl font-extrabold tracking-tight text-foreground"
            >
              {PHASE2_COPY.resetMissingTitle}
            </Text>
            <Text testID="reset-missing-body" class="text-base text-muted-foreground">
              {PHASE2_COPY.resetMissingBody}
            </Text>
            <View
              testID="reset-back-login"
              role="button"
              onPress={goToLogin}
              class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) bg-primary px-5 py-3 shadow-amber active:bg-(--amber-deep)"
            >
              <Text class="text-base font-bold text-primary-foreground">
                {PHASE2_COPY.resetBackLogin}
              </Text>
            </View>
          </If>
          <If when={phase === "form"}>
            <Text
              testID="reset-title"
              role="header"
              accessibilityLevel={1}
              class="text-2xl font-extrabold tracking-tight text-foreground"
            >
              {PHASE2_COPY.resetTitle}
            </Text>
            <Text class="text-base text-muted-foreground">{PHASE2_COPY.resetSubtitle}</Text>
            <View class="gap-1">
              <Text class="text-sm font-semibold text-(--ink-2)">
                {PHASE2_COPY.resetPasswordLabel}
              </Text>
              <Input
                testID="reset-password"
                value={resetPasswordValue()}
                onChange={(e) => {
                  resetPasswordValue.set(e.value);
                  if (resetError() !== null) resetError.set(null);
                }}
                placeholder={PHASE2_COPY.resetPasswordPlaceholder}
                masked={true}
                autoComplete="new-password"
                class="h-11 w-full rounded-(--radius-field) border border-(--input) bg-card px-3 text-base text-foreground placeholder:text-muted-foreground focus:border-(--ring) focus:ring-2 focus:ring-(--ring)"
              />
            </View>
            <View class="gap-1">
              <Text class="text-sm font-semibold text-(--ink-2)">
                {PHASE2_COPY.resetConfirmLabel}
              </Text>
              <Input
                testID="reset-confirm"
                value={resetConfirmValue()}
                onChange={(e) => {
                  resetConfirmValue.set(e.value);
                  if (resetError() !== null) resetError.set(null);
                }}
                placeholder={PHASE2_COPY.resetConfirmPlaceholder}
                masked={true}
                autoComplete="new-password"
                onSubmit={() => {
                  void submitResetPassword();
                }}
                class="h-11 w-full rounded-(--radius-field) border border-(--input) bg-card px-3 text-base text-foreground placeholder:text-muted-foreground focus:border-(--ring) focus:ring-2 focus:ring-(--ring)"
              />
            </View>
            <If when={resetError() !== null}>
              <Text testID="reset-error" class="text-sm text-destructive">
                {resetError() ?? ""}
              </Text>
            </If>
            <View
              testID="reset-submit"
              role="button"
              accessibilityState={{ disabled: resetBusy() }}
              onPress={() => {
                void submitResetPassword();
              }}
              class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) bg-primary px-5 py-3 shadow-amber active:bg-(--amber-deep)"
            >
              <Text class="text-base font-bold text-primary-foreground">
                {resetBusy() ? PHASE2_COPY.resetSubmitting : PHASE2_COPY.resetSubmit}
              </Text>
            </View>
            <View
              testID="reset-back-login"
              role="button"
              onPress={goToLogin}
              class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
            >
              <Text class="text-base font-semibold text-(--ink-2)">
                {PHASE2_COPY.resetBackLogin}
              </Text>
            </View>
          </If>
          <If when={phase === "success"}>
            <View class="gap-1 rounded-(--radius-field) bg-(--green-soft) p-4">
              <Text
                testID="reset-success-title"
                role="header"
                accessibilityLevel={1}
                class="text-2xl font-extrabold tracking-tight text-(--green)"
              >
                {PHASE2_COPY.resetSuccessTitle}
              </Text>
              <Text testID="reset-success-body" class="text-base text-(--green)">
                {PHASE2_COPY.resetSuccessBody}
              </Text>
            </View>
            <View
              testID="reset-back-login"
              role="button"
              onPress={goToLogin}
              class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) bg-primary px-5 py-3 shadow-amber active:bg-(--amber-deep)"
            >
              <Text class="text-base font-bold text-primary-foreground">
                {PHASE2_COPY.resetBackLogin}
              </Text>
            </View>
          </If>
          <If when={phase === "expired"}>
            <Text
              testID="reset-expired-title"
              role="header"
              accessibilityLevel={1}
              class="text-2xl font-extrabold tracking-tight text-foreground"
            >
              {PHASE2_COPY.resetExpiredTitle}
            </Text>
            <Text testID="reset-expired-body" class="text-base text-muted-foreground">
              {PHASE2_COPY.resetExpiredBody}
            </Text>
            <View
              testID="reset-reobtain"
              role="button"
              onPress={goToLogin}
              class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) bg-primary px-5 py-3 shadow-amber active:bg-(--amber-deep)"
            >
              <Text class="text-base font-bold text-primary-foreground">
                {PHASE2_COPY.resetRequestAgain}
              </Text>
            </View>
            <View
              testID="reset-back-login"
              role="button"
              onPress={goToLogin}
              class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
            >
              <Text class="text-base font-semibold text-(--ink-2)">
                {PHASE2_COPY.resetBackLogin}
              </Text>
            </View>
          </If>
          <If when={phase === "invalid"}>
            <Text
              testID="reset-invalid-title"
              role="header"
              accessibilityLevel={1}
              class="text-2xl font-extrabold tracking-tight text-foreground"
            >
              {PHASE2_COPY.resetInvalidTitle}
            </Text>
            <Text testID="reset-invalid-body" class="text-base text-muted-foreground">
              {PHASE2_COPY.resetInvalidBody}
            </Text>
            <View
              testID="reset-reobtain"
              role="button"
              onPress={goToLogin}
              class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) bg-primary px-5 py-3 shadow-amber active:bg-(--amber-deep)"
            >
              <Text class="text-base font-bold text-primary-foreground">
                {PHASE2_COPY.resetRequestAgain}
              </Text>
            </View>
            <View
              testID="reset-back-login"
              role="button"
              onPress={goToLogin}
              class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
            >
              <Text class="text-base font-semibold text-(--ink-2)">
                {PHASE2_COPY.resetBackLogin}
              </Text>
            </View>
          </If>
        </View>
      </View>
    );
  }

  function tripsContent() {
    const past = tripsWhen() === "past";
    const items = tripsItems();
    return (
      <View class="gap-4">
        <Text class="text-xs font-semibold tracking-wide text-(--amber-ink)">
          {past ? TRIPS_COPY.eyebrowPast : TRIPS_COPY.eyebrowUpcoming}
        </Text>
        <Text
          role="header"
          accessibilityLevel={1}
          class="text-2xl font-extrabold tracking-tight text-foreground"
        >
          {TRIPS_COPY.title}
        </Text>
        <View class="flex-row gap-2">
          <View
            testID="trips-tab-upcoming"
            role="tab"
            accessibilityState={{ selected: !past }}
            onPress={() => setTripsWhen("upcoming")}
            class={
              !past
                ? "min-h-11 flex-1 items-center justify-center rounded-(--radius-chip) bg-primary px-3 py-2"
                : "min-h-11 flex-1 items-center justify-center rounded-(--radius-chip) border border-border bg-card px-3 py-2"
            }
          >
            <Text
              class={
                !past ? "text-sm font-semibold text-primary-foreground" : "text-sm text-(--ink-2)"
              }
            >
              {TRIPS_COPY.tabUpcoming}
            </Text>
          </View>
          <View
            testID="trips-tab-past"
            role="tab"
            accessibilityState={{ selected: past }}
            onPress={() => setTripsWhen("past")}
            class={
              past
                ? "min-h-11 flex-1 items-center justify-center rounded-(--radius-chip) bg-primary px-3 py-2"
                : "min-h-11 flex-1 items-center justify-center rounded-(--radius-chip) border border-border bg-card px-3 py-2"
            }
          >
            <Text
              class={
                past ? "text-sm font-semibold text-primary-foreground" : "text-sm text-(--ink-2)"
              }
            >
              {TRIPS_COPY.tabPast}
            </Text>
          </View>
        </View>
        <View class="flex-row flex-wrap gap-2">
          <View
            testID="trips-filter-all"
            role="button"
            accessibilityState={{ selected: tripsRole() === null }}
            onPress={() => setTripsRole(null)}
            class={
              tripsRole() === null
                ? "min-h-11 items-center justify-center rounded-(--radius-chip) bg-primary px-4 py-2"
                : "min-h-11 items-center justify-center rounded-(--radius-chip) border border-border bg-card px-4 py-2"
            }
          >
            <Text
              class={
                tripsRole() === null
                  ? "text-sm font-semibold text-primary-foreground"
                  : "text-sm text-(--ink-2)"
              }
            >
              {TRIPS_COPY.roleAll}
            </Text>
          </View>
          <View
            testID="trips-filter-joined"
            role="button"
            accessibilityState={{ selected: tripsRole() === "joined" }}
            onPress={() => setTripsRole("joined")}
            class={
              tripsRole() === "joined"
                ? "min-h-11 items-center justify-center rounded-(--radius-chip) bg-primary px-4 py-2"
                : "min-h-11 items-center justify-center rounded-(--radius-chip) border border-border bg-card px-4 py-2"
            }
          >
            <Text
              class={
                tripsRole() === "joined"
                  ? "text-sm font-semibold text-primary-foreground"
                  : "text-sm text-(--ink-2)"
              }
            >
              {TRIPS_COPY.roleFilterJoined}
            </Text>
          </View>
          <View
            testID="trips-filter-hosted"
            role="button"
            accessibilityState={{ selected: tripsRole() === "hosted" }}
            onPress={() => setTripsRole("hosted")}
            class={
              tripsRole() === "hosted"
                ? "min-h-11 items-center justify-center rounded-(--radius-chip) bg-primary px-4 py-2"
                : "min-h-11 items-center justify-center rounded-(--radius-chip) border border-border bg-card px-4 py-2"
            }
          >
            <Text
              class={
                tripsRole() === "hosted"
                  ? "text-sm font-semibold text-primary-foreground"
                  : "text-sm text-(--ink-2)"
              }
            >
              {TRIPS_COPY.roleFilterHosted}
            </Text>
          </View>
        </View>

        <View
          testID="new-activity"
          role="button"
          onPress={() => navigate({ name: "publish" })}
          class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) bg-primary px-5 py-3 shadow-amber active:bg-(--amber-deep)"
        >
          <Text class="text-base font-bold text-primary-foreground">{TRIPS_COPY.newActivity}</Text>
        </View>

        <If when={tripsLoading() && items.length === 0}>
          <Text testID="trips-loading" class="text-base text-muted-foreground">
            {TRIPS_COPY.loading}
          </Text>
        </If>

        <If when={tripsError() !== null && items.length === 0}>
          <View
            testID="trips-error"
            class="gap-2 rounded-(--radius-field) border border-destructive bg-card p-4"
          >
            <Text class="text-base text-destructive">{tripsError() ?? ""}</Text>
            <View
              testID="trips-retry"
              role="button"
              onPress={() => {
                void loadTrips(true);
              }}
              class="min-h-11 self-start items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-4 py-2 active:bg-(--amber-soft)"
            >
              <Text class="text-sm font-semibold text-(--ink-2)">{TRIPS_COPY.retry}</Text>
            </View>
          </View>
        </If>

        <If when={!tripsLoading() && tripsError() === null && items.length === 0}>
          <View
            testID="trips-empty"
            class="gap-2 rounded-(--radius-card) border border-border bg-card p-4 shadow-card"
          >
            <If when={hasDecoration("tree")}>
              <ChristmasTree testID="festive-tree" size={30} />
            </If>
            <Text class="text-base font-bold text-foreground">
              {past ? TRIPS_COPY.emptyPastTitle : TRIPS_COPY.emptyTitle}
            </Text>
            <Text class="text-sm text-muted-foreground">
              {past ? TRIPS_COPY.emptyPastBody : TRIPS_COPY.emptyBody}
            </Text>
            <If when={!past}>
              <View class="flex-row gap-2">
                <View
                  testID="trips-empty-discover"
                  role="button"
                  onPress={() =>
                    navigate({
                      name: "discover",
                      cityId: currentCityId() ?? null,
                      type: null,
                      tagIds: [],
                    })
                  }
                  class="min-h-11 flex-1 items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-4 py-2 active:bg-(--amber-soft)"
                >
                  <Text class="text-sm font-semibold text-(--ink-2)">
                    {TRIPS_COPY.emptyDiscover}
                  </Text>
                </View>
                <View
                  testID="trips-empty-publish"
                  role="button"
                  onPress={() => navigate({ name: "publish" })}
                  class="min-h-11 flex-1 items-center justify-center rounded-(--radius-chip) bg-primary px-4 py-2 shadow-amber active:bg-(--amber-deep)"
                >
                  <Text class="text-sm font-bold text-primary-foreground">
                    {TRIPS_COPY.emptyPublish}
                  </Text>
                </View>
              </View>
            </If>
          </View>
        </If>

        <If when={items.length > 0}>
          <View testID="trips-list" class="gap-3">
            <Each of={items} key={(entry) => entry.id}>
              {(entry) => tripCard(entry())}
            </Each>
          </View>
          <If when={tripsError() !== null}>
            <View class="gap-2 rounded-(--radius-field) border border-destructive bg-card p-3">
              <Text class="text-sm text-destructive">{tripsError() ?? ""}</Text>
              <View
                testID="trips-load-more-retry"
                role="button"
                onPress={() => {
                  void loadTrips(false);
                }}
                class="min-h-11 self-start items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-4 py-2 active:bg-(--amber-soft)"
              >
                <Text class="text-sm font-semibold text-(--ink-2)">{TRIPS_COPY.retry}</Text>
              </View>
            </View>
          </If>
          <If when={tripsCursor() !== null && tripsError() === null}>
            <View
              testID="trips-load-more"
              role="button"
              accessibilityState={{ disabled: tripsLoadingMore() }}
              onPress={() => {
                void loadTrips(false);
              }}
              class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
            >
              <Text class="text-sm font-semibold text-(--ink-2)">
                {tripsLoadingMore() ? TRIPS_COPY.loadingMore : TRIPS_COPY.loadMore}
              </Text>
            </View>
          </If>
          <If when={tripsCursor() === null && tripsError() === null && !tripsLoadingMore()}>
            <Text testID="trips-end" class="text-center text-xs text-muted-foreground">
              {TRIPS_COPY.end}
            </Text>
          </If>
        </If>
      </View>
    );
  }

  function meIdentityCard() {
    const profile = me();
    const displayName =
      profile?.nickname ?? profile?.name ?? session()?.nickname ?? session()?.name ?? null;
    const name = displayName ?? accountNickname();
    const rawBio = (profile?.bio ?? "").trim();
    const bio = rawBio.length > 0 ? rawBio : ME_COPY.bioEmptyHint;
    const wide = !narrow();
    const editDisabled = profile === null || profileSaving();
    const editButton = (
      <View
        testID="me-edit-profile"
        role="button"
        accessibilityState={{ disabled: editDisabled }}
        onPress={() => {
          if (!editDisabled) openProfileEdit();
        }}
        class={
          wide
            ? "min-h-[46px] w-full flex-row items-center justify-center gap-1.5 rounded-(--radius-chip) border-[1.5px] border-border bg-card px-4 py-2.5 active:bg-(--amber-soft)"
            : "min-h-11 flex-none flex-row items-center justify-center gap-1.5 rounded-(--radius-chip) border-[1.5px] border-border bg-card px-3.5 py-2 active:bg-(--amber-soft)"
        }
      >
        <PencilIcon />
        <Text
          class={
            wide
              ? "text-[15px] font-semibold text-(--ink-2)"
              : "text-sm font-semibold text-(--ink-2)"
          }
        >
          {ME_COPY.editEntry}
        </Text>
      </View>
    );
    if (wide) {
      return (
        <View
          testID="me-identity-card"
          class="gap-3.5 rounded-(--radius-card) border border-border bg-card p-5 shadow-card"
          style={{ position: "relative" }}
        >
          {snowCap("festive-snow-cap-me-header", 10, 3)}
          <View class="items-start gap-3">
            <UserAvatar
              userId={profile?.user_id ?? session()?.id ?? null}
              avatarUrl={accountAvatarUrl(profile, session()?.image)}
              name={name}
              initial={accountInitial()}
              sizeClass="h-[72px] w-[72px]"
              textClass="text-2xl font-bold text-primary-foreground"
              tone="self"
              hat={hasDecoration("santa_hat")}
              hatSize={34}
            />
            <Text
              testID="me-nickname"
              role="header"
              accessibilityLevel={1}
              class="text-[22px] font-extrabold leading-tight tracking-tight text-foreground"
            >
              {name}
            </Text>
          </View>
          <Text testID="me-bio" class="text-sm leading-[1.55] text-muted-foreground">
            {bio}
          </Text>
          {editButton}
        </View>
      );
    }
    return (
      <View
        testID="me-identity-card"
        class="gap-3 rounded-(--radius-card) border border-border bg-card p-4 shadow-card"
        style={{ position: "relative" }}
      >
        {snowCap("festive-snow-cap-me-header", 9, 3)}
        <View class="flex-row items-center gap-3">
          <UserAvatar
            userId={profile?.user_id ?? session()?.id ?? null}
            avatarUrl={accountAvatarUrl(profile, session()?.image)}
            name={name}
            initial={accountInitial()}
            sizeClass="h-14 w-14"
            textClass="text-xl font-bold text-primary-foreground"
            tone="self"
            hat={hasDecoration("santa_hat")}
            hatSize={28}
          />
          <Text
            testID="me-nickname"
            role="header"
            accessibilityLevel={1}
            class="min-w-0 flex-1 text-xl font-extrabold leading-tight tracking-tight text-foreground"
          >
            {name}
          </Text>
          {editButton}
        </View>
        <Text testID="me-bio" class="text-sm leading-[1.55] text-muted-foreground">
          {bio}
        </Text>
      </View>
    );
  }

  function meAccountCard() {
    const profile = me();
    if (profile === null) return null;
    const verified = profile.email_verified;
    return (
      <View
        testID="me-account-card"
        class="overflow-hidden rounded-(--radius-card) border border-border bg-card shadow-card"
      >
        <View class="gap-1 p-4">
          <View class="flex-row items-center justify-between gap-3">
            <View class="min-w-0 flex-1 gap-0.5">
              <Text class="text-xs text-muted-foreground">{ME_COPY.emailLabel}</Text>
              <Text testID="me-email" class="text-[15px] text-foreground">
                {profile.email}
              </Text>
            </View>
            <Text
              testID="me-email-status"
              class={
                verified
                  ? "flex-none rounded-(--radius-chip) bg-(--green-soft) px-2.5 py-0.5 text-xs font-semibold leading-5 text-(--green)"
                  : "flex-none rounded-(--radius-chip) border border-(--amber-border) bg-(--amber-soft) px-2.5 py-0.5 text-xs font-semibold leading-5 text-(--amber-ink)"
              }
            >
              {verified ? ME_COPY.verified : ME_COPY.unverified}
            </Text>
          </View>
          <If when={!verified}>
            <Text
              testID="me-email-note"
              class={
                emailNoteIsError()
                  ? "mt-1.5 text-[13px] leading-snug text-destructive"
                  : "mt-1.5 text-[13px] leading-snug text-muted-foreground"
              }
            >
              {emailNoteText()}
            </Text>
            <View
              testID="me-send-verification"
              role="button"
              accessibilityState={{ disabled: verificationLinkDisabled() }}
              onPress={() => {
                if (!verificationLinkDisabled()) void sendEmailVerification();
              }}
              class="min-h-11 items-start justify-center self-start"
            >
              <Text
                class={
                  verificationLinkDisabled()
                    ? "text-sm font-semibold text-muted-foreground"
                    : "text-sm font-semibold text-(--amber-ink) underline underline-offset-2 active:text-(--amber-deep)"
                }
              >
                {verificationLinkLabel()}
              </Text>
            </View>
          </If>
        </View>
        <View
          testID="me-city-row"
          role="button"
          onPress={openCityDialog}
          class="min-h-[52px] flex-row items-center justify-between gap-3 border-t border-(--line-2) px-4 py-3.5 active:bg-(--amber-soft)"
        >
          <Text class="text-[15px] text-foreground">{ME_COPY.cityLabel}</Text>
          <Text testID="me-city-value" class="text-[15px] text-(--ink-2)">
            {`${cityName()} ▾`}
          </Text>
        </View>
        <View
          testID="me-settings-row"
          role="button"
          onPress={() => navigate({ name: "appearance" })}
          class="min-h-[52px] flex-row items-center justify-between gap-3 border-t border-(--line-2) px-4 py-3.5 active:bg-(--amber-soft)"
        >
          <Text class="text-[15px] text-foreground">设置</Text>
          <Text class="text-base text-muted-foreground">›</Text>
        </View>
        <View
          testID="sign-out"
          role="button"
          onPress={requestSignOut}
          class="min-h-[52px] flex-row items-center justify-between gap-3 border-t border-(--line-2) px-4 py-3.5 active:bg-(--pink)"
        >
          <Text class="text-[15px] font-semibold text-destructive">{ME_COPY.signOut}</Text>
          <Text class="text-base text-muted-foreground">›</Text>
        </View>
      </View>
    );
  }

  function meLoadState() {
    const profile = me();
    return (
      <>
        <If when={meLoading() && profile === null}>
          <Text testID="me-loading" class="text-base text-muted-foreground">
            {ME_COPY.loading}
          </Text>
        </If>
        <If when={meError() !== null && profile === null}>
          <View
            testID="me-error"
            class="gap-2 rounded-(--radius-field) border border-destructive bg-card p-4"
          >
            <Text class="text-base text-destructive">{meError() ?? ""}</Text>
            <View
              testID="me-retry"
              role="button"
              onPress={() => {
                void loadMe();
              }}
              class="min-h-11 self-start items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-4 py-2 active:bg-(--amber-soft)"
            >
              <Text class="text-sm font-semibold text-(--ink-2)">{ME_COPY.retry}</Text>
            </View>
          </View>
        </If>
      </>
    );
  }

  function meContent() {
    const profile = me();
    if (narrow()) {
      return (
        <View testID="me-content" class="w-full gap-4">
          {meIdentityCard()}
          {meLoadState()}
          <If when={profile !== null}>{meAccountCard()}</If>
          <If when={profileError() !== null && !profileEditing()}>
            <Text testID="sign-out-error" class="text-sm text-destructive">
              {profileError() ?? ""}
            </Text>
          </If>
        </View>
      );
    }
    return (
      <View testID="me-content" class="w-full max-w-[820px] flex-row items-start gap-5 self-center">
        <View class="w-[264px] flex-none">{meIdentityCard()}</View>
        <View class="min-w-0 flex-1 gap-4">
          {meLoadState()}
          <If when={profile !== null}>{meAccountCard()}</If>
          <If when={profileError() !== null && !profileEditing()}>
            <Text testID="sign-out-error" class="text-sm text-destructive">
              {profileError() ?? ""}
            </Text>
          </If>
        </View>
      </View>
    );
  }

  function profileFormFields() {
    const avatarBusy = profileSaving() || profileAvatarPicking();
    return (
      <View class="gap-[18px]">
        <View testID="profile-avatar-editor" class="flex-row items-center gap-4">
          <UserAvatar
            testID="profile-avatar-preview"
            userId={me()?.user_id ?? session()?.id ?? null}
            avatarUrl={profileAvatarPreview()}
            name={accountNickname()}
            initial={accountInitial()}
            sizeClass="h-[72px] w-[72px]"
            textClass="text-2xl font-bold text-primary-foreground"
            tone="self"
          />
          <View class="min-w-0 flex-1 gap-0.5">
            <Text class="text-[13px] font-semibold text-(--ink-2)">{ME_COPY.avatarLabel}</Text>
            <View class="flex-row flex-wrap items-center gap-x-4">
              <View
                testID="profile-avatar-change"
                role="button"
                accessibilityState={{ disabled: avatarBusy }}
                onPress={() => {
                  if (!avatarBusy) void pickProfileAvatar();
                }}
                class="min-h-11 items-center justify-center"
              >
                <Text
                  class={
                    avatarBusy
                      ? "text-sm font-semibold text-muted-foreground"
                      : "text-sm font-semibold text-(--amber-ink) active:text-(--amber-deep)"
                  }
                >
                  {profileAvatarPicking() ? ME_COPY.avatarPicking : ME_COPY.avatarChange}
                </Text>
              </View>
              <View
                testID="profile-avatar-random"
                role="button"
                accessibilityState={{ disabled: avatarBusy }}
                onPress={() => {
                  if (!avatarBusy) rollProfileAvatar();
                }}
                class="min-h-11 items-center justify-center"
              >
                <Text
                  class={
                    avatarBusy
                      ? "text-sm font-semibold text-muted-foreground"
                      : "text-sm font-semibold text-(--amber-ink) active:text-(--amber-deep)"
                  }
                >
                  {profileAvatarGeneratedSeed() !== null
                    ? ME_COPY.avatarReroll
                    : ME_COPY.avatarRandom}
                </Text>
              </View>
            </View>
            <If when={profileAvatarResetVisible()}>
              <View
                testID="profile-avatar-reset"
                role="button"
                accessibilityState={{ disabled: avatarBusy }}
                onPress={() => {
                  if (!avatarBusy) resetProfileAvatar();
                }}
                class="min-h-9 items-center justify-center self-start"
              >
                <Text
                  class={
                    avatarBusy
                      ? "text-xs text-muted-foreground"
                      : "text-xs text-(--ink-2) underline underline-offset-2 active:text-(--amber-deep)"
                  }
                >
                  {ME_COPY.avatarReset}
                </Text>
              </View>
            </If>
            <Text class="text-xs leading-snug text-muted-foreground">{ME_COPY.avatarHint}</Text>
          </View>
        </View>
        <View class="gap-[7px]">
          <View class="flex-row items-baseline justify-between gap-3">
            <Text class="text-[13px] font-semibold text-(--ink-2)">{ME_COPY.nicknameLabel}</Text>
            <Text testID="profile-nickname-count" class="text-xs text-muted-foreground">
              {ME_COPY.nicknameCount(profileDraftNickname().length)}
            </Text>
          </View>
          <Input
            testID="profile-nickname"
            value={profileDraftNickname()}
            onChange={(e) => profileDraftNickname.set(e.value)}
            placeholder={ME_COPY.nicknamePlaceholder}
            class="h-[46px] w-full rounded-(--radius-field) border border-(--input) bg-card px-3 text-base text-foreground placeholder:text-muted-foreground focus:border-(--ring) focus:ring-2 focus:ring-(--ring)"
          />
        </View>
        <View class="gap-[7px]">
          <View class="flex-row items-baseline justify-between gap-3">
            <Text class="text-[13px] font-semibold text-(--ink-2)">{ME_COPY.bioLabel}</Text>
            <Text testID="profile-bio-count" class="text-xs text-muted-foreground">
              {ME_COPY.bioCount(profileDraftBio().length)}
            </Text>
          </View>
          <Input
            testID="profile-bio"
            value={profileDraftBio()}
            onChange={(e) => profileDraftBio.set(e.value)}
            placeholder={ME_COPY.bioPlaceholder}
            multiline={true}
            class="h-[104px] w-full rounded-(--radius-field) border border-(--input) bg-card px-3 py-2 text-base text-foreground placeholder:text-muted-foreground focus:border-(--ring) focus:ring-2 focus:ring-(--ring)"
          />
        </View>
        <If when={profileError() !== null}>
          <Text testID="profile-error" class="text-sm text-destructive">
            {profileError() ?? ""}
          </Text>
        </If>
      </View>
    );
  }

  function profileEditPage() {
    return (
      <View testID="profile-edit-page" class="flex-1 bg-background">
        <View
          testID="profile-edit-topbar"
          class="h-14 flex-row items-center border-b border-border bg-(--bg-soft) px-3"
        >
          <View class="flex flex-1 flex-row items-center">
            <View
              testID="profile-edit-cancel"
              role="button"
              accessibilityState={{ disabled: profileSaving() || profileAvatarPicking() }}
              onPress={requestCloseProfileEdit}
              class="min-h-11 items-center justify-center px-2.5 active:opacity-70"
            >
              <Text class="text-base font-medium text-(--ink-2)">{ME_COPY.cancel}</Text>
            </View>
          </View>
          <Text
            testID="profile-edit-title"
            role="header"
            accessibilityLevel={1}
            class="text-base font-bold text-foreground"
          >
            {ME_COPY.editPageTitle}
          </Text>
          <View class="flex-1 flex-row items-center justify-end">
            <View
              testID="profile-edit-save"
              role="button"
              accessibilityState={{ disabled: profileSaveDisabled() }}
              onPress={() => {
                if (!profileSaveDisabled()) void saveProfile();
              }}
              class={
                profileSaveDisabled()
                  ? "min-h-9 items-center justify-center rounded-(--radius-chip) bg-(--amber-soft) px-4 py-2"
                  : "min-h-9 items-center justify-center rounded-(--radius-chip) bg-primary px-4 py-2 shadow-amber active:bg-(--amber-deep)"
              }
            >
              <Text
                class={
                  profileSaveDisabled()
                    ? "text-sm font-bold text-(--muted-foreground)"
                    : "text-sm font-bold text-primary-foreground"
                }
              >
                {profileSaving() ? ME_COPY.saving : ME_COPY.save}
              </Text>
            </View>
          </View>
        </View>
        <Scroll testID="profile-edit-scroll" class="flex-1" contentClass="p-5">
          <View class="w-full gap-3">
            <View
              testID="profile-form"
              class="rounded-(--radius-card) border border-border bg-card p-4 shadow-card"
            >
              {profileFormFields()}
            </View>
            <Text class="px-1 text-xs leading-normal text-muted-foreground">
              {ME_COPY.formNote}
            </Text>
          </View>
        </Scroll>
      </View>
    );
  }

  function profileEditDialog() {
    return (
      <Dialog
        testID="profile-edit-dialog"
        open={true}
        role="dialog"
        accessibilityLabel={ME_COPY.editEntry}
        onOpenChange={(event) => {
          if (!event.open) requestCloseProfileEdit();
        }}
        class="mx-auto my-auto w-full max-w-[440px] gap-[18px] rounded-(--radius-panel) bg-card p-6 shadow-panel"
        backdropClass="bg-(--overlay)"
      >
        {dialogSnow()}
        <View class="flex-row items-center justify-between gap-3">
          <Text
            testID="profile-edit-title"
            role="header"
            accessibilityLevel={1}
            class="text-lg font-extrabold tracking-tight text-foreground"
          >
            {ME_COPY.editPageTitle}
          </Text>
          <View
            testID="profile-edit-close"
            role="button"
            accessibilityLabel={ME_COPY.close}
            onPress={requestCloseProfileEdit}
            class="h-11 w-11 items-center justify-center rounded-full active:bg-(--amber-soft)"
          >
            <CloseIcon />
          </View>
        </View>
        <View testID="profile-form" class="gap-[18px]">
          {profileFormFields()}
        </View>
        <View class="flex-row justify-end gap-2.5">
          <View
            testID="profile-edit-cancel"
            role="button"
            accessibilityState={{ disabled: profileSaving() || profileAvatarPicking() }}
            onPress={requestCloseProfileEdit}
            class="min-h-11 items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-2.5 active:bg-(--amber-soft)"
          >
            <Text class="text-[15px] font-semibold text-(--ink-2)">{ME_COPY.cancel}</Text>
          </View>
          <View
            testID="profile-edit-save"
            role="button"
            accessibilityState={{ disabled: profileSaveDisabled() }}
            onPress={() => {
              if (!profileSaveDisabled()) void saveProfile();
            }}
            class={
              profileSaveDisabled()
                ? "min-h-11 items-center justify-center rounded-(--radius-chip) bg-(--amber-soft) px-6 py-2.5"
                : "min-h-11 items-center justify-center rounded-(--radius-chip) bg-primary px-6 py-2.5 shadow-amber active:bg-(--amber-deep)"
            }
          >
            <Text
              class={
                profileSaveDisabled()
                  ? "text-[15px] font-bold text-(--muted-foreground)"
                  : "text-[15px] font-bold text-primary-foreground"
              }
            >
              {profileSaving() ? ME_COPY.saving : ME_COPY.save}
            </Text>
          </View>
        </View>
      </Dialog>
    );
  }

  function protectedContent(kind: "trips" | "messages" | "me", heading?: string) {
    if (session() === null) {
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
    if (kind === "messages") return messagesListContent();
    if (kind === "trips") return tripsContent();
    return meContent();
  }

  // `fill` tabs split the row evenly (narrow bottom nav); non-fill tabs keep
  // their natural width inside the wide top bar.
  function renderTabItems(fill: boolean) {
    return (
      <Each of={TABS} key={(entry) => entry.key}>
        {(entry) => {
          const tab = entry();
          return (
            <View
              testID={`nav-${tab.key}`}
              role="tab"
              accessibilityState={{ selected: selectedTab() === tab.key }}
              onPress={() => pressTab(tab.key)}
              class={
                fill
                  ? selectedTab() === tab.key
                    ? "min-h-11 flex-1 items-center justify-center rounded-(--radius-chip) bg-primary px-2 py-2"
                    : "min-h-11 flex-1 items-center justify-center rounded-(--radius-chip) px-2 py-2 active:bg-(--amber-soft)"
                  : selectedTab() === tab.key
                    ? "min-h-11 flex-row items-center justify-center gap-1 rounded-(--radius-chip) bg-primary px-4 py-2.5"
                    : "min-h-11 flex-row items-center justify-center gap-1 rounded-(--radius-chip) px-4 py-2.5 active:bg-(--amber-soft)"
              }
            >
              <Text
                class={
                  selectedTab() === tab.key
                    ? "text-sm font-bold text-primary-foreground"
                    : fill
                      ? "text-sm text-muted-foreground"
                      : "text-sm text-(--ink-2)"
                }
              >
                {tab.label}
              </Text>
              <If when={tab.key === "messages" && unread().total > 0}>
                <View
                  testID="nav-messages-badge"
                  class="min-w-5 items-center justify-center rounded-full bg-destructive px-1.5 py-0.5"
                >
                  <Text class="text-xs font-semibold text-destructive-foreground">
                    {unread().total > 99 ? "99+" : String(unread().total)}
                  </Text>
                </View>
              </If>
            </View>
          );
        }}
      </Each>
    );
  }

  function wideSplitRoute(): boolean {
    const cur = route();
    if (narrow()) return false;
    if (cur.name === "discover" || cur.name === "places") return true;
    if ((cur.name === "messages" || cur.name === "conversation") && session() !== null) return true;
    if ((cur.name === "notices" || cur.name === "notice") && session() !== null) return true;
    return false;
  }

  function pageContent() {
    const cur = route();
    if (cur.name === "discover") {
      if (!narrow()) {
        return (
          <View testID="discover-split" class="flex-1 flex-row">
            <View
              testID="discover-list-pane"
              class="w-[380px] border-r border-border"
              style={{ position: "relative" }}
            >
              {snowCap("festive-snow-cap-discover-list", 8, 2)}
              <Scroll testID="discover-list-scroll" class="flex-1" contentClass="p-5">
                <View class="w-full gap-4">{discoverListContent()}</View>
              </Scroll>
            </View>
            <View testID="discover-detail-pane" class="flex-1" style={{ position: "relative" }}>
              {snowCap("festive-snow-cap-discover-detail", 8, 2)}
              <Scroll testID="discover-detail-scroll" class="flex-1" contentClass="p-5">
                <View class="w-full max-w-[560px] self-center gap-4">
                  <If when={selectedActivityId() === null}>
                    <View
                      testID="discover-guide"
                      class="gap-2 rounded-(--radius-card) border border-border bg-card p-5 shadow-card"
                    >
                      <Text class="text-lg font-bold text-foreground">
                        {ACTION_COPY.discoverGuideTitle}
                      </Text>
                      <Text class="text-sm text-muted-foreground">
                        {ACTION_COPY.discoverGuideBody}
                      </Text>
                    </View>
                  </If>
                  <If when={selectedActivityId() !== null}>
                    <View class="gap-4">{activityDetailContent()}</View>
                  </If>
                </View>
              </Scroll>
            </View>
          </View>
        );
      }
      return (
        <Scroll testID="discover-scroll" class="flex-1" contentClass="p-5">
          <View class="w-full max-w-[640px] self-center gap-4">{discoverListContent()}</View>
        </Scroll>
      );
    }
    if (cur.name === "places") {
      if (!narrow()) {
        return (
          <View testID="places-split" class="flex-1 flex-row">
            <View
              testID="places-list-pane"
              class="w-[380px] border-r border-border"
              style={{ position: "relative" }}
            >
              {snowCap("festive-snow-cap-places-list", 8, 2)}
              <Scroll testID="places-list-scroll" class="flex-1" contentClass="p-5">
                <View class="w-full gap-4">{placesListContent()}</View>
              </Scroll>
            </View>
            <View testID="places-detail-pane" class="flex-1" style={{ position: "relative" }}>
              {snowCap("festive-snow-cap-places-detail", 8, 2)}
              <Scroll testID="places-detail-scroll" class="flex-1" contentClass="p-5">
                <View class="w-full max-w-[560px] self-center gap-4">
                  <If when={selectedPlaceId() === null}>
                    <View
                      testID="places-guide"
                      class="gap-2 rounded-(--radius-card) border border-border bg-card p-5 shadow-card"
                    >
                      <Text class="text-lg font-bold text-foreground">
                        {ACTION_COPY.placesGuideTitle}
                      </Text>
                      <Text class="text-sm text-muted-foreground">
                        {ACTION_COPY.placesGuideBody}
                      </Text>
                    </View>
                  </If>
                  <If when={selectedPlaceId() !== null}>
                    <View class="gap-4">{placeDetailContent()}</View>
                  </If>
                </View>
              </Scroll>
            </View>
          </View>
        );
      }
      return (
        <Scroll testID="places-scroll" class="flex-1" contentClass="p-5">
          <View class="w-full max-w-[640px] self-center gap-4">{placesListContent()}</View>
        </Scroll>
      );
    }
    if (cur.name === "place") {
      return (
        <Scroll testID="place-scroll" class="flex-1" contentClass="p-5">
          <View class="w-full max-w-[560px] self-center gap-4">{placeDetailContent()}</View>
        </Scroll>
      );
    }
    if (cur.name === "activity") {
      return (
        <Scroll testID="activity-scroll" class="flex-1" contentClass="p-5">
          <View class="w-full max-w-[560px] self-center gap-4">{activityDetailContent()}</View>
        </Scroll>
      );
    }
    if (cur.name === "publish") {
      return (
        <Scroll testID="publish-scroll" class="flex-1" contentClass="p-5">
          <View class="w-full max-w-[560px] self-center gap-4">{publishContent()}</View>
        </Scroll>
      );
    }
    if (cur.name === "activity_edit") {
      return (
        <Scroll testID="edit-scroll" class="flex-1" contentClass="p-5">
          <View class="w-full max-w-[560px] self-center gap-4">{editContent()}</View>
        </Scroll>
      );
    }
    if (cur.name === "messages" || cur.name === "conversation") {
      if (session() === null) {
        return (
          <Scroll testID="messages-scroll" class="flex-1" contentClass="p-5">
            <View class="w-full max-w-[560px] self-center gap-4">
              {protectedContent("messages")}
            </View>
          </Scroll>
        );
      }
      if (!narrow()) {
        return (
          <View testID="messages-split" class="flex-1 flex-row">
            <View
              testID="messages-list-pane"
              class="w-[380px] border-r border-border"
              style={{ position: "relative" }}
            >
              {snowCap("festive-snow-cap-messages-list", 8, 2)}
              <Scroll testID="messages-list-scroll" class="flex-1" contentClass="p-5">
                <View class="w-full gap-4">{messagesListContent()}</View>
              </Scroll>
            </View>
            <View testID="messages-detail-pane" class="flex-1" style={{ position: "relative" }}>
              {snowCap("festive-snow-cap-messages-detail", 8, 2)}
              <Scroll testID="conversation-wide-scroll" class="flex-1" contentClass="p-5">
                <View class="w-full max-w-[560px] self-center gap-4">
                  <If when={cur.name !== "conversation"}>{messagesGuideContent()}</If>
                  <If when={cur.name === "conversation"}>{conversationContent()}</If>
                </View>
              </Scroll>
            </View>
          </View>
        );
      }
      if (cur.name === "conversation") {
        return (
          <Scroll testID="conversation-scroll" class="flex-1" contentClass="p-5">
            <View class="w-full max-w-[560px] self-center gap-4">{conversationContent()}</View>
          </Scroll>
        );
      }
      return (
        <Scroll testID="messages-scroll" class="flex-1" contentClass="p-5">
          <View class="w-full max-w-[560px] self-center gap-4">{messagesListContent()}</View>
        </Scroll>
      );
    }
    if (cur.name === "notices" || cur.name === "notice") {
      if (session() === null) {
        return (
          <Scroll testID="notices-scroll" class="flex-1" contentClass="p-5">
            <View class="w-full max-w-[560px] self-center gap-4">
              {protectedContent("messages", "正式通知")}
            </View>
          </Scroll>
        );
      }
      if (!narrow()) {
        return (
          <View testID="notices-split" class="flex-1 flex-row">
            <View
              testID="messages-list-pane"
              class="w-[380px] border-r border-border"
              style={{ position: "relative" }}
            >
              {snowCap("festive-snow-cap-messages-list", 8, 2)}
              <Scroll testID="messages-list-scroll" class="flex-1" contentClass="p-5">
                <View class="w-full gap-4">{messagesListContent()}</View>
              </Scroll>
            </View>
            <View testID="notices-detail-pane" class="flex-1" style={{ position: "relative" }}>
              {snowCap("festive-snow-cap-notices-detail", 8, 2)}
              <Scroll
                testID={cur.name === "notice" ? "notice-wide-scroll" : "notices-wide-scroll"}
                class="flex-1"
                contentClass="p-5"
              >
                <View class="w-full max-w-[560px] self-center gap-4">
                  <If when={cur.name === "notices"}>{noticesListContent()}</If>
                  <If when={cur.name === "notice"}>{noticeDetailContent()}</If>
                </View>
              </Scroll>
            </View>
          </View>
        );
      }
      if (cur.name === "notice") {
        return (
          <Scroll testID="notice-scroll" class="flex-1" contentClass="p-5">
            <View class="w-full max-w-[560px] self-center gap-4">{noticeDetailContent()}</View>
          </Scroll>
        );
      }
      return (
        <Scroll testID="notices-scroll" class="flex-1" contentClass="p-5">
          <View class="w-full max-w-[560px] self-center gap-4">{noticesListContent()}</View>
        </Scroll>
      );
    }
    if (cur.name === "ask_host") {
      if (session() === null) {
        return (
          <Scroll testID="ask-host-scroll" class="flex-1" contentClass="p-5">
            <View class="w-full max-w-[560px] self-center gap-4">
              {protectedContent("messages", "问发起人")}
            </View>
          </Scroll>
        );
      }
      return (
        <Scroll testID="ask-host-scroll" class="flex-1" contentClass="p-5">
          <View class="w-full max-w-[560px] self-center gap-4">{askHostContent()}</View>
        </Scroll>
      );
    }
    if (cur.name === "trips") {
      return (
        <Scroll testID="trips-scroll" class="flex-1" contentClass="p-5">
          <View class="w-full max-w-[560px] self-center gap-4">{protectedContent("trips")}</View>
        </Scroll>
      );
    }
    if (cur.name === "appearance") {
      if (session() === null) {
        return (
          <Scroll testID="appearance-scroll" class="flex-1" contentClass="p-5">
            <View class="w-full max-w-[560px] self-center gap-4">{protectedContent("me")}</View>
          </Scroll>
        );
      }
      return (
        <Scroll testID="appearance-scroll" class="flex-1" contentClass="p-5">
          <AppearancePage
            campaign={appearanceResolved().campaign}
            festiveOn={appearancePref().festive_decorations}
            theme={appearancePref().theme}
            mode={appearancePref().mode}
            syncError={appearanceSyncError()}
            onBack={() => goBack({ name: "me" })}
            onToggleFestive={setFestiveDecorations}
            onSelectTheme={setThemePreference}
            onSelectMode={setModePreference}
          />
        </Scroll>
      );
    }
    if (cur.name === "me") {
      if (session() === null) {
        return (
          <Scroll testID="me-scroll" class="flex-1" contentClass="p-5">
            <View class="w-full max-w-[560px] self-center gap-4">{protectedContent("me")}</View>
          </Scroll>
        );
      }
      return (
        <Scroll testID="me-scroll" class="flex-1" contentClass="p-5">
          {meContent()}
        </Scroll>
      );
    }
    return (
      <Scroll class="flex-1" contentClass="p-5">
        <View class="w-full max-w-[560px] self-center gap-4">
          <Text class="text-base text-muted-foreground">页面不可用</Text>
        </View>
      </Scroll>
    );
  }

  function renderLogin() {
    const cur = route();
    const oauthQuery = cur.name === "login" && runtime === null ? cur.oauthQuery : null;
    const next = cur.name === "login" ? cur.next : "/";
    const targetRoute = oauthQuery === null ? parseRoute(next) : null;
    const targetActivity = targetRoute !== null && targetRoute.name === "activity";
    const summary = loginSummary();
    const isOAuth = oauthQuery !== null;
    return (
      <View testID="login-page" class="w-full max-w-[420px] self-center flex-1 gap-4 p-5">
        <View
          class="gap-4 rounded-(--radius-panel) border border-border bg-card p-6 shadow-card"
          style={{ position: "relative" }}
        >
          {snowCap("festive-snow-cap-login", 11, 3)}
          <View class="flex-row items-center gap-2">
            <BrandMark size={28} hat={hasDecoration("santa_hat")} />
            <Text class="text-base font-extrabold tracking-tight text-foreground">GoMate</Text>
            <If when={hasDecoration("tree")}>
              <View class="flex-1" />
              <ChristmasTree testID="festive-tree" size={32} />
            </If>
          </View>

          <If when={isOAuth}>
            <View class="gap-3">
              <Text
                testID="login-title"
                role="header"
                accessibilityLevel={1}
                class="text-2xl font-extrabold tracking-tight text-foreground"
              >
                {loginMode() === "sign-up" ? "注册 GoMate" : "登录 GoMate"}
              </Text>
              <Text class="text-sm text-muted-foreground">{CONSENT_COPY.loginSubtitleOAuth}</Text>
              <Input
                testID="email"
                value={email()}
                onChange={(e) => email.set(e.value)}
                placeholder="邮箱"
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="email"
                class="h-11 w-full rounded-(--radius-field) border border-(--input) bg-card px-3 text-base text-foreground placeholder:text-muted-foreground focus:border-(--ring) focus:ring-2 focus:ring-(--ring)"
              />
              <Input
                testID="password"
                value={password()}
                onChange={(e) => password.set(e.value)}
                placeholder="密码"
                masked={true}
                autoComplete={loginMode() === "sign-up" ? "new-password" : "current-password"}
                onSubmit={() => {
                  void submitLogin();
                }}
                class="h-11 w-full rounded-(--radius-field) border border-(--input) bg-card px-3 text-base text-foreground placeholder:text-muted-foreground focus:border-(--ring) focus:ring-2 focus:ring-(--ring)"
              />
              <If when={loginError() !== null}>
                <Text testID="login-error" class="text-base text-destructive">
                  {loginError() ?? ""}
                </Text>
              </If>
              <View
                testID="sign-in"
                role="button"
                accessibilityState={{ disabled: loginBusy() }}
                onPress={() => {
                  void submitLogin();
                }}
                class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) bg-primary px-5 py-3 shadow-amber active:bg-(--amber-deep)"
              >
                <Text class="text-base font-bold text-primary-foreground">
                  {loginBusy()
                    ? loginMode() === "sign-up"
                      ? "注册中…"
                      : "登录中…"
                    : loginMode() === "sign-up"
                      ? "注册"
                      : "登录"}
                </Text>
              </View>
              <View
                testID="toggle-auth-mode"
                role="button"
                onPress={() => {
                  loginError.set(null);
                  loginMode.set(loginMode() === "sign-in" ? "sign-up" : "sign-in");
                }}
                class="self-start py-2"
              >
                <Text class="text-sm font-semibold text-(--amber-ink) underline underline-offset-2">
                  {loginMode() === "sign-in" ? "还没有账号？注册" : "已有账号？登录"}
                </Text>
              </View>
              <Text testID="login-oauth-footer" class="text-sm text-muted-foreground">
                {CONSENT_COPY.loginFooter}
              </Text>
            </View>
          </If>

          <If when={!isOAuth}>
            <View class="gap-3">
              <Text class="text-xs font-semibold tracking-wide text-(--amber-ink)">
                {targetActivity ? "会话 / 保留原活动" : "登录 / 注册"}
              </Text>
              <Text
                testID="login-title"
                role="header"
                accessibilityLevel={1}
                class="text-2xl font-extrabold tracking-tight text-foreground"
              >
                {loginMode() === "sign-up"
                  ? targetActivity
                    ? "注册后，回到这场活动"
                    : "注册 GoMate"
                  : targetActivity
                    ? "登录后，回到这场活动"
                    : "登录 GoMate"}
              </Text>
              <If when={targetActivity && summary !== null}>
                <View
                  testID="login-activity-summary"
                  class="gap-1 rounded-(--radius-field) bg-muted p-4"
                >
                  <Text testID="login-activity-title" class="text-base font-bold text-foreground">
                    {summary?.title ?? ""}
                  </Text>
                  <Text class="text-sm text-muted-foreground">
                    {`${activityListTime(summary?.starts_at ?? "", summary?.timezone ?? "Asia/Shanghai")} · ${cityName()}`}
                  </Text>
                </View>
              </If>
              <Text class="text-sm text-muted-foreground">
                {targetActivity ? ACTION_COPY.loginReturnSubtitle : ACTION_COPY.loginPlainSubtitle}
              </Text>
              <Input
                testID="email"
                value={email()}
                onChange={(e) => email.set(e.value)}
                placeholder="邮箱"
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="email"
                class="h-11 w-full rounded-(--radius-field) border border-(--input) bg-card px-3 text-base text-foreground placeholder:text-muted-foreground focus:border-(--ring) focus:ring-2 focus:ring-(--ring)"
              />
              <Input
                testID="password"
                value={password()}
                onChange={(e) => password.set(e.value)}
                placeholder="密码"
                masked={true}
                autoComplete={loginMode() === "sign-up" ? "new-password" : "current-password"}
                onSubmit={() => {
                  void submitLogin();
                }}
                class="h-11 w-full rounded-(--radius-field) border border-(--input) bg-card px-3 text-base text-foreground placeholder:text-muted-foreground focus:border-(--ring) focus:ring-2 focus:ring-(--ring)"
              />
              <If when={loginError() !== null}>
                <Text testID="login-error" class="text-base text-destructive">
                  {loginError() ?? ""}
                </Text>
              </If>
              <View
                testID="sign-in"
                role="button"
                accessibilityState={{ disabled: loginBusy() }}
                onPress={() => {
                  void submitLogin();
                }}
                class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) bg-primary px-5 py-3 shadow-amber active:bg-(--amber-deep)"
              >
                <Text class="text-base font-bold text-primary-foreground">
                  {loginBusy()
                    ? loginMode() === "sign-up"
                      ? "注册中…"
                      : "登录中…"
                    : loginMode() === "sign-up"
                      ? "注册"
                      : targetActivity
                        ? ACTION_COPY.loginContinue
                        : "登录"}
                </Text>
              </View>
              <View
                testID="toggle-auth-mode"
                role="button"
                onPress={() => {
                  loginError.set(null);
                  loginMode.set(loginMode() === "sign-in" ? "sign-up" : "sign-in");
                }}
                class="self-start py-2"
              >
                <Text class="text-sm font-semibold text-(--amber-ink) underline underline-offset-2">
                  {loginMode() === "sign-in" ? "还没有账号？注册" : "已有账号？登录"}
                </Text>
              </View>
              <View
                testID="back-to-activity"
                role="button"
                onPress={() => navigate(loginBackTarget(next))}
                class="px-2 py-2"
              >
                <Text class="text-sm text-muted-foreground underline">
                  {targetActivity ? ACTION_COPY.loginCancelBack : ACTION_COPY.loginBack}
                </Text>
              </View>
            </View>
          </If>
        </View>
      </View>
    );
  }

  function renderPhase2Dialogs() {
    const conv = conversation();
    return (
      <View>
        <If when={announcementEditorOpen() && !withdrawDialogOpen()}>
          <Dialog
            testID="announcement-editor-dialog"
            open={true}
            role="dialog"
            accessibilityLabel={PHASE2_COPY.announcementEditorTitle}
            onOpenChange={(event) => {
              if (!event.open) closeAnnouncementEditor();
            }}
            class="mx-auto my-auto w-full max-w-[420px] gap-4 rounded-(--radius-panel) bg-card p-6 shadow-panel"
            backdropClass="bg-(--overlay)"
          >
            {dialogSnow()}
            <Text class="text-xs text-muted-foreground">
              {PHASE2_COPY.announcementEditorEyebrow}
            </Text>
            <Text
              testID="announcement-editor-title"
              role="header"
              accessibilityLevel={1}
              class="text-xl font-extrabold tracking-tight text-foreground"
            >
              {PHASE2_COPY.announcementEditorTitle}
            </Text>
            <View class="gap-1">
              <Text class="text-sm font-semibold text-(--ink-2)">
                {PHASE2_COPY.announcementFieldLabel}
              </Text>
              <Input
                testID="announcement-input"
                value={announcementDraft()}
                onChange={(e) => {
                  announcementDraft.set(e.value);
                  if (announcementError() !== null) announcementError.set(null);
                }}
                placeholder={PHASE2_COPY.announcementPlaceholder}
                multiline={true}
                class="min-h-28 w-full rounded-(--radius-field) border border-(--input) bg-card px-3 py-2 text-base text-foreground placeholder:text-muted-foreground focus:border-(--ring) focus:ring-2 focus:ring-(--ring)"
              />
            </View>
            <Text class="text-xs text-muted-foreground">{PHASE2_COPY.announcementHint}</Text>
            <If when={announcementError() !== null}>
              <Text testID="announcement-error" class="text-sm text-destructive">
                {announcementError() ?? ""}
              </Text>
            </If>
            <View class="gap-2">
              <View
                testID="announcement-update"
                role="button"
                accessibilityState={{ disabled: announcementBusy() }}
                onPress={() => {
                  void saveAnnouncement();
                }}
                class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) bg-primary px-5 py-3 shadow-amber active:bg-(--amber-deep)"
              >
                <Text class="text-base font-bold text-primary-foreground">
                  {PHASE2_COPY.announcementUpdate}
                </Text>
              </View>
              <If when={conv?.announcement !== null && conv?.announcement !== undefined}>
                <View
                  testID="announcement-withdraw"
                  role="button"
                  accessibilityState={{ disabled: announcementBusy() }}
                  onPress={askWithdrawAnnouncement}
                  class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-destructive bg-card px-5 py-3 active:bg-(--pink)"
                >
                  <Text class="text-base font-semibold text-destructive">
                    {PHASE2_COPY.announcementWithdraw}
                  </Text>
                </View>
              </If>
              <View
                testID="announcement-editor-cancel"
                role="button"
                accessibilityState={{ disabled: announcementBusy() }}
                onPress={closeAnnouncementEditor}
                class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
              >
                <Text class="text-base font-semibold text-(--ink-2)">取消</Text>
              </View>
            </View>
          </Dialog>
        </If>

        <If when={withdrawDialogOpen()}>
          <Dialog
            testID="withdraw-dialog"
            open={true}
            role="dialog"
            accessibilityLabel={PHASE2_COPY.announcementWithdrawTitle}
            onOpenChange={(event) => {
              if (!event.open && !announcementBusy()) withdrawDialogOpen.set(false);
            }}
            class="mx-auto my-auto w-full max-w-[420px] gap-4 rounded-(--radius-panel) bg-card p-6 shadow-panel"
            backdropClass="bg-(--overlay)"
          >
            {dialogSnow()}
            <Text
              testID="withdraw-dialog-title"
              role="header"
              accessibilityLevel={1}
              class="text-xl font-extrabold tracking-tight text-foreground"
            >
              {PHASE2_COPY.announcementWithdrawTitle}
            </Text>
            <Text class="text-sm text-muted-foreground">
              {PHASE2_COPY.announcementWithdrawBody}
            </Text>
            <If when={announcementError() !== null}>
              <Text testID="announcement-error" class="text-sm text-destructive">
                {announcementError() ?? ""}
              </Text>
            </If>
            <View class="gap-2">
              <View
                testID="withdraw-confirm"
                role="button"
                accessibilityState={{ disabled: announcementBusy() }}
                onPress={() => {
                  void confirmWithdrawAnnouncement();
                }}
                class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) bg-destructive px-5 py-3 shadow-card"
              >
                <Text class="text-base font-bold text-destructive-foreground">
                  {PHASE2_COPY.announcementWithdrawConfirm}
                </Text>
              </View>
              <View
                testID="withdraw-cancel"
                role="button"
                accessibilityState={{ disabled: announcementBusy() }}
                onPress={() => {
                  if (!announcementBusy()) withdrawDialogOpen.set(false);
                }}
                class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
              >
                <Text class="text-base font-semibold text-(--ink-2)">
                  {PHASE2_COPY.announcementWithdrawCancel}
                </Text>
              </View>
            </View>
          </Dialog>
        </If>
      </View>
    );
  }

  function renderDialogs() {
    return (
      <View>
        <If when={tagSheetOpen()}>{tagSheetDialog()}</If>
        <If when={placesTagSheetOpen()}>{placesTagSheetDialog()}</If>
        <If when={profileEditing() && !narrow()}>{profileEditDialog()}</If>
        <If when={cityDialogOpen()}>
          <Dialog
            testID="city-dialog"
            open={true}
            role="dialog"
            accessibilityLabel={ACTION_COPY.cityTitle}
            onOpenChange={(event) => {
              if (!event.open) cityDialogOpen.set(false);
            }}
            class="mx-auto my-auto w-full max-w-[420px] gap-4 rounded-(--radius-panel) bg-card p-6 shadow-panel"
            backdropClass="bg-(--overlay)"
          >
            {dialogSnow()}
            <Text
              testID="city-dialog-title"
              role="header"
              accessibilityLevel={1}
              class="text-xl font-extrabold tracking-tight text-foreground"
            >
              {ACTION_COPY.cityTitle}
            </Text>
            <Text class="text-sm text-muted-foreground">{ACTION_COPY.citySubtitle}</Text>
            <If when={citiesError() !== null}>
              <Text testID="city-error" class="text-sm text-destructive">
                {citiesError() ?? ""}
              </Text>
            </If>
            <If when={!citiesLoaded() && citiesError() === null}>
              <Text class="text-sm text-muted-foreground">加载中…</Text>
            </If>
            <View role="list" class="gap-2">
              <Each of={cities()} key={(entry) => entry.id}>
                {(entry) => {
                  const city = entry();
                  return (
                    <View
                      testID={`city-option-${city.id}`}
                      role="button"
                      accessibilityState={{ selected: cityDraft() === city.id }}
                      onPress={() => cityDraft.set(city.id)}
                      class={
                        cityDraft() === city.id
                          ? "flex-row items-center justify-between rounded-(--radius-field) border border-(--amber-line) bg-(--amber-soft) px-4 py-3"
                          : "flex-row items-center justify-between rounded-(--radius-field) border border-transparent px-4 py-3"
                      }
                    >
                      <Text class="text-base text-foreground">{cityDisplayName(city.name)}</Text>
                      <If when={currentCityId() === city.id}>
                        <Text class="text-sm text-muted-foreground">{ACTION_COPY.cityCurrent}</Text>
                      </If>
                    </View>
                  );
                }}
              </Each>
            </View>
            <Text class="text-xs text-muted-foreground">{ACTION_COPY.cityNote}</Text>
            <View class="gap-2">
              <View
                testID="city-apply"
                role="button"
                accessibilityState={{ disabled: cityDraft() === null }}
                onPress={applyCity}
                class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) bg-primary px-5 py-3 shadow-amber active:bg-(--amber-deep)"
              >
                <Text class="text-base font-bold text-primary-foreground">
                  {ACTION_COPY.cityApply}
                </Text>
              </View>
              <View
                testID="city-cancel"
                role="button"
                onPress={() => cityDialogOpen.set(false)}
                class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
              >
                <Text class="text-base font-semibold text-(--ink-2)">取消</Text>
              </View>
            </View>
          </Dialog>
        </If>

        <If when={locationDialogOpen()}>
          <Dialog
            testID="location-dialog"
            open={true}
            role="dialog"
            accessibilityLabel={PUBLISH_COPY.locationDialogTitle}
            onOpenChange={(event) => {
              if (!event.open) locationDialogOpen.set(false);
            }}
            class="mx-auto my-auto w-full max-w-[420px] gap-4 rounded-(--radius-panel) bg-card p-6 shadow-panel"
            backdropClass="bg-(--overlay)"
          >
            {dialogSnow()}
            <Text
              testID="location-dialog-title"
              role="header"
              accessibilityLevel={1}
              class="text-xl font-extrabold tracking-tight text-foreground"
            >
              {PUBLISH_COPY.locationDialogTitle}
            </Text>
            <Text class="text-sm text-muted-foreground">{PUBLISH_COPY.locationDialogBody}</Text>
            <If when={publishLocationsLoading() && publishLocations().length === 0}>
              <Text class="text-sm text-muted-foreground">加载中…</Text>
            </If>
            <If when={publishLocationsError() !== null}>
              <Text testID="location-error" class="text-sm text-destructive">
                {publishLocationsError() ?? ""}
              </Text>
            </If>
            <If
              when={
                !publishLocationsLoading() &&
                publishLocationsError() === null &&
                publishLocations().length === 0
              }
            >
              <Text testID="location-empty" class="text-sm text-muted-foreground">
                {PUBLISH_COPY.locationEmpty}
              </Text>
            </If>
            <Scroll
              testID="location-options"
              class="w-full flex-none"
              contentClass="gap-2"
              style={{ maxHeight: 320 }}
            >
              <View role="list" class="gap-2">
                <Each of={publishLocations()} key={(entry) => entry.id}>
                  {(entry) => (
                    <View
                      testID={`location-option-${entry().id}`}
                      role="button"
                      accessibilityState={{ selected: locationDraft() === entry().id }}
                      onPress={() => locationDraft.set(entry().id)}
                      class={
                        locationDraft() === entry().id
                          ? "gap-0 rounded-(--radius-field) border border-(--amber-line) bg-(--amber-soft) px-4 py-3"
                          : "gap-0 rounded-(--radius-field) border border-transparent px-4 py-3"
                      }
                    >
                      <Text class="text-base text-foreground">{entry().name}</Text>
                      <Text class="text-xs text-muted-foreground">{entry().address}</Text>
                    </View>
                  )}
                </Each>
              </View>
            </Scroll>
            <View class="gap-2">
              <View
                testID="location-apply"
                role="button"
                accessibilityState={{ disabled: locationDraft() === null }}
                onPress={applyLocationPicker}
                class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) bg-primary px-5 py-3 shadow-amber active:bg-(--amber-deep)"
              >
                <Text class="text-base font-bold text-primary-foreground">
                  {PUBLISH_COPY.locationApply}
                </Text>
              </View>
              <View
                testID="location-cancel"
                role="button"
                onPress={() => locationDialogOpen.set(false)}
                class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
              >
                <Text class="text-base font-semibold text-(--ink-2)">取消</Text>
              </View>
            </View>
          </Dialog>
        </If>

        <If when={confirmDialog() !== null}>
          <Dialog
            testID="confirm-dialog"
            open={true}
            role="alertdialog"
            accessibilityLabel={confirmTitle()}
            onOpenChange={(event) => {
              if (!event.open) confirmDialog.set(null);
            }}
            class="mx-auto my-auto w-full max-w-[420px] gap-4 rounded-(--radius-panel) bg-card p-6 shadow-panel"
            backdropClass="bg-(--overlay)"
          >
            {dialogSnow()}
            <Text
              testID="confirm-title"
              role="header"
              accessibilityLevel={1}
              class="text-xl font-extrabold tracking-tight text-foreground"
            >
              {confirmTitle()}
            </Text>
            <Text testID="confirm-body" class="text-base text-muted-foreground">
              {confirmBody()}
            </Text>
            <View class="gap-2">
              <View
                testID="confirm-action"
                role="button"
                onPress={runConfirmDialog}
                class={
                  confirmDialog()?.kind === "leave" ||
                  confirmDialog()?.kind === "cancel" ||
                  confirmDialog()?.kind === "remove" ||
                  confirmDialog()?.kind === "signout" ||
                  confirmDialog()?.kind === "signout_unsent" ||
                  confirmDialog()?.kind === "discard_profile"
                    ? "min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-destructive bg-card px-5 py-3 active:bg-(--pink)"
                    : "min-h-11 w-full items-center justify-center rounded-(--radius-chip) bg-primary px-5 py-3 shadow-amber active:bg-(--amber-deep)"
                }
              >
                <Text
                  class={
                    confirmDialog()?.kind === "leave" ||
                    confirmDialog()?.kind === "cancel" ||
                    confirmDialog()?.kind === "remove" ||
                    confirmDialog()?.kind === "signout" ||
                    confirmDialog()?.kind === "signout_unsent" ||
                    confirmDialog()?.kind === "discard_profile"
                      ? "text-base font-semibold text-destructive"
                      : "text-base font-bold text-primary-foreground"
                  }
                >
                  {confirmActionLabel()}
                </Text>
              </View>
              <View
                testID="confirm-cancel"
                role="button"
                onPress={() => confirmDialog.set(null)}
                class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
              >
                <Text class="text-base font-semibold text-(--ink-2)">{confirmCancelLabel()}</Text>
              </View>
            </View>
          </Dialog>
        </If>

        <If when={shareOpen()}>
          <Dialog
            testID="share-dialog"
            open={true}
            role="dialog"
            accessibilityLabel={ACTION_COPY.shareTitle}
            onOpenChange={(event) => {
              if (!event.open) shareOpen.set(false);
            }}
            class="mx-auto my-auto w-full max-w-[420px] gap-4 rounded-(--radius-panel) bg-card p-6 shadow-panel"
            backdropClass="bg-(--overlay)"
          >
            {dialogSnow()}
            <Text
              testID="share-title"
              role="header"
              accessibilityLevel={1}
              class="text-xl font-extrabold tracking-tight text-foreground"
            >
              {ACTION_COPY.shareTitle}
            </Text>
            <Text class="text-sm text-muted-foreground">{ACTION_COPY.shareBody}</Text>
            <View class="rounded-(--radius-field) bg-muted p-3">
              <Text testID="share-url" class="text-sm text-foreground">
                {shareUrl()}
              </Text>
            </View>
            <If when={shareError() !== null}>
              <Text testID="share-error" class="text-sm text-destructive">
                {shareError() ?? ""}
              </Text>
            </If>
            <View class="gap-2">
              <View
                testID="share-copy"
                role="button"
                onPress={() => {
                  void copyShareLink();
                }}
                class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) bg-primary px-5 py-3 shadow-amber active:bg-(--amber-deep)"
              >
                <Text class="text-base font-bold text-primary-foreground">
                  {ACTION_COPY.shareCopy}
                </Text>
              </View>
              <If when={canSystemShare()}>
                <View
                  testID="share-system"
                  role="button"
                  onPress={() => {
                    void shareSystem();
                  }}
                  class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
                >
                  <Text class="text-base font-semibold text-(--ink-2)">
                    {ACTION_COPY.shareSystem}
                  </Text>
                </View>
              </If>
              <If when={posterEntryVisible()}>
                <View
                  testID="share-poster"
                  role="button"
                  onPress={openActivityPoster}
                  class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
                >
                  <Text class="text-base font-semibold text-(--ink-2)">{POSTER_COPY.entry}</Text>
                </View>
              </If>
              <View
                testID="share-cancel"
                role="button"
                onPress={() => shareOpen.set(false)}
                class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
              >
                <Text class="text-base font-semibold text-(--ink-2)">
                  {ACTION_COPY.shareCancel}
                </Text>
              </View>
            </View>
          </Dialog>
        </If>

        <If when={placeShareOpen()}>
          <Dialog
            testID="place-share-dialog"
            open={true}
            role="dialog"
            accessibilityLabel={POSTER_COPY.placeShareTitle}
            onOpenChange={(event) => {
              if (!event.open) placeShareOpen.set(false);
            }}
            class="mx-auto my-auto w-full max-w-[420px] gap-4 rounded-(--radius-panel) bg-card p-6 shadow-panel"
            backdropClass="bg-(--overlay)"
          >
            {dialogSnow()}
            <Text
              testID="place-share-title"
              role="header"
              accessibilityLevel={1}
              class="text-xl font-extrabold tracking-tight text-foreground"
            >
              {POSTER_COPY.placeShareTitle}
            </Text>
            <Text class="text-sm text-muted-foreground">{POSTER_COPY.placeShareBody}</Text>
            <View class="rounded-(--radius-field) bg-muted p-3">
              <Text testID="place-share-url" class="text-sm text-foreground">
                {placeShareUrlValue()}
              </Text>
            </View>
            <If when={placeShareError() !== null}>
              <Text testID="place-share-error" class="text-sm text-destructive">
                {placeShareError() ?? ""}
              </Text>
            </If>
            <View class="gap-2">
              <View
                testID="place-share-copy"
                role="button"
                onPress={() => {
                  void copyPlaceLink();
                }}
                class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) bg-primary px-5 py-3 shadow-amber active:bg-(--amber-deep)"
              >
                <Text class="text-base font-bold text-primary-foreground">
                  {POSTER_COPY.placeShareCopy}
                </Text>
              </View>
              <If when={canSystemShare()}>
                <View
                  testID="place-share-system"
                  role="button"
                  onPress={() => {
                    void sharePlaceSystem();
                  }}
                  class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
                >
                  <Text class="text-base font-semibold text-(--ink-2)">
                    {ACTION_COPY.shareSystem}
                  </Text>
                </View>
              </If>
              <View
                testID="place-share-poster"
                role="button"
                onPress={openPlacePoster}
                class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
              >
                <Text class="text-base font-semibold text-(--ink-2)">{POSTER_COPY.entry}</Text>
              </View>
              <View
                testID="place-share-cancel"
                role="button"
                onPress={() => placeShareOpen.set(false)}
                class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
              >
                <Text class="text-base font-semibold text-(--ink-2)">
                  {ACTION_COPY.shareCancel}
                </Text>
              </View>
            </View>
          </Dialog>
        </If>

        <If when={posterOpen()}>
          <PosterDialog
            state={posterState()}
            status={posterStatus()}
            onSave={() => {
              void runPosterAction("save");
            }}
            onShare={() => {
              void runPosterAction("share");
            }}
            onCopy={() => {
              void runPosterAction("copy");
            }}
            onRetry={retryPoster}
            onClose={closePoster}
          />
        </If>
        {renderPhase2Dialogs()}
      </View>
    );
  }

  function renderShell() {
    return (
      <View testID="app-shell" class="flex-1">
        <If when={!networkOnline()}>
          <View
            testID="offline-banner"
            class="border-b border-(--amber-border) bg-(--amber-soft) px-4 py-2"
          >
            <Text class="text-xs font-semibold text-(--amber-ink)">
              当前离线，正在显示已缓存的内容；新消息会在恢复网络后自动发送。
            </Text>
          </View>
        </If>
        <If when={narrow()}>
          <If when={profileEditing()}>{profileEditPage()}</If>
          <If when={!profileEditing()}>
            <View testID="shell-narrow" class="flex-1 overflow-hidden">
              <View
                testID="narrow-swipe-surface"
                class="flex-1 overflow-hidden"
                panActivation={narrowPanActivation()}
                {...narrowSwipeHandlers}
              >
                <View
                  testID="narrow-swipe-content"
                  class="flex-1 bg-background"
                  style={{ translate: dragX }}
                >
                  <View
                    testID="topbar-narrow"
                    class="flex-row items-center justify-between border-b border-border bg-(--bg-soft) px-5 py-3"
                    style={{ position: "relative" }}
                  >
                    <View class="flex-row items-center gap-2">
                      <BrandMark size={24} hat={hasDecoration("santa_hat")} />
                      <Text class="text-base font-extrabold tracking-tight text-foreground">
                        GoMate
                      </Text>
                      <If when={hasDecoration("tree")}>
                        <ChristmasTree testID="festive-tree" size={24} />
                      </If>
                    </View>
                    <If when={showNarrowCitySwitch()}>
                      <View
                        testID="city-switch"
                        role="button"
                        onPress={openCityDialog}
                        class="flex-row items-center gap-1 rounded-(--radius-chip) border border-border bg-card px-3 py-1.5"
                      >
                        <Text testID="city-name" class="text-sm font-medium text-(--ink-2)">
                          {`${cityName()} ⌄`}
                        </Text>
                      </View>
                    </If>
                    <If when={hasDecoration("snow")}>
                      <SnowCap
                        testID="festive-snow-cap-topbar-narrow"
                        placement="bottom"
                        thickness={11}
                        mounds={4}
                      />
                    </If>
                  </View>
                  <View class="flex-1" style={{ position: "relative" }}>
                    <If when={hasDecoration("snow")}>
                      <SnowCap testID="festive-snow-cap-page-narrow" thickness={8} mounds={2} />
                    </If>
                    {pageContent()}
                  </View>
                </View>
              </View>
              <View
                testID="bottom-nav"
                role="tablist"
                class="flex-row items-center justify-around gap-1 border-t border-border bg-card px-2 py-2"
                style={{ position: "relative" }}
              >
                <If when={hasDecoration("snow")}>
                  <SnowDrift testID="festive-snow-drift-bottom-nav" placement="top" height={18} />
                </If>
                {renderTabItems(true)}
              </View>
            </View>
          </If>
        </If>
        <If when={!narrow()}>
          <View testID="shell-wide" class="flex-1">
            <View
              testID="topbar-wide"
              class="min-h-[60px] flex-row items-center gap-3 border-b border-border bg-(--bg-soft) px-4 py-2"
              style={{ position: "relative" }}
            >
              <View class="flex-row items-center gap-2">
                <BrandMark size={24} hat={hasDecoration("santa_hat")} />
                <Text class="text-base font-extrabold tracking-tight text-foreground">GoMate</Text>
                <If when={hasDecoration("tree")}>
                  <ChristmasTree testID="festive-tree" size={24} />
                </If>
              </View>
              <View
                testID="city-switch"
                role="button"
                onPress={openCityDialog}
                class="flex-row items-center gap-1 rounded-(--radius-chip) border border-border bg-card px-3 py-1.5"
              >
                <Text testID="city-name" class="text-sm font-medium text-(--ink-2)">
                  {`${cityName()} ⌄`}
                </Text>
              </View>
              <View testID="wide-nav" role="tablist" class="flex-row items-center gap-1">
                {renderTabItems(false)}
              </View>
              <View class="flex-1" />
              <View testID="topbar-account" class="flex-row items-center">
                <If when={session() === null}>
                  <View
                    testID="account-login"
                    role="button"
                    onPress={() =>
                      navigate({
                        name: "login",
                        next: publicPathForLogin(),
                        oauthQuery: null,
                        mode: "sign-in",
                      })
                    }
                    class="min-h-11 items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-4 py-2 active:bg-(--amber-soft)"
                  >
                    <Text class="text-base font-semibold text-(--ink-2)">登录</Text>
                  </View>
                </If>
                <If when={session() !== null}>
                  <View
                    testID="account-profile"
                    role="button"
                    onPress={() => navigate({ name: "me" })}
                    class="min-h-11 flex-row items-center gap-2 rounded-(--radius-field) px-2 py-1 active:bg-(--amber-soft)"
                  >
                    <UserAvatar
                      userId={session()?.id ?? null}
                      avatarUrl={accountAvatarUrl(me(), session()?.image)}
                      name={accountNickname()}
                      initial={accountInitial()}
                      sizeClass="h-8 w-8"
                      textClass="text-sm font-bold text-primary-foreground"
                      tone="self"
                      hat={hasDecoration("santa_hat")}
                    />
                    <Text
                      testID="account-nickname"
                      class="max-w-[140px] text-sm font-bold text-foreground"
                    >
                      {accountNickname()}
                    </Text>
                  </View>
                </If>
              </View>
              <If when={hasDecoration("snow")}>
                <SnowCap
                  testID="festive-snow-cap-topbar-wide"
                  placement="bottom"
                  thickness={14}
                  mounds={4}
                />
              </If>
            </View>
            <View testID="shell-main" class="flex-1" style={{ position: "relative" }}>
              <If when={hasDecoration("snow") && !wideSplitRoute()}>
                <SnowCap testID="festive-snow-cap-page-main" thickness={9} mounds={3} />
              </If>
              {pageContent()}
            </View>
          </View>
        </If>
        <If when={profileNotice() !== null}>
          <View
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              bottom: narrow() ? 84 : 24,
              alignItems: "center",
            }}
          >
            <View
              testID="profile-toast"
              class="flex-row items-center gap-1.5 rounded-(--radius-chip) bg-foreground px-4 py-2.5 shadow-card"
            >
              <Text class="text-base font-bold text-primary">✓</Text>
              <Text testID="profile-notice" class="text-sm font-semibold text-card">
                {profileNotice() ?? ""}
              </Text>
            </View>
          </View>
        </If>
        {renderDialogs()}
      </View>
    );
  }

  function showNarrowCitySwitch(): boolean {
    const cur = route();
    return cur.name === "discover" || cur.name === "places" || cur.name === "place";
  }

  function renderSessionStartup() {
    return (
      <View
        testID="session-startup"
        role="status"
        accessibilityLabel="加载中…"
        style={{
          flex: 1,
          backgroundColor: guestColorsForTheme(appearanceResolved().themeId, effectiveScheme()).bg,
          alignItems: "center",
          justifyContent: "center",
          gap: 14,
        }}
      >
        <BrandMark size={56} hat={hasDecoration("santa_hat")} />
        <Text
          style={{
            fontSize: 14,
            color: guestColorsForTheme(appearanceResolved().themeId, effectiveScheme()).muted,
          }}
        >
          加载中…
        </Text>
      </View>
    );
  }

  function renderGuestHome() {
    return (
      <View style={{ flex: 1 }}>
        <GuestHome
          narrow={narrow}
          width={() => windowSize().width}
          cityName={guestCityName}
          places={guestPlaces}
          placesLoading={guestPlacesLoading}
          placesError={guestPlacesError}
          activities={guestActivities}
          activitiesLoading={guestActivitiesLoading}
          activitiesError={guestActivitiesError}
          drawn={guestDrawnPlace}
          drawnK={guestDrawnK}
          drawTick={guestDrawTick}
          expandedActivities={guestExpandedActivities}
          expandedPlaces={guestExpandedPlaces}
          onOpenCity={openCityDialog}
          onLogin={() => openGuestLogin("sign-in")}
          onRegister={() => openGuestLogin("sign-up")}
          onRetryPlaces={() => {
            void loadGuestPlaces();
          }}
          onRetryActivities={() => {
            void loadGuestActivities();
          }}
          onDraw={drawGuestPlace}
          onToggleActivities={() => guestExpandedActivities.set(!guestExpandedActivities())}
          onTogglePlaces={() => guestExpandedPlaces.set(!guestExpandedPlaces())}
          onOpenPlace={(id) => navigate({ name: "place", id })}
          onOpenActivity={(id) => navigate({ name: "activity", id })}
          colors={() => guestColorsForTheme(appearanceResolved().themeId, effectiveScheme())}
          decorations={() => appearanceResolved().decorations}
          festiveCampaign={() => appearanceResolved().campaign !== null}
          festiveOn={() => appearancePref().festive_decorations}
          onToggleFestive={() => {
            setFestiveDecorations(!appearancePref().festive_decorations);
          }}
        />
        {renderDialogs()}
      </View>
    );
  }

  return (
    <View class="flex-1 bg-background">
      <If when={route().name === "consent"}>
        <View class="w-full max-w-[420px] self-center gap-4 px-5 pb-8 pt-24">
          <View class="gap-4 rounded-(--radius-panel) border border-border bg-card p-6 shadow-card">
            <View class="flex-row items-center gap-2">
              <BrandMark size={28} hat={hasDecoration("santa_hat")} />
              <Text class="text-base font-extrabold tracking-tight text-foreground">GoMate</Text>
            </View>

            <If when={consent().phase === "loading"}>
              <Text
                testID="consent-loading"
                role="header"
                accessibilityLevel={1}
                class="text-xl font-extrabold tracking-tight text-muted-foreground"
              >
                {CONSENT_COPY.loading}
              </Text>
            </If>

            <If when={consent().phase === "expired"}>
              <Text
                testID="consent-expired-title"
                role="header"
                accessibilityLevel={1}
                class="text-2xl font-extrabold tracking-tight text-foreground"
              >
                {CONSENT_COPY.expiredTitle}
              </Text>
              <Text testID="consent-expired-body" class="text-base text-muted-foreground">
                {CONSENT_COPY.expiredBody}
              </Text>
              <Text class="text-sm text-muted-foreground">{CONSENT_COPY.expiredFooter}</Text>
              <View
                testID="consent-close"
                role="button"
                onPress={closeThisPage}
                class="min-h-11 items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
              >
                <Text class="text-base font-semibold text-(--ink-2)">{CONSENT_COPY.close}</Text>
              </View>
            </If>

            <If when={consent().phase === "abnormal"}>
              <Text
                testID="consent-abnormal-title"
                role="header"
                accessibilityLevel={1}
                class="text-2xl font-extrabold tracking-tight text-destructive"
              >
                {CONSENT_COPY.abnormalTitle}
              </Text>
              <Text testID="consent-abnormal-body" class="text-base text-muted-foreground">
                {CONSENT_COPY.abnormalBody}
              </Text>
              <View
                testID="consent-close"
                role="button"
                onPress={closeThisPage}
                class="min-h-11 items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
              >
                <Text class="text-base font-semibold text-(--ink-2)">{CONSENT_COPY.close}</Text>
              </View>
            </If>

            <If when={consent().phase === "failed"}>
              <Text testID="consent-failed" class="text-base text-destructive">
                {CONSENT_COPY.submitFailed}
              </Text>
              <View
                testID="consent-close"
                role="button"
                onPress={closeThisPage}
                class="min-h-11 items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
              >
                <Text class="text-base font-semibold text-(--ink-2)">{CONSENT_COPY.close}</Text>
              </View>
            </If>

            <If when={consent().phase === "accepted" || consent().phase === "cancelled"}>
              <Text
                testID="consent-terminal-title"
                role="header"
                accessibilityLevel={1}
                class="text-2xl font-extrabold tracking-tight text-foreground"
              >
                {consent().phase === "accepted"
                  ? CONSENT_COPY.terminalAllowTitle
                  : CONSENT_COPY.terminalCancelTitle}
              </Text>
              <Text testID="consent-terminal-body" class="text-base text-muted-foreground">
                {CONSENT_COPY.terminalBody}
              </Text>
              <View
                testID="consent-close"
                role="button"
                onPress={closeThisPage}
                class="min-h-11 items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
              >
                <Text class="text-base font-semibold text-(--ink-2)">{CONSENT_COPY.close}</Text>
              </View>
            </If>

            <If when={consent().phase === "ready"}>
              <Text
                testID="consent-title"
                role="header"
                accessibilityLevel={1}
                class="text-2xl font-extrabold tracking-tight text-foreground"
              >
                {consentTitle(
                  consent().phase === "ready" ? (consent() as { appName: string }).appName : "",
                )}
              </Text>
              <Text testID="consent-description" class="text-base text-muted-foreground">
                {consentDescription(
                  consent().phase === "ready" ? (consent() as { appName: string }).appName : "",
                )}
              </Text>

              <View role="list" class="gap-2">
                <If when={consentScopes().identity !== null}>
                  <View role="row">
                    <Text testID="consent-scope" class="text-base text-foreground">
                      {consentScopes().identity ?? ""}
                    </Text>
                  </View>
                </If>
                <If when={consentScopes().offline}>
                  <View role="row" class="gap-1">
                    <Text testID="consent-scope" class="text-base text-foreground">
                      在这台设备上保持登录（30 天）
                    </Text>
                    <Text testID="consent-scope-note" class="text-sm text-muted-foreground">
                      {CONSENT_COPY.offlineNote}
                    </Text>
                  </View>
                </If>
              </View>

              <View class="gap-1 rounded-(--radius-field) bg-muted p-4">
                <Text class="text-sm text-muted-foreground">{CONSENT_COPY.redirectLabel}</Text>
                <Text testID="consent-redirect-uri" class="text-sm font-medium text-foreground">
                  {consent().phase === "ready"
                    ? (consent() as { redirectUri: string }).redirectUri
                    : ""}
                </Text>
              </View>

              <View class="gap-1">
                <Text testID="consent-account" class="text-sm text-muted-foreground">
                  {currentAccountLabel(
                    consent().phase === "ready" ? (consent() as { account: string }).account : "",
                  )}
                </Text>
                <View
                  testID="consent-switch-account"
                  role="button"
                  accessibilityState={{ disabled: consentBusy() }}
                  onPress={() => {
                    void switchAccount();
                  }}
                  class="self-start py-2"
                >
                  <Text class="text-sm font-semibold text-(--amber-ink) underline underline-offset-2">
                    {CONSENT_COPY.switchAccount}
                  </Text>
                </View>
              </View>

              <If when={consentError() !== null}>
                <Text testID="consent-error" class="text-base text-destructive">
                  {consentError() ?? ""}
                </Text>
              </If>

              <View class="gap-2">
                <View
                  testID="consent-allow"
                  role="button"
                  accessibilityState={{ disabled: consentBusy() }}
                  onPress={() => {
                    void submitConsent(true);
                  }}
                  class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) bg-primary px-5 py-3 shadow-amber active:bg-(--amber-deep)"
                >
                  <Text class="text-base font-bold text-primary-foreground">
                    {consentBusy() && consentAction() === "accept"
                      ? CONSENT_COPY.allowing
                      : CONSENT_COPY.allow}
                  </Text>
                </View>
                <View
                  testID="consent-cancel"
                  role="button"
                  accessibilityState={{ disabled: consentBusy() }}
                  onPress={() => {
                    void submitConsent(false);
                  }}
                  class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
                >
                  <Text class="text-base font-semibold text-(--ink-2)">{CONSENT_COPY.cancel}</Text>
                </View>
              </View>
            </If>
          </View>
        </View>
      </If>

      <If when={route().name === "login"}>
        <View
          testID="login-swipe-surface"
          class="flex-1 overflow-hidden"
          panActivation={narrowPanActivation()}
          {...narrowSwipeHandlers}
        >
          <View testID="login-swipe-content" class="flex-1" style={{ translate: dragX }}>
            {renderLogin()}
          </View>
        </View>
      </If>

      <If when={route().name === "verify_email"}>{renderVerifyEmail()}</If>

      <If when={route().name === "reset_password"}>{renderResetPassword()}</If>

      <If when={route().name === "discover" && !sessionReady()}>{renderSessionStartup()}</If>

      <If when={route().name === "discover" && sessionReady() && session() === null}>
        {renderGuestHome()}
      </If>

      <If
        when={
          route().name !== "consent" &&
          route().name !== "login" &&
          route().name !== "verify_email" &&
          route().name !== "reset_password" &&
          !(route().name === "discover" && (!sessionReady() || session() === null))
        }
      >
        {renderShell()}
      </If>
      <If when={appearanceResolved().showSnow}>
        <SnowLayer density={appearanceResolved().campaign?.config.params?.snow ?? "light"} />
      </If>
    </View>
  );
}
