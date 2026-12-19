/**
 * GoMate shared UI — Phase 1 Web:
 * R01 navigation shell (narrow bottom tabs / wide sidebar + split panes),
 * D01/D01W discover with D05 city switch, P01/P02 places, A02 activity detail
 * (anonymous / member / host), A03 share, S01/S02 login return, and the
 * join/leave/confirm/cancel/remove actions. The native sign-in pages
 * `/login?oauth_query` and `/consent` keep their Phase 0 behaviour
 * (docs/design-oauth-consent.md, contract §8).
 */

import { Clipboard, host, openUrl, Scroll, signal, Text, UrlScheme, View, windowSize } from "nsh";
import { Dialog, Input } from "nsh/base";
import { ApiError } from "@gomate/api-client";
import {
  activityShareUrl,
  cancelActivity,
  confirmActivity,
  getActivity,
  getActivityMembers,
  getCities,
  getLocation,
  getMe,
  getPublicOAuthClient,
  getTags,
  getWebSession,
  joinActivity,
  leaveActivity,
  listActivities,
  listLocations,
  listMyActivities,
  patchActivity,
  patchMe,
  publishActivity,
  removeActivityMember,
  signInWithEmail,
  signOutWeb,
  signUpWithEmail,
  submitOAuthConsent,
  type PatchActivityInput,
  type WebSession,
} from "./api";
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
  EDIT_COPY,
  errorMessage,
  lifecycleDescription,
  lifecycleLabel,
  ME_COPY,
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
import { DEFAULT_ROUTE, parseRoute, routeToPath, type Route } from "./routes";
import type {
  ActivityDetail,
  ActivityMember,
  ActivityPublic,
  City,
  Gender,
  LocationPublic,
  Me,
  Tag,
} from "./types";

const DEFAULT_APP_NAME = "GoMate 应用";
const WIDE_BREAKPOINT = 900;
const PAGE_LIMIT = 20;

type TabKey = "discover" | "places" | "trips" | "messages" | "me";

const TABS: { key: TabKey; label: string }[] = [
  { key: "discover", label: "发现" },
  { key: "places", label: "地点" },
  { key: "trips", label: "行程" },
  { key: "messages", label: "消息" },
  { key: "me", label: "我的" },
];

type ConfirmDialog =
  | { kind: "leave" }
  | { kind: "confirm" }
  | { kind: "cancel" }
  | { kind: "remove"; userId: string; nickname: string }
  | { kind: "signout" };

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

