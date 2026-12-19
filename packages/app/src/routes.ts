/**
 * Routes of the Phase 0 thin slice: activity detail, the email sign-in page
 * and the native sign-in consent page (`docs/design-oauth-consent.md`).
 */

import { extractOAuthQuery } from "./oauth";

export type Route =
  | { name: "activity"; id: string }
  | { name: "login"; next: string; oauthQuery: string | null }
  | { name: "consent"; oauthQuery: string | null }
  | { name: "home" };

const ACTIVITY_PATH = /^\/activities\/([^/]+)\/?$/;

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/** Only app-relative paths are accepted as a post-login destination. */
function safeNext(value: string | null): string {
  if (value === null || !value.startsWith("/") || value.startsWith("//")) return "/";
  return value;
}

export function routeToPath(route: Route): string {
  switch (route.name) {
    case "activity":
      return `/activities/${encodeURIComponent(route.id)}`;
    case "login":
      if (route.oauthQuery !== null) {
        return `/login?oauth_query=${encodeURIComponent(route.oauthQuery)}`;
      }
      return `/login?next=${encodeURIComponent(route.next)}`;
    case "consent":
      return route.oauthQuery !== null
        ? `/consent?oauth_query=${encodeURIComponent(route.oauthQuery)}`
        : "/consent";
    case "home":
      return "/";
  }
}

/**
 * Parses an address the app was opened at or navigated to. Returns `null`
 * for addresses outside the thin slice so callers can keep the home screen.
 */
export function parseRoute(url: string | null | undefined): Route | null {
  if (!url) return null;
  let parsed: URL;
  try {
    parsed = new URL(url, "https://gomate.local");
  } catch {
    return null;
  }

  const match = ACTIVITY_PATH.exec(parsed.pathname);
  if (match && match[1]) {
    return { name: "activity", id: decodeSegment(match[1]) };
  }

  if (parsed.pathname === "/login" || parsed.pathname === "/login/") {
    const oauthQuery = extractOAuthQuery(parsed.pathname, parsed.searchParams, parsed.search);
    if (oauthQuery !== null) return { name: "login", next: "/", oauthQuery };
    const next = safeNext(parsed.searchParams.get("next"));
    return { name: "login", next, oauthQuery: null };
  }

  if (parsed.pathname === "/consent" || parsed.pathname === "/consent/") {
    const oauthQuery = extractOAuthQuery(parsed.pathname, parsed.searchParams, parsed.search);
    return { name: "consent", oauthQuery };
  }

  if (parsed.pathname === "/" || parsed.pathname === "") {
    return { name: "home" };
  }

  return null;
}
