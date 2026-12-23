/**
 * App routes: the navigation shell's pages (discover, places, trips, messages,
 * me), the activity detail page, and the email sign-in / native consent pages
 * (`docs/design-oauth-consent.md`).
 */

import { extractOAuthQuery } from "./oauth";
import { normalizePlaceFilters, parsePlaceFilters, type PlaceFilterState } from "./place-filters";

export interface PlacesRoute extends PlaceFilterState {
  name: "places";
  cityId: string | null;
  /** Wide-layout selected place (`?place=`), so refresh and sharing keep the detail pane. */
  placeId: string | null;
}

export type PlacesRouteInput = {
  name: "places";
  cityId: string | null;
  q?: string;
  type?: string | null;
  tagIds?: string[];
  hasOpen?: boolean;
  placeId?: string | null;
};

function normalizePlaceId(raw: string | null | undefined): string | null {
  const id = (raw ?? "").trim();
  return id.length > 0 ? id : null;
}

export type Route =
  | { name: "discover"; cityId: string | null; type: string | null; tagIds: string[] }
  | PlacesRoute
  | { name: "place"; id: string }
  | { name: "activity"; id: string }
  | { name: "activity_edit"; id: string }
  | { name: "ask_host"; activityId: string }
  | { name: "publish" }
  | { name: "trips" }
  | { name: "messages" }
  | { name: "conversation"; id: string }
  | { name: "notices" }
  | { name: "notice"; id: string }
  | { name: "verify_email"; token: string | null }
  | { name: "reset_password"; token: string | null }
  | { name: "me" }
  | { name: "appearance" }
  | { name: "about" }
  | { name: "login"; next: string; oauthQuery: string | null; mode: "sign-in" | "sign-up" }
  | { name: "consent"; oauthQuery: string | null };

export type RouteInput = Exclude<Route, PlacesRoute> | PlacesRouteInput;

/** Fills defaults for places navigation so older `{name:"places", cityId}` calls keep working. */
export function normalizeRoute(route: RouteInput): Route {
  if (route.name !== "places") return route;
  return {
    name: "places",
    cityId: route.cityId,
    ...normalizePlaceFilters(route),
    placeId: normalizePlaceId(route.placeId),
  };
}

export const DEFAULT_ROUTE: Route = { name: "discover", cityId: null, type: null, tagIds: [] };

const ACTIVITY_PATH = /^\/activities\/([^/]+)\/?$/;
const ACTIVITY_EDIT_PATH = /^\/activities\/([^/]+)\/edit\/?$/;
const ASK_HOST_PATH = /^\/activities\/([^/]+)\/ask-host\/?$/;
const PLACE_PATH = /^\/places\/([^/]+)\/?$/;

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function isIdentityPath(value: string): boolean {
  let path = value;
  try {
    path = new URL(value, "https://gomate.local").pathname;
  } catch {
    return true;
  }
  return /^\/(login|consent)(\/|$)/.test(path);
}

/** Only app-relative, in-app paths are accepted as a post-login destination. */
function safeNext(value: string | null): string {
  if (
    value === null ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.startsWith("/\\")
  ) {
    return "/";
  }
  if (isIdentityPath(value)) return "/";
  return value;
}

function queryString(params: [string, string | null][]): string {
  const parts: string[] = [];
  for (const [key, value] of params) {
    if (value === null || value.length === 0) continue;
    parts.push(`${key}=${encodeURIComponent(value)}`);
  }
  return parts.length === 0 ? "" : `?${parts.join("&")}`;
}

function splitList(value: string | null): string[] {
  if (value === null) return [];
  const unique: string[] = [];
  for (const raw of value.split(",")) {
    const item = raw.trim();
    if (item.length > 0 && !unique.includes(item)) unique.push(item);
  }
  return unique;
}

export function routeToPath(route: Route): string {
  switch (route.name) {
    case "discover": {
      const query = queryString([
        ["city_id", route.cityId],
        ["type", route.type],
        ["tag_ids", route.tagIds.length > 0 ? route.tagIds.join(",") : null],
      ]);
      return query.length > 0 ? `/discover${query}` : "/";
    }
    case "places":
      return `/places${queryString([
        ["city_id", route.cityId],
        ["q", route.q],
        ["type", route.type],
        ["tag_ids", route.tagIds.length > 0 ? route.tagIds.join(",") : null],
        ["open", route.hasOpen ? "1" : null],
        ["place", route.placeId],
      ])}`;
    case "place":
      return `/places/${encodeURIComponent(route.id)}`;
    case "activity":
      return `/activities/${encodeURIComponent(route.id)}`;
    case "activity_edit":
      return `/activities/${encodeURIComponent(route.id)}/edit`;
    case "publish":
      return "/activities/new";
    case "ask_host":
      return `/activities/${encodeURIComponent(route.activityId)}/ask-host`;
    case "trips":
      return "/trips";
    case "messages":
      return "/messages";
    case "conversation":
      return `/messages/${encodeURIComponent(route.id)}`;
    case "notices":
      return "/messages/notices";
    case "notice":
      return `/messages/notices/${encodeURIComponent(route.id)}`;
    case "verify_email":
      return route.token === null || route.token.length === 0
        ? "/verify-email"
        : `/verify-email?token=${encodeURIComponent(route.token)}`;
    case "reset_password":
      return route.token === null || route.token.length === 0
        ? "/reset-password"
        : `/reset-password?token=${encodeURIComponent(route.token)}`;
    case "me":
      return "/me";
    case "appearance":
      return "/me/appearance";
    case "about":
      return "/about";
    case "login": {
      const mode = route.mode === "sign-up" ? "&mode=sign-up" : "";
      if (route.oauthQuery !== null) {
        return `/login?oauth_query=${encodeURIComponent(route.oauthQuery)}${mode}`;
      }
      return `/login?next=${encodeURIComponent(route.next)}${mode}`;
    }
    case "consent":
      return route.oauthQuery !== null
        ? `/consent?oauth_query=${encodeURIComponent(route.oauthQuery)}`
        : "/consent";
  }
}

