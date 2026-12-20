/**
 * Pure helpers for the native sign-in pages (`/login` and `/consent`) and
 * contract §8. No DOM, no storage: everything here is unit-testable and the
 * pages pass `oauth_query` back to the server untouched (Better Auth 1.7.31
 * signs the query string and verifies it on consent submission).
 */

/** Callbacks the native apps own; anything else is blocked before submit. */
export const NATIVE_REDIRECT_URIS: readonly string[] = [
  "gomate-auth://auth/callback",
  "gomate://auth/callback",
];

export interface OAuthQueryInfo {
  /** The signed query string exactly as the server handed it over. */
  raw: string;
  clientId: string | null;
  redirectUri: string | null;
  scopes: string[];
  exp: number | null;
  state: string | null;
}

/**
 * Extracts the signed OAuth query from a page address.
 *
 * Better Auth 1.7.31 redirects to the configured pages as
 * `/login?<signed params>` and `/consent?<signed params>` (the signed query
 * is the page's own search string). The design's carrier form
 * `?oauth_query=<encoded>` is accepted too. On `/login`, a plain `?next=…`
 * is the ordinary Web login and carries no OAuth query.
 */
export function extractOAuthQuery(
  pathname: string,
  searchParams: URLSearchParams,
  rawSearch: string,
): string | null {
  const carrier = searchParams.get("oauth_query");
  if (carrier !== null) {
    // `?oauth_query=` (empty) is the ordinary page per design §3.5.
    return carrier.length > 0 ? carrier : null;
  }
  const raw = rawSearch.startsWith("?") ? rawSearch.slice(1) : rawSearch;
  if (raw.length === 0) return null;
  if (pathname === "/consent" || pathname === "/consent/") return raw;
  if (
    searchParams.has("client_id") &&
    (searchParams.has("sig") || searchParams.has("response_type"))
  ) {
    return raw;
  }
  return null;
}

export function parseOAuthQuery(raw: string | null | undefined): OAuthQueryInfo | null {
  if (!raw) return null;
  const params = new URLSearchParams(raw);
  const scope = params.get("scope");
  const expRaw = params.get("exp");
  const exp = expRaw !== null && /^\d+$/u.test(expRaw) ? Number(expRaw) : null;
  return {
    raw,
    clientId: params.get("client_id"),
    redirectUri: params.get("redirect_uri"),
    scopes: scope ? scope.split(/\s+/u).filter((item) => item.length > 0) : [],
    exp,
    state: params.get("state"),
  };
}

/** Accepts only GoMate's own app callbacks (defense in depth on the client). */
export function isAllowedRedirectUri(uri: string | null | undefined): boolean {
  if (!uri) return false;
  let parsed: URL;
  try {
    parsed = new URL(uri);
  } catch {
    return false;
  }
  const scheme = parsed.protocol.toLowerCase();
  return (
    (scheme === "gomate-auth:" || scheme === "gomate:") &&
    parsed.hostname === "auth" &&
    parsed.pathname === "/callback" &&
    parsed.username === "" &&
    parsed.password === "" &&
    parsed.port === "" &&
    parsed.search === "" &&
    parsed.hash === ""
  );
}

/** Checks a callback URL returned by consent: GoMate's scheme, host and path only. */
export function isAllowedCallbackUrl(uri: string): boolean {
  if (!uri) return false;
  let parsed: URL;
  try {
    parsed = new URL(uri);
  } catch {
    return false;
  }
  const scheme = parsed.protocol.toLowerCase();
  return (
    (scheme === "gomate-auth:" || scheme === "gomate:") &&
    parsed.hostname === "auth" &&
    parsed.pathname === "/callback" &&
    parsed.username === "" &&
    parsed.password === "" &&
    parsed.port === ""
  );
}

export function isOAuthQueryExpired(info: OAuthQueryInfo, nowMs = Date.now()): boolean {
  return info.exp === null || info.exp * 1000 <= nowMs;
}

export interface ScopeCopy {
  /** The profile/email line, or null when neither scope was requested. */
  identity: string | null;
  /** `offline_access`: the device line and its short note. */
  offline: boolean;
}

/** Maps requested scopes to the copy table of design §8; unknown scopes are ignored. */
export function scopeCopy(scopes: readonly string[]): ScopeCopy {
  const has = (scope: string) => scopes.includes(scope);
  let identity: string | null = null;
  if (has("profile") && has("email")) {
    identity = "查看你的昵称、头像和邮箱";
  } else if (has("profile")) {
    identity = "查看你的昵称和头像";
  }
  return { identity, offline: has("offline_access") };
}

export type ConsentFailure = "expired" | "abnormal" | "unauthenticated" | "generic";

/** Maps a consent/load error to the page state of design §5/§9. */
export function classifyConsentError(
  code: string | null | undefined,
  status: number | null,
): ConsentFailure {
  const normalized = (code ?? "").toLowerCase();
  if (
    normalized === "invalid_signature" ||
    normalized === "invalid_oauth_query" ||
    normalized === "consent_expired" ||
    normalized === "expired" ||
    normalized === "invalid_grant"
  ) {
    return "expired";
  }
  if (
    normalized === "invalid_redirect" ||
    normalized === "invalid_redirect_uri" ||
    normalized === "invalid_client" ||
    normalized === "client_disabled" ||
    normalized === "unauthorized_client" ||
    normalized === "not_found" ||
    normalized === "http_404" ||
    status === 404
  ) {
    return "abnormal";
  }
  if (normalized === "unauthenticated" || normalized === "unauthorized" || status === 401) {
    return "unauthenticated";
  }
  return "generic";
}
