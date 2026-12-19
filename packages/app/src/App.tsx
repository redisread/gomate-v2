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
  getPublicOAuthClient,
  getTags,
  getWebSession,
  joinActivity,
  leaveActivity,
  listActivities,
  listLocations,
  removeActivityMember,
  signInWithEmail,
  signOutWeb,
  signUpWithEmail,
  submitOAuthConsent,
  type WebSession,
} from "./api";
import {
  activityDateLine,
  activityListTime,
  activityTimeRange,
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
  errorMessage,
  lifecycleDescription,
  lifecycleLabel,
  spotsLabel,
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
  LocationPublic,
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
  | { kind: "remove"; userId: string; nickname: string };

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
    return found?.name ?? list[0]?.name ?? "深圳";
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
    else void removeMember(dialog.userId, dialog.nickname);
  }

  function confirmTitle(): string {
    const dialog = confirmDialog();
    if (dialog === null) return "";
    if (dialog.kind === "leave") return ACTION_COPY.leaveTitle;
    if (dialog.kind === "confirm") return ACTION_COPY.confirmTitle;
    if (dialog.kind === "cancel") return ACTION_COPY.cancelTitle;
    return actionCopy(ACTION_COPY.removeTitle, { nickname: dialog.nickname });
  }

  function confirmBody(): string {
    const dialog = confirmDialog();
    if (dialog === null) return "";
    if (dialog.kind === "leave") return ACTION_COPY.leaveBody;
    if (dialog.kind === "confirm") return ACTION_COPY.confirmBody;
    if (dialog.kind === "cancel") return ACTION_COPY.cancelBody;
    return ACTION_COPY.removeBody;
  }

  function confirmActionLabel(): string {
    const dialog = confirmDialog();
    if (dialog === null) return "";
    if (dialog.kind === "leave") return ACTION_COPY.leaveConfirm;
    if (dialog.kind === "confirm") return ACTION_COPY.confirmAction;
    if (dialog.kind === "cancel") return ACTION_COPY.cancelAction;
    return ACTION_COPY.removeAction;
  }

  function confirmCancelLabel(): string {
    const dialog = confirmDialog();
    if (dialog === null) return "";
    if (dialog.kind === "leave") return ACTION_COPY.leaveCancel;
    if (dialog.kind === "confirm") return ACTION_COPY.confirmCancel;
    if (dialog.kind === "cancel") return ACTION_COPY.cancelCancel;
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
    if (target.name === "trips" || target.name === "messages" || target.name === "me") {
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
    else if (next.name === "discover") void loadDiscover(true);
    else if (next.name === "places") void loadPlaces(true);
    else if (next.name === "place") void loadPlace(next.id);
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
    navigate(target);
  }

  function publicPathForLogin(): string {
    const cur = route();
    if (
      cur.name === "trips" ||
      cur.name === "messages" ||
      cur.name === "me" ||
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
    if (cur.name === "trips") return "trips";
    if (cur.name === "messages") return "messages";
    return "me";
  }

  function pageTitle(): string {
    const cur = route();
    if (cur.name === "discover") return "发现";
    if (cur.name === "places" || cur.name === "place") return "地点";
    if (cur.name === "activity") return "活动详情";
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
              {`${activities.length} 个活动`}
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
    return (
      <View class="gap-4">
        <Text class="text-sm text-muted-foreground">行程 / 我的行程</Text>
        <Text role="header" accessibilityLevel={1} class="text-2xl font-semibold text-foreground">
          我的行程
        </Text>
        <View testID="trips-placeholder" class="gap-2 rounded-(--radius) border border-border p-4">
          <Text class="text-base font-medium text-foreground">行程即将开放</Text>
          <Text class="text-sm text-muted-foreground">{ACTION_COPY.tripsPlaceholder}</Text>
        </View>
      </View>
    );
  }

  function meContent() {
    return (
      <View class="gap-4">
        <Text class="text-sm text-muted-foreground">我的 / 个人中心</Text>
        <Text role="header" accessibilityLevel={1} class="text-2xl font-semibold text-foreground">
          我的
        </Text>
        <View class="flex-row items-center gap-3 rounded-(--radius) border border-border p-4">
          <View class="h-10 w-10 items-center justify-center rounded-full bg-primary">
            <Text class="text-base font-semibold text-primary-foreground">{accountInitial()}</Text>
          </View>
          <View class="gap-0">
            <Text testID="me-nickname" class="text-base font-semibold text-foreground">
              {accountNickname()}
            </Text>
            <Text testID="me-status" class="text-sm text-muted-foreground">
              {`已登录 · ${cityName()}`}
            </Text>
          </View>
        </View>
        <Text testID="me-placeholder" class="text-sm text-muted-foreground">
          {ACTION_COPY.mePlaceholder}
        </Text>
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
                      <Text class="text-base text-foreground">{city.name}</Text>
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
                  confirmDialog()?.kind === "cancel" || confirmDialog()?.kind === "remove"
                    ? "min-h-11 w-full items-center justify-center rounded-(--radius) border border-destructive px-5 py-3"
                    : "min-h-11 w-full items-center justify-center rounded-(--radius) bg-primary px-5 py-3 active:bg-primary/90"
                }
              >
                <Text
                  class={
                    confirmDialog()?.kind === "cancel" || confirmDialog()?.kind === "remove"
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