/**
 * Parses an address the app was opened at or navigated to. Returns `null`
 * for addresses outside the app's pages so callers can fall back to discover.
 */
export function parseRoute(url: string | null | undefined): Route | null {
  if (!url) return null;
  let parsed: URL;
  try {
    parsed = new URL(url, "https://gomate.local");
  } catch {
    return null;
  }

  const askHostMatch = ASK_HOST_PATH.exec(parsed.pathname);
  if (askHostMatch && askHostMatch[1]) {
    return { name: "ask_host", activityId: decodeSegment(askHostMatch[1]) };
  }

  const editMatch = ACTIVITY_EDIT_PATH.exec(parsed.pathname);
  if (editMatch && editMatch[1] && editMatch[1] !== "new") {
    return { name: "activity_edit", id: decodeSegment(editMatch[1]) };
  }

  const activityMatch = ACTIVITY_PATH.exec(parsed.pathname);
  if (activityMatch && activityMatch[1] === "new") {
    return { name: "publish" };
  }
  if (activityMatch && activityMatch[1]) {
    return { name: "activity", id: decodeSegment(activityMatch[1]) };
  }

  const placeMatch = PLACE_PATH.exec(parsed.pathname);
  if (placeMatch && placeMatch[1]) {
    return { name: "place", id: decodeSegment(placeMatch[1]) };
  }

  if (parsed.pathname === "/login" || parsed.pathname === "/login/") {
    const oauthQuery = extractOAuthQuery(parsed.pathname, parsed.searchParams, parsed.search);
    const mode = parsed.searchParams.get("mode") === "sign-up" ? "sign-up" : "sign-in";
    if (oauthQuery !== null) return { name: "login", next: "/", oauthQuery, mode };
    const next = safeNext(parsed.searchParams.get("next"));
    return { name: "login", next, oauthQuery: null, mode };
  }

  if (parsed.pathname === "/consent" || parsed.pathname === "/consent/") {
    const oauthQuery = extractOAuthQuery(parsed.pathname, parsed.searchParams, parsed.search);
    return { name: "consent", oauthQuery };
  }

  if (
    parsed.pathname === "/" ||
    parsed.pathname === "" ||
    parsed.pathname === "/discover" ||
    parsed.pathname === "/discover/"
  ) {
    const cityId = parsed.searchParams.get("city_id");
    const type = parsed.searchParams.get("type");
    return {
      name: "discover",
      cityId: cityId && cityId.length > 0 ? cityId : null,
      type: type && type.length > 0 ? type : null,
      tagIds: splitList(parsed.searchParams.get("tag_ids")),
    };
  }

  if (parsed.pathname === "/places" || parsed.pathname === "/places/") {
    const cityId = parsed.searchParams.get("city_id");
    return {
      name: "places",
      cityId: cityId && cityId.length > 0 ? cityId : null,
      ...parsePlaceFilters({
        q: parsed.searchParams.get("q"),
        type: parsed.searchParams.get("type"),
        tagIds: parsed.searchParams.get("tag_ids"),
        open: parsed.searchParams.get("open"),
      }),
      placeId: normalizePlaceId(parsed.searchParams.get("place")),
    };
  }

  if (parsed.pathname === "/trips" || parsed.pathname === "/trips/") return { name: "trips" };
  if (parsed.pathname === "/messages" || parsed.pathname === "/messages/")
    return { name: "messages" };
  if (parsed.pathname === "/messages/notices" || parsed.pathname === "/messages/notices/") {
    return { name: "notices" };
  }
  const noticeMatch = /^\/messages\/notices\/([^/]+)\/?$/.exec(parsed.pathname);
  if (noticeMatch && noticeMatch[1]) return { name: "notice", id: decodeSegment(noticeMatch[1]) };
  // The blocks page was retired on 2026-12-20; old links land on the messages list.
  if (parsed.pathname === "/messages/blocks" || parsed.pathname === "/messages/blocks/") {
    return { name: "messages" };
  }
  const conversationMatch = /^\/messages\/([^/]+)\/?$/.exec(parsed.pathname);
  if (conversationMatch && conversationMatch[1]) {
    return { name: "conversation", id: decodeSegment(conversationMatch[1]) };
  }
  if (parsed.pathname === "/verify-email" || parsed.pathname === "/verify-email/") {
    const token = parsed.searchParams.get("token");
    return { name: "verify_email", token: token && token.length > 0 ? token : null };
  }
  if (parsed.pathname === "/reset-password" || parsed.pathname === "/reset-password/") {
    const token = parsed.searchParams.get("token");
    return { name: "reset_password", token: token && token.length > 0 ? token : null };
  }
  if (parsed.pathname === "/about" || parsed.pathname === "/about/") return { name: "about" };
  if (parsed.pathname === "/me/appearance" || parsed.pathname === "/me/appearance/") {
    return { name: "appearance" };
  }
  if (parsed.pathname === "/me" || parsed.pathname === "/me/") return { name: "me" };

  return null;
}