function errorText(error: unknown): string {
  return error instanceof ApiError ? errorMessage(error.code) : "网络异常，请稍后重试";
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

export function GoMateApp(props: { initialRoute?: Route } = {}) {
  const start = props.initialRoute ?? initialRoute();
  const route = signal<Route>(start);
  const narrow = (): boolean => windowSize().width < WIDE_BREAKPOINT;

  // Session and shell data.
  const session = signal<WebSession["user"] | null>(null);
  const cities = signal<City[]>([]);
  const citiesLoaded = signal(false);
  const citiesError = signal<string | null>(null);
  let citiesPromise: Promise<City[]> | null = null;
  const tags = signal<Tag[]>([]);
  const tagsLoaded = signal(false);
  let tagsPromise: Promise<void> | null = null;

  // Discover (D01/D01W).
  const discoverItems = signal<ActivityPublic[]>([]);
  const discoverCursor = signal<string | null>(null);
  const discoverLoading = signal(false);
  const discoverLoadingMore = signal(false);
  const discoverError = signal<string | null>(null);
  const selectedActivityId = signal<string | null>(null);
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
  const confirmDialog = signal<ConfirmDialog | null>(null);
  const shareOpen = signal(false);
  const shareError = signal<string | null>(null);
  const activityCache: Record<string, ActivityDetail> = {};

  // Places (P01/P02).
  const placesItems = signal<LocationPublic[]>([]);
  const placesCursor = signal<string | null>(null);
  const placesLoading = signal(false);
  const placesLoadingMore = signal(false);
  const placesError = signal<string | null>(null);
  let placesSeq = 0;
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
  const profileNickname = signal("");
  const profileBio = signal("");
  const profileGender = signal<Gender | "">("");
  const profileSaving = signal(false);
  const profileError = signal<string | null>(null);
  const profileNotice = signal<string | null>(null);

  // Sign-in (S01/S02) and the OAuth consent pages.
  const email = signal("");
  const password = signal("");
  const loginBusy = signal(false);
  const loginError = signal<string | null>(null);
  const loginMode = signal<"sign-in" | "sign-up">("sign-in");
  const loginSummary = signal<ActivityPublic | null>(null);
  const consent = signal<ConsentView>({ phase: "loading" });
  const consentBusy = signal(false);
  const consentAction = signal<"accept" | "cancel" | null>(null);
  const consentError = signal<string | null>(null);
  const consentGeneration = signal(0);

  // ---- Shell data -------------------------------------------------------

  function currentCityId(): string | null {
    const cur = route();
    if (cur.name === "discover" || cur.name === "places") {
      if (cur.cityId !== null) return cur.cityId;
    }
    return cities()[0]?.id ?? null;
  }

  function cityName(): string {
    const list = cities();
    const id = currentCityId();
    const found = list.find((city) => city.id === id);
    return cityDisplayName(found?.name ?? list[0]?.name ?? "深圳");
  }

  async function ensureCities(): Promise<City[]> {
    if (citiesLoaded()) return cities();
    if (citiesPromise === null) {
      citiesError.set(null);
      citiesPromise = getCities()
        .then((items) => {
          cities.set(items);
          citiesLoaded.set(true);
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
      tagsPromise = getTags()
        .then((items) => {
          tags.set(items);
          tagsLoaded.set(true);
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

  async function loadSession(): Promise<void> {
    try {
      const current = await getWebSession();
      session.set(current?.user ?? null);
    } catch {
      // Stays a guest; protected pages offer sign-in.
    }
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
        cityId = list[0]?.id ?? null;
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

  function openCityDialog(): void {
    cityDraft.set(currentCityId());
    cityDialogOpen.set(true);
  }

  function applyCity(): void {
    const cityId = cityDraft();
    if (cityId === null) return;
    cityDialogOpen.set(false);
    const cur = route();
    if (cur.name === "discover") {
      navigate({ name: "discover", cityId, type: cur.type, tagIds: cur.tagIds });
    } else if (cur.name === "places") {
      navigate({ name: "places", cityId });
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
    confirmDialog.set(null);
    shareOpen.set(false);
    shareError.set(null);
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
        cityId = list[0]?.id ?? null;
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
    else if (dialog.kind === "signout") void signOutAccount();
    else void removeMember(dialog.userId, dialog.nickname);
  }

  function confirmTitle(): string {
    const dialog = confirmDialog();
    if (dialog === null) return "";
    if (dialog.kind === "leave") return ACTION_COPY.leaveTitle;
    if (dialog.kind === "confirm") return ACTION_COPY.confirmTitle;
    if (dialog.kind === "cancel") return ACTION_COPY.cancelTitle;
    if (dialog.kind === "signout") return ME_COPY.signOutTitle;
    return actionCopy(ACTION_COPY.removeTitle, { nickname: dialog.nickname });
  }

  function confirmBody(): string {
    const dialog = confirmDialog();
    if (dialog === null) return "";
    if (dialog.kind === "leave") return ACTION_COPY.leaveBody;
    if (dialog.kind === "confirm") return ACTION_COPY.confirmBody;
    if (dialog.kind === "cancel") return ACTION_COPY.cancelBody;
    if (dialog.kind === "signout") return ME_COPY.signOutBody;
    return ACTION_COPY.removeBody;
  }

  function confirmActionLabel(): string {
    const dialog = confirmDialog();
    if (dialog === null) return "";
    if (dialog.kind === "leave") return ACTION_COPY.leaveConfirm;
    if (dialog.kind === "confirm") return ACTION_COPY.confirmAction;
    if (dialog.kind === "cancel") return ACTION_COPY.cancelAction;
    if (dialog.kind === "signout") return ME_COPY.signOutConfirm;
    return ACTION_COPY.removeAction;
  }

  function confirmCancelLabel(): string {
    const dialog = confirmDialog();
    if (dialog === null) return "";
    if (dialog.kind === "leave") return ACTION_COPY.leaveCancel;
    if (dialog.kind === "confirm") return ACTION_COPY.confirmCancel;
    if (dialog.kind === "cancel") return ACTION_COPY.cancelCancel;
    if (dialog.kind === "signout") return ME_COPY.signOutCancel;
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
    draftTagIds.set(current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  }

  function draftLocation(): LocationPublic | null {
    const id = draftLocationId();
    if (id === null) return null;
    return publishLocations().find((item) => item.id === id) ?? null;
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
          navigate({ name: "login", next: routeToPath({ name: "publish" }), oauthQuery: null });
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
      editLoadError.set(error instanceof ApiError && error.code === "not_found" ? EDIT_COPY.notFound : errorText(error));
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

  function applyMe(profile: Me): void {
    me.set(profile);
    const current = session();
    if (
      current === null ||
      current.id !== profile.user_id ||
      current.nickname !== profile.nickname ||
      current.name !== profile.name
    ) {
      session.set({
        id: profile.user_id,
        email: profile.email,
        name: profile.name,
        nickname: profile.nickname,
      });
    }
    profileNickname.set(profile.nickname ?? "");
    profileBio.set(profile.bio ?? "");
    profileGender.set(profile.gender ?? "");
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

  async function saveProfile(): Promise<void> {
    if (profileSaving()) return;
    profileError.set(null);
    profileNotice.set(null);
    const nickname = profileNickname().trim();
    const bioRaw = profileBio();
    const bio = bioRaw.trim().length === 0 ? null : bioRaw;
    const gender = profileGender();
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
    profileSaving.set(true);
    try {
      const updated = await patchMe({
        nickname,
        bio,
        gender: gender === "" ? null : gender,
      });
      applyMe(updated);
      profileNotice.set(ME_COPY.saved);
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.code === "unauthenticated") {
          session.set(null);
          me.set(null);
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

  async function signOutAccount(): Promise<void> {
    if (busy()) return;
    busy.set(true);
    pendingKind.set("signout");
    profileError.set(null);
    profileNotice.set(null);
    confirmDialog.set(null);
    try {
      await signOutWeb();
      session.set(null);
      me.set(null);
      profileNickname.set("");
      profileBio.set("");
      profileGender.set("");
      tripsItems.set([]);
      tripsCursor.set(null);
    } catch {
      profileError.set(ME_COPY.signOutFailed);
    } finally {
      busy.set(false);
      pendingKind.set(null);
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
        navigate({ name: "login", next: "/", oauthQuery });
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
      navigate({ name: "login", next: "/", oauthQuery });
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
        navigate({ name: "login", next: "/", oauthQuery });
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
      let opened = false;
      try {
        const outcome = await openUrl(url);
        opened = outcome.opened;
      } catch {
        opened = false;
      }
      if (!opened) {
        consentBusy.set(false);
        consentAction.set(null);
        consentError.set(CONSENT_COPY.submitFailed);
        return;
      }
      // The callback URL is now with the system (a new tab hands the scheme to
      // the native app): this tab enters a terminal state with no actions and
      // no further requests, so a single-use code cannot be submitted again.
      consentBusy.set(false);
      consentAction.set(null);
      consentError.set(null);
      consent.set({ phase: accept ? "accepted" : "cancelled" });
    } catch (error) {
      const failure = failureOf(error);
      if (failure === "unauthenticated") {
        consentBusy.set(false);
        consentAction.set(null);
        navigate({ name: "login", next: "/", oauthQuery: view.oauthQuery });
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
      navigate({ name: "login", next: "/", oauthQuery: view.oauthQuery });
    } catch {
      consentBusy.set(false);
      consentError.set(CONSENT_COPY.submitFailed);
    }
  }

  // ---- Routing ----------------------------------------------------------

  function loginDestination(nextPath: string): Route {
    const target = parseRoute(nextPath);
    if (target === null || target.name === "login" || target.name === "consent") {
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

  function enterRoute(next: Route): void {
    if (next.name === "activity") void loadActivity(next.id);
    else if (next.name === "activity_edit") void loadEdit(next.id);
    else if (next.name === "publish") startPublish();
    else if (next.name === "discover") void loadDiscover(true);
    else if (next.name === "places") void loadPlaces(true);
    else if (next.name === "place") void loadPlace(next.id);
    else if (next.name === "trips") void loadTrips(true);
    else if (next.name === "me") void loadMe();
    else if (next.name === "login") void loadLoginSummary(next);
    else if (next.name === "consent") void loadConsent(next.oauthQuery);
  }

  function navigate(next: Route, updateAddress = true): void {
    actionError.set(null);
    notice.set(null);
    loginError.set(null);
    route.set(next);
    resetConsent();
    confirmDialog.set(null);
    shareOpen.set(false);
    shareError.set(null);
    cityDialogOpen.set(false);
    locationDialogOpen.set(false);
    profileError.set(null);
    profileNotice.set(null);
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
      loginMode.set("sign-in");
      loginError.set(null);
    }
    if (next.name !== "login") loginSummary.set(null);

    if (updateAddress) {
      try {
        UrlScheme.setUrl(routeToPath(next), { history: "push" });
      } catch {
        // The address bar is best effort; in-app state still drives the flow.
      }
    }
    enterRoute(next);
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
    else if (key === "places") target = { name: "places", cityId };
    else target = { name: key };
    if ((key === "trips" || key === "messages" || key === "me") && session() === null) {
      navigate({ name: "login", next: routeToPath(target), oauthQuery: null });
      return;
    }
    if (key === "trips") {
      tripsWhen.set("upcoming");
      tripsRole.set(null);
    }
    navigate(target);
  }

  function publicPathForLogin(): string {
    const cur = route();
    if (
      cur.name === "trips" ||
      cur.name === "messages" ||
      cur.name === "me" ||
      cur.name === "publish" ||
      cur.name === "activity_edit" ||
      cur.name === "login" ||
      cur.name === "consent"
    ) {
      return "/";
    }
    return routeToPath(cur);
  }

  function selectedTab(): TabKey {
    const cur = route();
    if (cur.name === "discover" || cur.name === "activity") return "discover";
    if (cur.name === "places" || cur.name === "place") return "places";
    if (
      cur.name === "trips" ||
      cur.name === "publish" ||
      cur.name === "activity_edit"
    ) {
      return "trips";
    }
    if (cur.name === "messages") return "messages";
    return "me";
  }

  function pageTitle(): string {
    const cur = route();
    if (cur.name === "discover") return "发现";
    if (cur.name === "places" || cur.name === "place") return "地点";
    if (cur.name === "activity") return "活动详情";
    if (cur.name === "activity_edit") return "编辑活动";
    if (cur.name === "publish") return "发起活动";
    if (cur.name === "trips") return "行程";
    if (cur.name === "messages") return "消息";
    return "我的";
  }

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
  } catch {
    // Some hosts have no address bar yet; host params seed the first route.
  }

  if (start.name === "consent") {
    void loadConsent(start.oauthQuery);
  } else if (start.name === "login") {
    void loadSession();
    void loadLoginSummary(start);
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
            ? "gap-1 rounded-(--radius) border border-primary bg-muted p-4"
            : "gap-1 rounded-(--radius) border border-border bg-background p-4"
        }
      >
        <Text class="text-base font-semibold text-foreground">{item.title}</Text>
        <Text testID={`activity-card-time-${item.id}`} class="text-sm text-muted-foreground">
          {activityListTime(item.starts_at, item.timezone)}
        </Text>
        <Text class="text-sm text-muted-foreground">
          {`${item.primary_location.name} · ${item.host.nickname}发起`}
        </Text>
        <Text testID={`activity-card-spots-${item.id}`} class="text-sm text-muted-foreground">
          {activityCardStatus(item)}
        </Text>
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

  function discoverFilters() {
    return (
      <View testID="discover-filters" class="gap-2">
        <View class="flex-row flex-wrap items-center gap-2">
          <Text class="text-xs text-muted-foreground">玩法</Text>
          <Each of={ACTIVITY_TYPES} key={(entry) => entry.value}>
            {(entry) => {
              const option = entry();
              return (
                <View
                  testID={`filter-type-${option.value}`}
                  role="button"
                  accessibilityState={{ selected: discoverFilterState().type === option.value }}
                  onPress={() => {
                    const current = discoverFilterState();
                    applyDiscoverFilters(
                      current.type === option.value ? null : option.value,
                      current.tagIds,
                    );
                  }}
                  class={
                    discoverFilterState().type === option.value
                      ? "rounded-full bg-primary px-3 py-1"
                      : "rounded-full border border-border px-3 py-1"
                  }
                >
                  <Text
                    class={
                      discoverFilterState().type === option.value
                        ? "text-xs text-primary-foreground"
                        : "text-xs text-foreground"
                    }
                  >
                    {option.label}
                  </Text>
                </View>
              );
            }}
          </Each>
        </View>
        <If when={tags().length > 0}>
          <View class="flex-row flex-wrap items-center gap-2">
            <Text class="text-xs text-muted-foreground">标签</Text>
            <Each of={tags()} key={(entry) => entry.id}>
              {(entry) => {
                const tag = entry();
                return (
                  <View
                    testID={`filter-tag-${tag.id}`}
                    role="button"
                    accessibilityState={{ selected: discoverFilterState().tagIds.includes(tag.id) }}
                    onPress={() => {
                      const current = discoverFilterState();
                      applyDiscoverFilters(
                        current.type,
                        current.tagIds.includes(tag.id)
                          ? current.tagIds.filter((id) => id !== tag.id)
                          : [...current.tagIds, tag.id],
                      );
                    }}
                    class={
                      discoverFilterState().tagIds.includes(tag.id)
                        ? "rounded-full bg-primary px-3 py-1"
                        : "rounded-full border border-border px-3 py-1"
                    }
                  >
                    <Text
                      class={
                        discoverFilterState().tagIds.includes(tag.id)
                          ? "text-xs text-primary-foreground"
                          : "text-xs text-foreground"
                      }
                    >
                      {tag.name}
                    </Text>
                  </View>
                );
              }}
            </Each>
          </View>
        </If>
        <If
          when={
            discoverFilterState().type !== null || discoverFilterState().tagIds.length > 0
          }
        >
          <View
            testID="filter-clear"
            role="button"
            onPress={() => applyDiscoverFilters(null, [])}
            class="self-start py-1"
          >
            <Text class="text-xs text-muted-foreground underline">清除筛选</Text>
          </View>
        </If>
      </View>
    );
  }

  function hasDiscoverFilters(): boolean {
    const state = discoverFilterState();
    return state.type !== null || state.tagIds.length > 0;
  }

  function discoverListContent() {
    return (
      <View class="gap-4">
        <Text class="text-sm text-muted-foreground">发现 / 找可加入的活动</Text>
        <Text role="header" accessibilityLevel={1} class="text-2xl font-semibold text-foreground">
          想出门，和谁一起去？
        </Text>
        <Text testID="discover-summary" class="text-sm text-muted-foreground">
          {`${cityName()} · ${discoverItems().length} 个活动可加入`}
        </Text>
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
            class="min-h-11 self-start items-center justify-center rounded-(--radius) border border-border px-5 py-2"
          >
            <Text class="text-base text-foreground">重试</Text>
          </View>
        </If>

        <If
          when={
            !discoverLoading() &&
            discoverError() === null &&
            discoverItems().length === 0
          }
        >
          <View testID="discover-empty" class="gap-2 rounded-(--radius) border border-border p-4">
            <Text class="text-base font-medium text-foreground">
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
                class="min-h-11 self-start items-center justify-center rounded-(--radius) border border-border px-4 py-2"
              >
                <Text class="text-sm text-foreground">{ACTION_COPY.discoverClearFilters}</Text>
              </View>
            </If>
          </View>
        </If>

        <If
          when={
            !discoverLoading() &&
            discoverError() === null &&
            discoverItems().length > 0
          }
        >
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
              class="min-h-11 items-center justify-center rounded-(--radius) border border-border px-5 py-3"
            >
              <Text class="text-sm text-foreground">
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
    return (
      <View
        testID={`location-card-${item.id}`}
        role="button"
        accessibilityState={{ selected: selectedPlaceId() === item.id }}
        onPress={onPress}
        class={
          selectedPlaceId() === item.id
            ? "gap-1 rounded-(--radius) border border-primary bg-muted p-4"
            : "gap-1 rounded-(--radius) border border-border bg-background p-4"
        }
      >
        <Text class="text-base font-semibold text-foreground">{item.name}</Text>
        <Text class="text-sm text-muted-foreground">{item.description}</Text>
        <Text testID={`location-count-${item.id}`} class="text-sm text-muted-foreground">
          {item.open_activity_count > 0
            ? `${item.open_activity_count} 个活动可加入`
            : "暂无活动"}
        </Text>
      </View>
    );
  }

  function placesListContent() {
    return (
      <View class="gap-4">
        <Text class="text-sm text-muted-foreground">地点 / 地点列表</Text>
        <Text role="header" accessibilityLevel={1} class="text-2xl font-semibold text-foreground">
          {`逛${cityName()}的地点`}
        </Text>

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
            class="min-h-11 self-start items-center justify-center rounded-(--radius) border border-border px-5 py-2"
          >
            <Text class="text-base text-foreground">重试</Text>
          </View>
        </If>

        <If
          when={
            !placesLoading() && placesError() === null && placesItems().length === 0
          }
        >
          <View testID="places-empty" class="gap-2 rounded-(--radius) border border-border p-4">
            <Text class="text-base font-medium text-foreground">这座城市还没有开放的地点</Text>
            <Text class="text-sm text-muted-foreground">等有新的地点开放后再来看看。</Text>
          </View>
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
              class="min-h-11 items-center justify-center rounded-(--radius) border border-border px-5 py-3"
            >
              <Text class="text-sm text-foreground">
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
    return (
      <View class="gap-4">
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
            class="min-h-11 self-start items-center justify-center rounded-(--radius) border border-border px-5 py-2"
          >
            <Text class="text-base text-foreground">重试</Text>
          </View>
        </If>

        <If when={!placeLoading() && placeError() === null && place !== null}>
          <Text class="text-sm text-muted-foreground">地点 / 地点介绍</Text>
          <Text
            testID="place-name"
            role="header"
            accessibilityLevel={1}
            class="text-2xl font-semibold text-foreground"
          >
            {place?.name ?? ""}
          </Text>
          <Text testID="place-description" class="text-base text-foreground">
            {place && place.description.length > 0 ? place.description : "暂无介绍"}
          </Text>
          <If when={place !== null && place.address.length > 0}>
            <Text testID="place-address" class="text-sm text-muted-foreground">
              {place?.address ?? ""}
            </Text>
          </If>

          <View class="gap-1">
            <Text class="text-lg font-semibold text-foreground">这里的活动</Text>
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
              class="min-h-11 self-start items-center justify-center rounded-(--radius) border border-border px-5 py-2"
            >
              <Text class="text-base text-foreground">重试</Text>
            </View>
          </If>

          <If
            when={
              !placeActivitiesLoading() &&
              placeActivitiesError() === null &&
              activities.length === 0
            }
          >
            <View testID="place-empty" class="gap-3 rounded-(--radius) border border-border p-4">
              <Text class="text-base font-medium text-foreground">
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
                  class="min-h-11 items-center justify-center rounded-(--radius) border border-border px-4 py-2"
                >
                  <Text class="text-sm text-foreground">{ACTION_COPY.placeSeeOtherPlaces}</Text>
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
                  class="min-h-11 items-center justify-center rounded-(--radius) bg-primary px-4 py-2"
                >
                  <Text class="text-sm text-primary-foreground">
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
                class="min-h-11 items-center justify-center rounded-(--radius) border border-border px-5 py-3"
              >
                <Text class="text-sm text-foreground">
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
    return (
      <View class="gap-4">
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
            class="min-h-11 self-start items-center justify-center rounded-(--radius) border border-border px-5 py-2"
          >
            <Text class="text-base text-foreground">重试</Text>
          </View>
        </If>

        <If when={!loading() && loadError() === null && current !== null}>
          <View class="gap-1">
            <Text class="text-sm text-muted-foreground">
              {`活动详情 / ${activityTypeLabel(current?.type ?? "")}`}
            </Text>
            <Text testID="activity-title" class="text-2xl font-semibold text-foreground">
              {current?.title ?? ""}
            </Text>
          </View>

          <View class="flex-row flex-wrap items-center gap-2">
            <View class="rounded-full bg-muted px-3 py-1">
              <Text testID="activity-lifecycle" class="text-xs font-medium text-foreground">
                {lifecycleLabel(lifecycle)}
              </Text>
            </View>
            <View class="rounded-full bg-muted px-3 py-1">
              <Text testID="activity-going" class="text-xs text-foreground">
                {`${current?.going_count ?? 0} / ${current?.capacity ?? 0} 人同行`}
              </Text>
            </View>
            <If when={(current?.lifecycle === "pending_confirmation" && (current?.spots_left ?? 0) <= 0) === true}>
              <View class="rounded-full bg-muted px-3 py-1">
                <Text testID="activity-full-badge" class="text-xs text-foreground">
                  已满员
                </Text>
              </View>
            </If>
          </View>

          <If when={lifecycleDescription(lifecycle).length > 0}>
            <Text testID="activity-lifecycle-note" class="text-sm text-muted-foreground">
              {lifecycleDescription(lifecycle)}
            </Text>
          </If>

          <Text testID="activity-spots" class="text-sm text-muted-foreground">
            {current ? detailSpotsText(current) : ""}
          </Text>

          <View class="gap-1 rounded-(--radius) bg-muted p-4">
            <Text testID="activity-date" class="text-sm text-muted-foreground">
              {activityDateLine(current?.starts_at ?? "", timezone)}
            </Text>
            <Text testID="activity-time" class="text-lg font-semibold text-foreground">
              {activityTimeRange(
                current?.starts_at ?? "",
                current?.ends_at ?? "",
                timezone,
              )}
            </Text>
            <View class="flex-row gap-2">
              <Text class="text-sm text-muted-foreground">主地点</Text>
              <Text testID="activity-location" class="flex-1 text-sm text-foreground">
                {current?.primary_location.name ?? ""}
              </Text>
            </View>
            <If when={(current?.primary_location.address ?? "").length > 0}>
              <Text testID="activity-address" class="text-xs text-muted-foreground">
                {current?.primary_location.address ?? ""}
              </Text>
            </If>
          </View>

          <View class="gap-1">
            <Text class="text-sm font-medium text-muted-foreground">路线与说明</Text>
            <Text testID="activity-description" class="text-base text-foreground">
              {current && current.description.length > 0
                ? current.description
                : "发起人还没有补充说明。"}
            </Text>
          </View>

          <If when={(current?.tags ?? []).length > 0}>
            <View class="flex-row flex-wrap gap-2">
              <Each of={current?.tags ?? []} key={(entry) => entry.id}>
                {(entry) => (
                  <View class="rounded-full bg-muted px-3 py-1">
                    <Text class="text-xs text-foreground">{entry().name}</Text>
                  </View>
                )}
              </Each>
            </View>
          </If>

          <View class="flex-row items-center justify-between gap-2">
            <Text testID="activity-host" class="text-sm text-muted-foreground">
              {`发起人　${current?.host.nickname ?? ""}`}
            </Text>
            <View
              testID="share-activity"
              role="button"
              onPress={openShare}
              class="min-h-11 flex-row items-center rounded-(--radius) px-2 py-1"
            >
              <Text class="text-sm text-foreground underline">分享活动 ↗</Text>
            </View>
          </View>

          <If when={notice() !== null}>
            <Text testID="notice" class="text-base text-foreground">
              {notice() ?? ""}
            </Text>
          </If>
          <If when={actionError() !== null}>
            <Text testID="action-error" class="text-base text-destructive">
              {actionError() ?? ""}
            </Text>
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
                      });
                    }
                  }}
                  class="min-h-11 w-full items-center justify-center rounded-(--radius) bg-primary px-5 py-3 active:bg-primary/90"
                >
                  <Text class="text-base text-primary-foreground">加入活动</Text>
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
                  class="min-h-11 self-start items-center justify-center rounded-(--radius) border border-border px-4 py-2"
                >
                  <Text class="text-sm text-foreground">看看其他活动</Text>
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
                  class="min-h-11 w-full items-center justify-center rounded-(--radius) bg-primary px-5 py-3 active:bg-primary/90"
                >
                  <Text class="text-base text-primary-foreground">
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
                    class="min-h-11 self-start items-center justify-center rounded-(--radius) border border-border px-4 py-2"
                  >
                    <Text class="text-sm text-foreground">看看其他活动</Text>
                  </View>
                </If>
              </If>
            </View>
          </If>

          <If when={viewer !== null && viewer.joined === true && current !== null}>
            <View class="gap-2">
              <Text testID="joined-status" class="text-base font-medium text-foreground">
                {current ? joinedStatusText(current) : ""}
              </Text>
              <If when={viewer?.role !== "host"}>
                <Text class="text-sm text-muted-foreground">
                  {lifecycle === "pending_confirmation"
                    ? ACTION_COPY.memberNote
                    : lifecycleDescription(lifecycle)}
                </Text>
                <If
                  when={
                    viewer?.can_read_group === true && viewer?.conversation_id !== null
                  }
                >
                  <View
                    testID="enter-group"
                    role="button"
                    onPress={() => navigate({ name: "messages" })}
                    class="min-h-11 w-full items-center justify-center rounded-(--radius) bg-primary px-5 py-3 active:bg-primary/90"
                  >
                    <Text class="text-base text-primary-foreground">{ACTION_COPY.enterGroup}</Text>
                  </View>
                </If>
                <If when={viewer?.can_leave === true}>
                  <View
                    testID="leave"
                    role="button"
                    accessibilityState={{ disabled: busy() }}
                    onPress={() => openConfirm({ kind: "leave" })}
                    class="min-h-11 w-full items-center justify-center rounded-(--radius) border border-border px-5 py-3"
                  >
                    <Text class="text-base text-foreground">{ACTION_COPY.leave}</Text>
                  </View>
                </If>
              </If>
            </View>
          </If>

          <If when={viewer?.role === "host"}>
            <View class="gap-2 rounded-(--radius) border border-border p-4">
              <Text class="text-base font-semibold text-foreground">{ACTION_COPY.hostManageTitle}</Text>
              <Text class="text-sm text-muted-foreground">
                {`${current?.going_count ?? 0} / ${current?.capacity ?? 0} 人 · 仅发起人可管理`}
              </Text>
              <If when={viewer?.can_edit === true}>
                <View
                  testID="edit-activity"
                  role="button"
                  onPress={() => {
                    const id = current?.id;
                    if (id) navigate({ name: "activity_edit", id });
                  }}
                  class="min-h-11 w-full items-center justify-center rounded-(--radius) border border-border px-5 py-3"
                >
                  <Text class="text-base text-foreground">{ACTION_COPY.editActivity}</Text>
                </View>
              </If>
              <If when={viewer?.can_confirm === true}>
                <View
                  testID="confirm"
                  role="button"
                  accessibilityState={{ disabled: busy() }}
                  onPress={() => openConfirm({ kind: "confirm" })}
                  class="min-h-11 w-full items-center justify-center rounded-(--radius) bg-primary px-5 py-3 active:bg-primary/90"
                >
                  <Text class="text-base text-primary-foreground">
                    {busy() && pendingKind() === "confirm" ? "处理中…" : ACTION_COPY.confirm}
                  </Text>
                </View>
              </If>
              <If when={viewer?.can_cancel === true}>
                <View
                  testID="cancel-activity"
                  role="button"
                  accessibilityState={{ disabled: busy() }}
                  onPress={() => openConfirm({ kind: "cancel" })}
                  class="min-h-11 w-full items-center justify-center rounded-(--radius) border border-destructive px-5 py-3"
                >
                  <Text class="text-base text-destructive">
                    {busy() && pendingKind() === "cancel" ? "处理中…" : ACTION_COPY.cancelActivity}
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
            </View>
          </If>

          <If when={viewer?.can_view_members === true}>
            <View class="gap-2">
              <Text class="text-lg font-semibold text-foreground">{ACTION_COPY.membersTitle}</Text>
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
                  class="min-h-11 self-start items-center justify-center rounded-(--radius) border border-border px-4 py-2"
                >
                  <Text class="text-sm text-foreground">重试</Text>
                </View>
              </If>
              <View role="list" class="gap-2">
                <Each of={members()} key={(entry) => entry.user_id}>
                  {(entry) => {
                    const member = entry();
                    return (
                      <View
                        testID={`member-${member.user_id}`}
                        class="flex-row items-center justify-between gap-2 rounded-(--radius) border border-border px-3 py-2"
                      >
                        <View class="flex-row items-center gap-2">
                          <View class="h-8 w-8 items-center justify-center rounded-full bg-muted">
                            <Text class="text-xs font-medium text-foreground">
                              {member.nickname.slice(0, 1)}
                            </Text>
                          </View>
                          <View class="gap-0">
                            <Text class="text-sm font-medium text-foreground">
                              {member.nickname}
                            </Text>
                            <Text class="text-xs text-muted-foreground">
                              {member.role === "host" ? ACTION_COPY.hostRole : ACTION_COPY.memberRole}
                            </Text>
                          </View>
                        </View>
                        <If
                          when={
                            viewer?.can_remove_members === true && member.role === "member"
                          }
                        >
                          <View
                            testID={`remove-member-${member.user_id}`}
                            role="button"
                            accessibilityState={{ disabled: busy() }}
                            onPress={() =>
                              openConfirm({
                                kind: "remove",
                                userId: member.user_id,
                                nickname: member.nickname,
                              })
                            }
                            class="min-h-11 items-center justify-center rounded-(--radius) border border-border px-3 py-1"
                          >
                            <Text class="text-sm text-destructive">{ACTION_COPY.remove}</Text>
                          </View>
                        </If>
                      </View>
                    );
                  }}
                </Each>
              </View>
            </View>
          </If>
        </If>
      </View>
    );
  }

  function loginGate(title: string, prompt: string, nextPath: string) {
    return (
      <View class="gap-3">
        <Text role="header" accessibilityLevel={1} class="text-2xl font-semibold text-foreground">
          {title}
        </Text>
        <Text class="text-base text-muted-foreground">{prompt}</Text>
        <View
          testID="require-login"
          role="button"
          onPress={() => navigate({ name: "login", next: nextPath, oauthQuery: null })}
          class="min-h-11 w-full items-center justify-center rounded-(--radius) bg-primary px-5 py-3 active:bg-primary/90"
        >
          <Text class="text-base text-primary-foreground">登录</Text>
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
          <Text class="text-sm font-medium text-foreground">{PUBLISH_COPY.titleLabel}</Text>
          <Input
            testID={`${prefix}-title`}
            value={draftTitle()}
            onChange={(e) => draftTitle.set(e.value)}
            placeholder={PUBLISH_COPY.titlePlaceholder}
            class="h-11 w-full rounded-(--radius) border border-border bg-background px-3 text-base text-foreground"
          />
        </View>

        <View class="gap-1">
          <Text class="text-sm font-medium text-foreground">
            {keyLocked ? EDIT_COPY.lockedLocationLabel : PUBLISH_COPY.locationLabel}
          </Text>
          <If when={keyLocked}>
            <View class="min-h-11 justify-center rounded-(--radius) border border-border bg-muted px-3 py-2">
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
              class="min-h-11 flex-row items-center justify-between rounded-(--radius) border border-border bg-background px-3 py-2"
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
          <Text class="text-sm font-medium text-foreground">
            {keyLocked ? EDIT_COPY.lockedScheduleLabel : PUBLISH_COPY.scheduleLabel}
          </Text>
          <If when={keyLocked}>
            <View class="min-h-11 justify-center rounded-(--radius) border border-border bg-muted px-3 py-2">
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
                class="h-11 flex-1 rounded-(--radius) border border-border bg-background px-3 text-base text-foreground"
              />
              <Input
                testID={`${prefix}-start-time`}
                value={draftStartTime()}
                onChange={(e) => draftStartTime.set(e.value)}
                placeholder={PUBLISH_COPY.startTimePlaceholder}
                class="h-11 w-[130px] rounded-(--radius) border border-border bg-background px-3 text-base text-foreground"
              />
            </View>
            <View class="flex-row gap-2">
              <Input
                testID={`${prefix}-end-date`}
                value={draftEndDate()}
                onChange={(e) => draftEndDate.set(e.value)}
                placeholder={PUBLISH_COPY.endDatePlaceholder}
                class="h-11 flex-1 rounded-(--radius) border border-border bg-background px-3 text-base text-foreground"
              />
              <Input
                testID={`${prefix}-end-time`}
                value={draftEndTime()}
                onChange={(e) => draftEndTime.set(e.value)}
                placeholder={PUBLISH_COPY.endTimePlaceholder}
                class="h-11 w-[130px] rounded-(--radius) border border-border bg-background px-3 text-base text-foreground"
              />
            </View>
          </If>
        </View>

        <View class="gap-1">
          <Text class="text-sm font-medium text-foreground">{PUBLISH_COPY.capacityLabel}</Text>
          <Input
            testID={`${prefix}-capacity`}
            value={draftCapacity()}
            onChange={(e) => draftCapacity.set(e.value)}
            placeholder={PUBLISH_COPY.capacityPlaceholder}
            keyboardType="number-pad"
            class="h-11 w-full rounded-(--radius) border border-border bg-background px-3 text-base text-foreground"
          />
        </View>

        <View class="gap-2">
          <Text class="text-sm font-medium text-foreground">{PUBLISH_COPY.typeLabel}</Text>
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
                      ? "min-h-11 items-center justify-center rounded-full border border-primary bg-primary px-4 py-2"
                      : "min-h-11 items-center justify-center rounded-full border border-border px-4 py-2"
                  }
                >
                  <Text
                    class={
                      draftType() === entry().value
                        ? "text-sm text-primary-foreground"
                        : "text-sm text-foreground"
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
                      ? "min-h-11 items-center justify-center rounded-full border border-primary bg-primary px-4 py-2"
                      : "min-h-11 items-center justify-center rounded-full border border-border px-4 py-2"
                  }
                >
                  <Text
                    class={
                      draftTagIds().includes(entry().id)
                        ? "text-sm text-primary-foreground"
                        : "text-sm text-foreground"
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
            class="min-h-11 flex-row items-center gap-2 self-start rounded-(--radius) border border-border px-3 py-2"
          >
            <Text class="text-base text-foreground">
              {draftMultiStop() ? "☑" : "☐"}
            </Text>
            <Text class="text-base text-foreground">{PUBLISH_COPY.multiStopLabel}</Text>
          </View>
          <Text class="text-xs text-muted-foreground">{PUBLISH_COPY.multiStopHint}</Text>
        </View>

        <View class="gap-1">
          <Text class="text-sm font-medium text-foreground">{PUBLISH_COPY.descriptionLabel}</Text>
          <Input
            testID={`${prefix}-description`}
            value={draftDescription()}
            onChange={(e) => draftDescription.set(e.value)}
            placeholder={PUBLISH_COPY.descriptionPlaceholder}
            multiline={true}
            class="min-h-24 w-full rounded-(--radius) border border-border bg-background px-3 py-2 text-base text-foreground"
          />
        </View>
      </View>
    );
  }

  function draftSummaryCard(prefix: string, value: ValidDraft, timezone: string) {
    return (
      <View testID={`${prefix}-summary`} class="gap-2 rounded-(--radius) border border-border p-4">
        <Text testID={`${prefix}-summary-title`} class="text-lg font-semibold text-foreground">
          {value.title}
        </Text>
        <Text testID={`${prefix}-summary-description`} class="text-base text-foreground">
          {value.description.length > 0 ? value.description : PUBLISH_COPY.noDescription}
        </Text>
        <Text testID={`${prefix}-summary-date`} class="text-sm text-muted-foreground">
          {activityDateLine(value.starts_at, timezone)}
        </Text>
        <Text testID={`${prefix}-summary-time`} class="text-base font-semibold text-foreground">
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
        <View testID={`${prefix}-error`} class="gap-1 rounded-(--radius) border border-destructive p-3">
          <Text class="text-base font-medium text-destructive">{error?.title ?? ""}</Text>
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
              class="min-h-11 self-start items-center justify-center rounded-(--radius) border border-border px-4 py-2"
            >
              <Text class="text-sm text-foreground">{EDIT_COPY.reload}</Text>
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
        <Text class="text-sm text-muted-foreground">{PUBLISH_COPY.formEyebrow}</Text>
        <Text role="header" accessibilityLevel={1} class="text-2xl font-semibold text-foreground">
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
            class="min-h-11 w-full items-center justify-center rounded-(--radius) bg-primary px-5 py-3 active:bg-primary/90"
          >
            <Text class="text-base text-primary-foreground">{PUBLISH_COPY.next}</Text>
          </View>
          <View
            testID="publish-cancel"
            role="button"
            onPress={() => navigate({ name: "trips" })}
            class="min-h-11 w-full items-center justify-center rounded-(--radius) border border-border px-5 py-3"
          >
            <Text class="text-base text-foreground">{PUBLISH_COPY.cancel}</Text>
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
        <Text class="text-sm text-muted-foreground">{PUBLISH_COPY.reviewEyebrow}</Text>
        <Text role="header" accessibilityLevel={1} class="text-2xl font-semibold text-foreground">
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
            class="min-h-11 w-full items-center justify-center rounded-(--radius) bg-primary px-5 py-3 active:bg-primary/90"
          >
            <Text class="text-base text-primary-foreground">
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
            class="min-h-11 w-full items-center justify-center rounded-(--radius) border border-border px-5 py-3"
          >
            <Text class="text-base text-foreground">{PUBLISH_COPY.back}</Text>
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
        <Text class="text-sm text-muted-foreground">{PUBLISH_COPY.successEyebrow}</Text>
        <Text
          testID="publish-success-title"
          role="header"
          accessibilityLevel={1}
          class="text-2xl font-semibold text-foreground"
        >
          {PUBLISH_COPY.successTitle}
        </Text>
        <Text testID="publish-success-body" class="text-base text-muted-foreground">
          {PUBLISH_COPY.successBody}
        </Text>
        <View testID="publish-success-summary" class="gap-2 rounded-(--radius) border border-border p-4">
          <Text class="text-lg font-semibold text-foreground">{created?.title ?? ""}</Text>
          <Text class="text-sm text-muted-foreground">
            {activityDateLine(created?.starts_at ?? "", timezone)}
          </Text>
          <Text class="text-base font-semibold text-foreground">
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
            class="min-h-11 w-full items-center justify-center rounded-(--radius) bg-primary px-5 py-3 active:bg-primary/90"
          >
            <Text class="text-base text-primary-foreground">{PUBLISH_COPY.manage}</Text>
          </View>
          <View
            testID="publish-view"
            role="button"
            onPress={() => {
              const id = publishResult()?.id;
              if (id) navigate({ name: "activity", id });
            }}
            class="min-h-11 w-full items-center justify-center rounded-(--radius) border border-border px-5 py-3"
          >
            <Text class="text-base text-foreground">{PUBLISH_COPY.viewPublic}</Text>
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
          <Text class="text-sm text-muted-foreground">{EDIT_COPY.eyebrow}</Text>
          <Text role="header" accessibilityLevel={1} class="text-2xl font-semibold text-foreground">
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
            class="min-h-11 w-full items-center justify-center rounded-(--radius) border border-border px-5 py-3"
          >
            <Text class="text-base text-foreground">{EDIT_COPY.backToActivity}</Text>
          </View>
        </View>
      );
    }
    if (editStep() === "review") return editReviewContent();
    const original = editOriginal();
    return (
      <View class="gap-4">
        <Text class="text-sm text-muted-foreground">{EDIT_COPY.eyebrow}</Text>
        <Text role="header" accessibilityLevel={1} class="text-2xl font-semibold text-foreground">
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
            class="min-h-11 w-full items-center justify-center rounded-(--radius) bg-primary px-5 py-3 active:bg-primary/90"
          >
            <Text class="text-base text-primary-foreground">{EDIT_COPY.next}</Text>
          </View>
          <View
            testID="edit-cancel"
            role="button"
            onPress={() => {
              if (original !== null) navigate({ name: "activity", id: original.id });
              else navigate({ name: "trips" });
            }}
            class="min-h-11 w-full items-center justify-center rounded-(--radius) border border-border px-5 py-3"
          >
            <Text class="text-base text-foreground">{EDIT_COPY.cancel}</Text>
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
            class="min-h-11 w-full items-center justify-center rounded-(--radius) border border-border px-5 py-3"
          >
            <Text class="text-base text-foreground">{EDIT_COPY.back}</Text>
          </View>
        </View>
      );
    }
    const value = checked.value;
    const labels = changedFieldLabels(original, value);
    const descriptionChanged = value.description !== original.description;
    return (
      <View class="gap-4">
        <Text class="text-sm text-muted-foreground">{EDIT_COPY.reviewEyebrow}</Text>
        <Text role="header" accessibilityLevel={1} class="text-2xl font-semibold text-foreground">
          {EDIT_COPY.reviewTitle}
        </Text>
        <View testID="edit-diff" class="gap-2 rounded-(--radius) border border-border p-4">
          <Text class="text-base font-medium text-foreground">
            {`${EDIT_COPY.changedPrefix}${labels.join("、")}`}
          </Text>
          <Text class="text-xs text-muted-foreground">{EDIT_COPY.unchangedNote}</Text>
        </View>
        <If when={descriptionChanged}>
          <View class="gap-1 rounded-(--radius) bg-muted p-4">
            <Text class="text-xs text-muted-foreground">{EDIT_COPY.originalDescription}</Text>
            <Text testID="edit-old-description" class="text-base text-foreground">
              {original.description.length > 0 ? original.description : PUBLISH_COPY.noDescription}
            </Text>
          </View>
          <View class="gap-1 rounded-(--radius) bg-muted p-4">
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
            class="min-h-11 w-full items-center justify-center rounded-(--radius) bg-primary px-5 py-3 active:bg-primary/90"
          >
            <Text class="text-base text-primary-foreground">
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
            class="min-h-11 w-full items-center justify-center rounded-(--radius) border border-border px-5 py-3"
          >
            <Text class="text-base text-foreground">{EDIT_COPY.back}</Text>
          </View>
          <View
            testID="edit-discard"
            role="button"
            onPress={() => navigate({ name: "activity", id: original.id })}
            class="min-h-11 w-full items-center justify-center rounded-(--radius) border border-border px-5 py-3"
          >
            <Text class="text-base text-foreground">{EDIT_COPY.discard}</Text>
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
        class="gap-1 rounded-(--radius) border border-border bg-background p-4"
      >
        <Text testID={`trip-date-${item.id}`} class="text-xs text-muted-foreground">
          {tripDateLabel(item.starts_at, timezone)}
        </Text>
        <Text testID={`trip-title-${item.id}`} class="text-base font-semibold text-foreground">
          {item.title}
        </Text>
        <Text class="text-sm text-muted-foreground">
          {`${activityTimeRange(item.starts_at, item.ends_at, timezone)} · ${item.primary_location.name}`}
        </Text>
        <Text testID={`trip-status-${item.id}`} class="text-sm text-foreground">
          {tripStatusText(item)}
        </Text>
        <Text class="text-sm text-muted-foreground">{TRIPS_COPY.viewDetail}</Text>
      </View>
    );
  }

  function messagesContent() {
    return (
      <View class="gap-4">
        <Text class="text-sm text-muted-foreground">消息 / 站内消息</Text>
        <Text role="header" accessibilityLevel={1} class="text-2xl font-semibold text-foreground">
          消息
        </Text>
        <View testID="messages-empty" class="gap-2 rounded-(--radius) border border-border p-4">
          <Text class="text-base font-medium text-foreground">{ACTION_COPY.messagesEmptyTitle}</Text>
          <Text class="text-sm text-muted-foreground">{ACTION_COPY.messagesEmptyBody}</Text>
        </View>
      </View>
    );
  }

  function tripsContent() {
    const past = tripsWhen() === "past";
    const items = tripsItems();
    return (
      <View class="gap-4">
        <Text class="text-sm text-muted-foreground">
          {past ? TRIPS_COPY.eyebrowPast : TRIPS_COPY.eyebrowUpcoming}
        </Text>
        <Text role="header" accessibilityLevel={1} class="text-2xl font-semibold text-foreground">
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
                ? "min-h-11 flex-1 items-center justify-center rounded-(--radius) bg-primary px-3 py-2"
                : "min-h-11 flex-1 items-center justify-center rounded-(--radius) border border-border px-3 py-2"
            }
          >
            <Text
              class={
                !past
                  ? "text-sm font-semibold text-primary-foreground"
                  : "text-sm text-foreground"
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
                ? "min-h-11 flex-1 items-center justify-center rounded-(--radius) bg-primary px-3 py-2"
                : "min-h-11 flex-1 items-center justify-center rounded-(--radius) border border-border px-3 py-2"
            }
          >
            <Text
              class={
                past
                  ? "text-sm font-semibold text-primary-foreground"
                  : "text-sm text-foreground"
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
                ? "min-h-11 items-center justify-center rounded-full border border-primary bg-primary px-4 py-2"
                : "min-h-11 items-center justify-center rounded-full border border-border px-4 py-2"
            }
          >
            <Text
              class={
                tripsRole() === null ? "text-sm text-primary-foreground" : "text-sm text-foreground"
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
                ? "min-h-11 items-center justify-center rounded-full border border-primary bg-primary px-4 py-2"
                : "min-h-11 items-center justify-center rounded-full border border-border px-4 py-2"
            }
          >
            <Text
              class={
                tripsRole() === "joined"
                  ? "text-sm text-primary-foreground"
                  : "text-sm text-foreground"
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
                ? "min-h-11 items-center justify-center rounded-full border border-primary bg-primary px-4 py-2"
                : "min-h-11 items-center justify-center rounded-full border border-border px-4 py-2"
            }
          >
            <Text
              class={
                tripsRole() === "hosted"
                  ? "text-sm text-primary-foreground"
                  : "text-sm text-foreground"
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
          class="min-h-11 w-full items-center justify-center rounded-(--radius) bg-primary px-5 py-3 active:bg-primary/90"
        >
          <Text class="text-base text-primary-foreground">{TRIPS_COPY.newActivity}</Text>
        </View>

        <If when={tripsLoading() && items.length === 0}>
          <Text testID="trips-loading" class="text-base text-muted-foreground">
            {TRIPS_COPY.loading}
          </Text>
        </If>

        <If when={tripsError() !== null && items.length === 0}>
          <View testID="trips-error" class="gap-2 rounded-(--radius) border border-destructive p-4">
            <Text class="text-base text-destructive">{tripsError() ?? ""}</Text>
            <View
              testID="trips-retry"
              role="button"
              onPress={() => {
                void loadTrips(true);
              }}
              class="min-h-11 self-start items-center justify-center rounded-(--radius) border border-border px-4 py-2"
            >
              <Text class="text-sm text-foreground">{TRIPS_COPY.retry}</Text>
            </View>
          </View>
        </If>

        <If when={!tripsLoading() && tripsError() === null && items.length === 0}>
          <View testID="trips-empty" class="gap-2 rounded-(--radius) border border-border p-4">
            <Text class="text-base font-medium text-foreground">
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
                  class="min-h-11 flex-1 items-center justify-center rounded-(--radius) border border-border px-4 py-2"
                >
                  <Text class="text-sm text-foreground">{TRIPS_COPY.emptyDiscover}</Text>
                </View>
                <View
                  testID="trips-empty-publish"
                  role="button"
                  onPress={() => navigate({ name: "publish" })}
                  class="min-h-11 flex-1 items-center justify-center rounded-(--radius) bg-primary px-4 py-2"
                >
                  <Text class="text-sm text-primary-foreground">{TRIPS_COPY.emptyPublish}</Text>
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
            <View class="gap-2 rounded-(--radius) border border-destructive p-3">
              <Text class="text-sm text-destructive">{tripsError() ?? ""}</Text>
              <View
                testID="trips-load-more-retry"
                role="button"
                onPress={() => {
                  void loadTrips(false);
                }}
                class="min-h-11 self-start items-center justify-center rounded-(--radius) border border-border px-4 py-2"
              >
                <Text class="text-sm text-foreground">{TRIPS_COPY.retry}</Text>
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
              class="min-h-11 w-full items-center justify-center rounded-(--radius) border border-border px-5 py-3"
            >
              <Text class="text-sm text-foreground">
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

  function meContent() {
    const profile = me();
    const displayName = profile?.nickname ?? profile?.name ?? session()?.nickname ?? session()?.name ?? null;
    const email = profile?.email ?? session()?.email ?? null;
    return (
      <View class="gap-4">
        <Text class="text-sm text-muted-foreground">{ME_COPY.eyebrow}</Text>
        <Text role="header" accessibilityLevel={1} class="text-2xl font-semibold text-foreground">
          {ME_COPY.title}
        </Text>
        <View class="flex-row items-center gap-3 rounded-(--radius) border border-border p-4">
          <View class="h-10 w-10 items-center justify-center rounded-full bg-primary">
            <Text class="text-base font-semibold text-primary-foreground">{accountInitial()}</Text>
          </View>
          <View class="gap-0">
            <Text testID="me-nickname" class="text-base font-semibold text-foreground">
              {displayName ?? accountNickname()}
            </Text>
            <Text testID="me-status" class="text-sm text-muted-foreground">
              {`已登录 · ${cityName()}`}
            </Text>
            <If when={email !== null}>
              <Text testID="me-email" class="text-sm text-muted-foreground">
                {email ?? ""}
              </Text>
            </If>
          </View>
        </View>

        <If when={meLoading() && profile === null}>
          <Text testID="me-loading" class="text-base text-muted-foreground">
            {ME_COPY.loading}
          </Text>
        </If>

        <If when={meError() !== null && profile === null}>
          <View testID="me-error" class="gap-2 rounded-(--radius) border border-destructive p-4">
            <Text class="text-base text-destructive">{meError() ?? ""}</Text>
            <View
              testID="me-retry"
              role="button"
              onPress={() => {
                void loadMe();
              }}
              class="min-h-11 self-start items-center justify-center rounded-(--radius) border border-border px-4 py-2"
            >
              <Text class="text-sm text-foreground">{ME_COPY.retry}</Text>
            </View>
          </View>
        </If>

        <If when={profile !== null && profile?.email_verified === false}>
          <View testID="me-unverified" class="gap-1 rounded-(--radius) border border-border p-4">
            <Text class="text-base font-medium text-foreground">{ME_COPY.unverifiedTitle}</Text>
            <Text class="text-sm text-muted-foreground">{ME_COPY.unverifiedBody}</Text>
          </View>
        </If>

        <If when={profile !== null}>
          <View testID="profile-form" class="gap-4 rounded-(--radius) border border-border p-4">
            <Text class="text-lg font-semibold text-foreground">{ME_COPY.editTitle}</Text>
            <View class="gap-1">
              <Text class="text-sm font-medium text-foreground">{ME_COPY.nicknameLabel}</Text>
              <Input
                testID="profile-nickname"
                value={profileNickname()}
                onChange={(e) => profileNickname.set(e.value)}
                placeholder={ME_COPY.nicknamePlaceholder}
                class="h-11 w-full rounded-(--radius) border border-border bg-background px-3 text-base text-foreground"
              />
            </View>
            <View class="gap-1">
              <Text class="text-sm font-medium text-foreground">{ME_COPY.bioLabel}</Text>
              <Input
                testID="profile-bio"
                value={profileBio()}
                onChange={(e) => profileBio.set(e.value)}
                placeholder={ME_COPY.bioPlaceholder}
                multiline={true}
                class="min-h-24 w-full rounded-(--radius) border border-border bg-background px-3 py-2 text-base text-foreground"
              />
            </View>
            <View class="gap-2">
              <Text class="text-sm font-medium text-foreground">{ME_COPY.genderLabel}</Text>
              <View class="flex-row flex-wrap gap-2">
                <View
                  testID="profile-gender-none"
                  role="button"
                  accessibilityState={{ selected: profileGender() === "" }}
                  onPress={() => profileGender.set("")}
                  class={
                    profileGender() === ""
                      ? "min-h-11 items-center justify-center rounded-full border border-primary bg-primary px-4 py-2"
                      : "min-h-11 items-center justify-center rounded-full border border-border px-4 py-2"
                  }
                >
                  <Text
                    class={
                      profileGender() === ""
                        ? "text-sm text-primary-foreground"
                        : "text-sm text-foreground"
                    }
                  >
                    {ME_COPY.genderNone}
                  </Text>
                </View>
                <View
                  testID="profile-gender-male"
                  role="button"
                  accessibilityState={{ selected: profileGender() === "male" }}
                  onPress={() => profileGender.set("male")}
                  class={
                    profileGender() === "male"
                      ? "min-h-11 items-center justify-center rounded-full border border-primary bg-primary px-4 py-2"
                      : "min-h-11 items-center justify-center rounded-full border border-border px-4 py-2"
                  }
                >
                  <Text
                    class={
                      profileGender() === "male"
                        ? "text-sm text-primary-foreground"
                        : "text-sm text-foreground"
                    }
                  >
                    {ME_COPY.genderMale}
                  </Text>
                </View>
                <View
                  testID="profile-gender-female"
                  role="button"
                  accessibilityState={{ selected: profileGender() === "female" }}
                  onPress={() => profileGender.set("female")}
                  class={
                    profileGender() === "female"
                      ? "min-h-11 items-center justify-center rounded-full border border-primary bg-primary px-4 py-2"
                      : "min-h-11 items-center justify-center rounded-full border border-border px-4 py-2"
                  }
                >
                  <Text
                    class={
                      profileGender() === "female"
                        ? "text-sm text-primary-foreground"
                        : "text-sm text-foreground"
                    }
                  >
                    {ME_COPY.genderFemale}
                  </Text>
                </View>
                <View
                  testID="profile-gender-other"
                  role="button"
                  accessibilityState={{ selected: profileGender() === "other" }}
                  onPress={() => profileGender.set("other")}
                  class={
                    profileGender() === "other"
                      ? "min-h-11 items-center justify-center rounded-full border border-primary bg-primary px-4 py-2"
                      : "min-h-11 items-center justify-center rounded-full border border-border px-4 py-2"
                  }
                >
                  <Text
                    class={
                      profileGender() === "other"
                        ? "text-sm text-primary-foreground"
                        : "text-sm text-foreground"
                    }
                  >
                    {ME_COPY.genderOther}
                  </Text>
                </View>
              </View>
            </View>
            <If when={profileError() !== null}>
              <Text testID="profile-error" class="text-sm text-destructive">
                {profileError() ?? ""}
              </Text>
            </If>
            <If when={profileNotice() !== null}>
              <Text testID="profile-notice" class="text-sm text-foreground">
                {profileNotice() ?? ""}
              </Text>
            </If>
            <View
              testID="profile-save"
              role="button"
              accessibilityState={{ disabled: profileSaving() }}
              onPress={() => {
                void saveProfile();
              }}
              class="min-h-11 w-full items-center justify-center rounded-(--radius) bg-primary px-5 py-3 active:bg-primary/90"
            >
              <Text class="text-base text-primary-foreground">
                {profileSaving() ? ME_COPY.saving : ME_COPY.save}
              </Text>
            </View>
          </View>
        </If>

        <View class="gap-2">
          <View
            testID="sign-out"
            role="button"
            onPress={() => confirmDialog.set({ kind: "signout" })}
            class="min-h-11 w-full items-center justify-center rounded-(--radius) border border-border px-5 py-3"
          >
            <Text class="text-base text-foreground">{ME_COPY.signOut}</Text>
          </View>
          <Text class="text-xs text-muted-foreground">{ME_COPY.signOutNote}</Text>
        </View>
      </View>
    );
  }

  function protectedContent(kind: "trips" | "messages" | "me") {
    if (session() === null) {
      const title = kind === "trips" ? "我的行程" : kind === "messages" ? "消息" : "我的";
      return (
        <View class="gap-3">
          <Text role="header" accessibilityLevel={1} class="text-2xl font-semibold text-foreground">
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
                next: cur.name === kind ? routeToPath(cur) : "/",
                oauthQuery: null,
              });
            }}
            class="min-h-11 w-full items-center justify-center rounded-(--radius) bg-primary px-5 py-3 active:bg-primary/90"
          >
            <Text class="text-base text-primary-foreground">登录</Text>
          </View>
        </View>
      );
    }
    if (kind === "messages") return messagesContent();
    if (kind === "trips") return tripsContent();
    return meContent();
  }

  function renderTabItems(vertical: boolean) {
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
                vertical
                  ? selectedTab() === tab.key
                    ? "min-h-11 flex-row items-center rounded-(--radius) bg-primary px-4 py-3"
                    : "min-h-11 flex-row items-center rounded-(--radius) px-4 py-3"
                  : selectedTab() === tab.key
                    ? "min-h-11 flex-1 items-center justify-center rounded-(--radius) bg-primary px-2 py-2"
                    : "min-h-11 flex-1 items-center justify-center rounded-(--radius) px-2 py-2"
              }
            >
              <Text
                class={
                  selectedTab() === tab.key
                    ? "text-sm font-semibold text-primary-foreground"
                    : "text-sm text-muted-foreground"
                }
              >
                {tab.label}
              </Text>
            </View>
          );
        }}
      </Each>
    );
  }

  function pageContent() {
    const cur = route();
    if (cur.name === "discover") {
      if (!narrow()) {
        return (
          <View testID="discover-split" class="flex-1 flex-row">
            <View testID="discover-list-pane" class="w-[380px] border-r border-border">
              <Scroll testID="discover-list-scroll" class="flex-1" contentClass="p-5">
                <View class="w-full gap-4">{discoverListContent()}</View>
              </Scroll>
            </View>
            <View testID="discover-detail-pane" class="flex-1">
              <Scroll testID="discover-detail-scroll" class="flex-1" contentClass="p-5">
                <View class="w-full max-w-[560px] self-center gap-4">
                  <If when={selectedActivityId() === null}>
                    <View testID="discover-guide" class="gap-2 rounded-(--radius) border border-border p-5">
                      <Text class="text-lg font-semibold text-foreground">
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
            <View testID="places-list-pane" class="w-[380px] border-r border-border">
              <Scroll testID="places-list-scroll" class="flex-1" contentClass="p-5">
                <View class="w-full gap-4">{placesListContent()}</View>
              </Scroll>
            </View>
            <View testID="places-detail-pane" class="flex-1">
              <Scroll testID="places-detail-scroll" class="flex-1" contentClass="p-5">
                <View class="w-full max-w-[560px] self-center gap-4">
                  <If when={selectedPlaceId() === null}>
                    <View testID="places-guide" class="gap-2 rounded-(--radius) border border-border p-5">
                      <Text class="text-lg font-semibold text-foreground">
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
    if (cur.name === "trips" || cur.name === "messages" || cur.name === "me") {
      return (
        <Scroll testID={`${cur.name}-scroll`} class="flex-1" contentClass="p-5">
          <View class="w-full max-w-[560px] self-center gap-4">{protectedContent(cur.name)}</View>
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
    const oauthQuery = cur.name === "login" ? cur.oauthQuery : null;
    const next = cur.name === "login" ? cur.next : "/";
    const targetRoute = oauthQuery === null ? parseRoute(next) : null;
    const targetActivity = targetRoute !== null && targetRoute.name === "activity";
    const summary = loginSummary();
    const isOAuth = oauthQuery !== null;
    return (
      <View testID="login-page" class="w-full max-w-[560px] self-center flex-1 gap-4 p-5">
        <Text class="text-2xl font-semibold text-foreground">GoMate</Text>

        <If when={isOAuth}>
          <View class="gap-3">
            <Text
              testID="login-title"
              role="header"
              accessibilityLevel={1}
              class="text-xl font-semibold text-foreground"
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
              class="h-11 w-full rounded-(--radius) border border-border bg-background px-3 text-base text-foreground"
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
              class="h-11 w-full rounded-(--radius) border border-border bg-background px-3 text-base text-foreground"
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
              class="min-h-11 w-full items-center justify-center rounded-(--radius) bg-primary px-5 py-3 active:bg-primary/90"
            >
              <Text class="text-base text-primary-foreground">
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
              <Text class="text-sm text-muted-foreground">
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
            <Text class="text-sm text-muted-foreground">
              {targetActivity ? "会话 / 保留原活动" : "登录 / 注册"}
            </Text>
            <Text
              testID="login-title"
              role="header"
              accessibilityLevel={1}
              class="text-xl font-semibold text-foreground"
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
              <View testID="login-activity-summary" class="gap-1 rounded-(--radius) bg-muted p-4">
                <Text testID="login-activity-title" class="text-base font-semibold text-foreground">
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
              class="h-11 w-full rounded-(--radius) border border-border bg-background px-3 text-base text-foreground"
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
              class="h-11 w-full rounded-(--radius) border border-border bg-background px-3 text-base text-foreground"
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
              class="min-h-11 w-full items-center justify-center rounded-(--radius) bg-primary px-5 py-3 active:bg-primary/90"
            >
              <Text class="text-base text-primary-foreground">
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
              <Text class="text-sm text-muted-foreground">
                {loginMode() === "sign-in" ? "还没有账号？注册" : "已有账号？登录"}
              </Text>
            </View>
            <View
              testID="back-to-activity"
              role="button"
              onPress={() => navigate(loginBackTarget(next))}
              class="px-2 py-2"
            >
              <Text class="text-sm text-muted-foreground">
                {targetActivity ? ACTION_COPY.loginCancelBack : ACTION_COPY.loginBack}
              </Text>
            </View>
          </View>
        </If>
      </View>
    );
  }

  function renderDialogs() {
    return (
      <View>
        <If when={cityDialogOpen()}>
          <Dialog
            testID="city-dialog"
            open={true}
            role="dialog"
            accessibilityLabel={ACTION_COPY.cityTitle}
            onOpenChange={(event) => {
              if (!event.open) cityDialogOpen.set(false);
            }}
            class="w-full max-w-[420px] gap-4 rounded-(--radius) bg-background p-5"
            backdropClass="bg-black/40"
          >
            <Text
              testID="city-dialog-title"
              role="header"
              accessibilityLevel={1}
              class="text-xl font-semibold text-foreground"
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
                          ? "flex-row items-center justify-between rounded-(--radius) border border-primary bg-muted px-4 py-3"
                          : "flex-row items-center justify-between rounded-(--radius) border border-border px-4 py-3"
                      }
                    >
                      <Text class="text-base text-foreground">{cityDisplayName(city.name)}</Text>
                      <If when={currentCityId() === city.id}>
                        <Text class="text-sm text-muted-foreground">
                          {ACTION_COPY.cityCurrent}
                        </Text>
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
                class="min-h-11 w-full items-center justify-center rounded-(--radius) bg-primary px-5 py-3 active:bg-primary/90"
              >
                <Text class="text-base text-primary-foreground">{ACTION_COPY.cityApply}</Text>
              </View>
              <View
                testID="city-cancel"
                role="button"
                onPress={() => cityDialogOpen.set(false)}
                class="min-h-11 w-full items-center justify-center rounded-(--radius) border border-border px-5 py-3"
              >
                <Text class="text-base text-foreground">取消</Text>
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
            class="w-full max-w-[420px] gap-4 rounded-(--radius) bg-background p-5"
            backdropClass="bg-black/40"
          >
            <Text
              testID="location-dialog-title"
              role="header"
              accessibilityLevel={1}
              class="text-xl font-semibold text-foreground"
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
                        ? "gap-0 rounded-(--radius) border border-primary bg-muted px-4 py-3"
                        : "gap-0 rounded-(--radius) border border-border px-4 py-3"
                    }
                  >
                    <Text class="text-base text-foreground">{entry().name}</Text>
                    <Text class="text-xs text-muted-foreground">{entry().address}</Text>
                  </View>
                )}
              </Each>
            </View>
            <View class="gap-2">
              <View
                testID="location-apply"
                role="button"
                accessibilityState={{ disabled: locationDraft() === null }}
                onPress={applyLocationPicker}
                class="min-h-11 w-full items-center justify-center rounded-(--radius) bg-primary px-5 py-3 active:bg-primary/90"
              >
                <Text class="text-base text-primary-foreground">{PUBLISH_COPY.locationApply}</Text>
              </View>
              <View
                testID="location-cancel"
                role="button"
                onPress={() => locationDialogOpen.set(false)}
                class="min-h-11 w-full items-center justify-center rounded-(--radius) border border-border px-5 py-3"
              >
                <Text class="text-base text-foreground">取消</Text>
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
            class="w-full max-w-[420px] gap-4 rounded-(--radius) bg-background p-5"
            backdropClass="bg-black/40"
          >
            <Text
              testID="confirm-title"
              role="header"
              accessibilityLevel={1}
              class="text-xl font-semibold text-foreground"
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
                  confirmDialog()?.kind === "cancel" ||
                  confirmDialog()?.kind === "remove" ||
                  confirmDialog()?.kind === "signout"
                    ? "min-h-11 w-full items-center justify-center rounded-(--radius) border border-destructive px-5 py-3"
                    : "min-h-11 w-full items-center justify-center rounded-(--radius) bg-primary px-5 py-3 active:bg-primary/90"
                }
              >
                <Text
                  class={
                    confirmDialog()?.kind === "cancel" ||
                    confirmDialog()?.kind === "remove" ||
                    confirmDialog()?.kind === "signout"
                      ? "text-base text-destructive"
                      : "text-base text-primary-foreground"
                  }
                >
                  {confirmActionLabel()}
                </Text>
              </View>
              <View
                testID="confirm-cancel"
                role="button"
                onPress={() => confirmDialog.set(null)}
                class="min-h-11 w-full items-center justify-center rounded-(--radius) border border-border px-5 py-3"
              >
                <Text class="text-base text-foreground">{confirmCancelLabel()}</Text>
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
            class="w-full max-w-[420px] gap-4 rounded-(--radius) bg-background p-5"
            backdropClass="bg-black/40"
          >
            <Text
              testID="share-title"
              role="header"
              accessibilityLevel={1}
              class="text-xl font-semibold text-foreground"
            >
              {ACTION_COPY.shareTitle}
            </Text>
            <Text class="text-sm text-muted-foreground">{ACTION_COPY.shareBody}</Text>
            <View class="rounded-(--radius) bg-muted p-3">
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
                class="min-h-11 w-full items-center justify-center rounded-(--radius) bg-primary px-5 py-3 active:bg-primary/90"
              >
                <Text class="text-base text-primary-foreground">{ACTION_COPY.shareCopy}</Text>
              </View>
              <If when={canSystemShare()}>
                <View
                  testID="share-system"
                  role="button"
                  onPress={() => {
                    void shareSystem();
                  }}
                  class="min-h-11 w-full items-center justify-center rounded-(--radius) border border-border px-5 py-3"
                >
                  <Text class="text-base text-foreground">{ACTION_COPY.shareSystem}</Text>
                </View>
              </If>
              <View
                testID="share-cancel"
                role="button"
                onPress={() => shareOpen.set(false)}
                class="min-h-11 w-full items-center justify-center rounded-(--radius) border border-border px-5 py-3"
              >
                <Text class="text-base text-foreground">{ACTION_COPY.shareCancel}</Text>
              </View>
            </View>
          </Dialog>
        </If>
      </View>
    );
  }

  function renderShell() {
    return (
      <View testID="app-shell" class="flex-1">
        <If when={narrow()}>
          <View testID="shell-narrow" class="flex-1">
            <View
              testID="topbar-narrow"
              class="flex-row items-center justify-between border-b border-border px-5 py-3"
            >
              <Text class="text-base font-semibold text-foreground">GoMate</Text>
              <If when={showNarrowCitySwitch()}>
                <View
                  testID="city-switch"
                  role="button"
                  onPress={openCityDialog}
                  class="flex-row items-center gap-1 rounded-(--radius) px-2 py-1"
                >
                  <Text testID="city-name" class="text-sm text-foreground">
                    {`${cityName()} ⌄`}
                  </Text>
                </View>
              </If>
            </View>
            <View class="flex-1">{pageContent()}</View>
            <View
              testID="bottom-nav"
              role="tablist"
              class="flex-row items-center justify-around gap-1 border-t border-border bg-background px-2 py-2"
            >
              {renderTabItems(false)}
            </View>
          </View>
        </If>
        <If when={!narrow()}>
          <View testID="shell-wide" class="flex-1">
            <View
              testID="topbar-wide"
              class="flex-row items-center gap-4 border-b border-border px-5 py-3"
            >
              <Text class="text-base font-semibold text-foreground">GoMate</Text>
              <View
                testID="city-switch"
                role="button"
                onPress={openCityDialog}
                class="flex-row items-center gap-1 rounded-(--radius) border border-border px-3 py-1"
              >
                <Text testID="city-name" class="text-sm text-foreground">
                  {`${cityName()} ⌄`}
                </Text>
              </View>
              <Text testID="page-title" class="text-lg font-semibold text-foreground">
                {pageTitle()}
              </Text>
            </View>
            <View class="flex-1 flex-row">
              <View
                testID="sidebar"
                class="w-[200px] gap-2 border-r border-border bg-background p-3"
              >
                <View class="flex-1 gap-1" role="tablist">
                  {renderTabItems(true)}
                </View>
                <View testID="sidebar-account" class="gap-2 border-t border-border pt-3">
                  <If when={session() === null}>
                    <View
                      testID="account-login"
                      role="button"
                      onPress={() =>
                        navigate({
                          name: "login",
                          next: publicPathForLogin(),
                          oauthQuery: null,
                        })
                      }
                      class="min-h-11 items-center justify-center rounded-(--radius) border border-border px-4 py-2"
                    >
                      <Text class="text-base text-foreground">登录</Text>
                    </View>
                  </If>
                  <If when={session() !== null}>
                    <View
                      testID="account-profile"
                      role="button"
                      onPress={() => navigate({ name: "me" })}
                      class="flex-row items-center gap-2 rounded-(--radius) px-2 py-2"
                    >
                      <View class="h-8 w-8 items-center justify-center rounded-full bg-primary">
                        <Text class="text-sm font-semibold text-primary-foreground">
                          {accountInitial()}
                        </Text>
                      </View>
                      <View class="flex-1 gap-0">
                        <Text testID="account-nickname" class="text-sm font-medium text-foreground">
                          {accountNickname()}
                        </Text>
                        <Text testID="account-status" class="text-xs text-muted-foreground">
                          {`已登录 · ${cityName()}`}
                        </Text>
                      </View>
                    </View>
                  </If>
                </View>
              </View>
              <View testID="shell-main" class="flex-1">
                {pageContent()}
              </View>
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

  return (
    <View class="flex-1 bg-background">
      <If when={route().name === "consent"}>
        <View class="w-full max-w-[420px] self-center gap-4 px-5 pb-8 pt-24">
          <Text class="text-base font-semibold text-foreground">GoMate</Text>

          <If when={consent().phase === "loading"}>
            <Text
              testID="consent-loading"
              role="header"
              accessibilityLevel={1}
              class="text-xl font-semibold text-muted-foreground"
            >
              {CONSENT_COPY.loading}
            </Text>
          </If>

          <If when={consent().phase === "expired"}>
            <Text
              testID="consent-expired-title"
              role="header"
              accessibilityLevel={1}
              class="text-2xl font-semibold text-foreground"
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
              class="min-h-11 items-center justify-center rounded-(--radius) border border-border px-5 py-3"
            >
              <Text class="text-base text-foreground">{CONSENT_COPY.close}</Text>
            </View>
          </If>

          <If when={consent().phase === "abnormal"}>
            <Text
              testID="consent-abnormal-title"
              role="header"
              accessibilityLevel={1}
              class="text-2xl font-semibold text-destructive"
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
              class="min-h-11 items-center justify-center rounded-(--radius) border border-border px-5 py-3"
            >
              <Text class="text-base text-foreground">{CONSENT_COPY.close}</Text>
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
              class="min-h-11 items-center justify-center rounded-(--radius) border border-border px-5 py-3"
            >
              <Text class="text-base text-foreground">{CONSENT_COPY.close}</Text>
            </View>
          </If>

          <If when={consent().phase === "accepted" || consent().phase === "cancelled"}>
            <Text
              testID="consent-terminal-title"
              role="header"
              accessibilityLevel={1}
              class="text-2xl font-semibold text-foreground"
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
              class="min-h-11 items-center justify-center rounded-(--radius) border border-border px-5 py-3"
            >
              <Text class="text-base text-foreground">{CONSENT_COPY.close}</Text>
            </View>
          </If>

          <If when={consent().phase === "ready"}>
            <Text
              testID="consent-title"
              role="header"
              accessibilityLevel={1}
              class="text-2xl font-semibold text-foreground"
            >
              {consentTitle(consent().phase === "ready" ? (consent() as { appName: string }).appName : "")}
            </Text>
            <Text testID="consent-description" class="text-base text-muted-foreground">
              {consentDescription(consent().phase === "ready" ? (consent() as { appName: string }).appName : "")}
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

            <View class="gap-1 rounded-(--radius) bg-muted p-4">
              <Text class="text-sm text-muted-foreground">{CONSENT_COPY.redirectLabel}</Text>
              <Text testID="consent-redirect-uri" class="text-sm font-medium text-foreground">
                {consent().phase === "ready" ? (consent() as { redirectUri: string }).redirectUri : ""}
              </Text>
            </View>

            <View class="gap-1">
              <Text testID="consent-account" class="text-sm text-muted-foreground">
                {currentAccountLabel(consent().phase === "ready" ? (consent() as { account: string }).account : "")}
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
                <Text class="text-sm text-muted-foreground underline">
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
                class="min-h-11 w-full items-center justify-center rounded-(--radius) bg-primary px-5 py-3 active:bg-primary/90"
              >
                <Text class="text-base text-primary-foreground">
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
                class="min-h-11 w-full items-center justify-center rounded-(--radius) border border-border px-5 py-3"
              >
                <Text class="text-base text-foreground">{CONSENT_COPY.cancel}</Text>
              </View>
            </View>
          </If>
        </View>
      </If>

      <If when={route().name === "login"}>{renderLogin()}</If>

      <If when={route().name !== "consent" && route().name !== "login"}>{renderShell()}</If>
    </View>
  );
}
