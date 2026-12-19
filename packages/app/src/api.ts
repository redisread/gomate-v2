/** Use-case calls of the Phase 0 thin slice; all go through `@gomate/api-client`. */

import { host, UrlScheme } from "nsh";
import { apiRequest } from "@gomate/api-client";
import type { ActivityDetail } from "./types";

/**
 * The Web host serves the app and `/v1` from one origin: the page's own.
 * Hosts without an address bar (headless tests, native shells) pass
 * `api_base` through `host.params`.
 */
function apiOrigin(): string {
  const address = UrlScheme.url();
  if (address !== null) {
    try {
      const parsed = new URL(address);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") return parsed.origin;
    } catch {
      // Fall through to host params.
    }
  }
  const params = host.params as Record<string, unknown> | undefined;
  const base = params?.["api_base"];
  if (typeof base === "string" && base.length > 0) {
    try {
      return new URL(base).origin;
    } catch {
      // Fall through to the empty origin, which fails loudly in apiRequest.
    }
  }
  return "";
}

export async function getActivity(id: string): Promise<ActivityDetail> {
  const { data } = await apiRequest<ActivityDetail>(`/v1/activities/${encodeURIComponent(id)}`, {
    origin: apiOrigin(),
  });
  return data;
}

export async function signInWithEmail(email: string, password: string): Promise<void> {
  await apiRequest<unknown>("/v1/auth/sign-in/email", {
    origin: apiOrigin(),
    method: "POST",
    body: { email, password },
  });
}

export async function signUpWithEmail(email: string, password: string): Promise<void> {
  await apiRequest<unknown>("/v1/auth/sign-up/email", {
    origin: apiOrigin(),
    method: "POST",
    body: { email, password, name: email.split("@")[0] || "GoMate" },
  });
}

/** Better Auth session of the current Web cookie, or null when signed out. */
export interface WebSession {
  user: {
    id: string;
    email?: string | null;
    name?: string | null;
    nickname?: string | null;
  };
}

export async function getWebSession(): Promise<WebSession | null> {
  const { data } = await apiRequest<WebSession | null>("/v1/auth/get-session", {
    origin: apiOrigin(),
  });
  return data && typeof data === "object" && data.user ? data : null;
}

/** Public fields of an OAuth client (Better Auth 1.7.31 `public-client`). */
export interface PublicOAuthClient {
  client_id?: string;
  client_name?: string | null;
}

export async function getPublicOAuthClient(clientId: string): Promise<PublicOAuthClient> {
  const { data } = await apiRequest<PublicOAuthClient>(
    `/v1/auth/oauth2/public-client?client_id=${encodeURIComponent(clientId)}`,
    { origin: apiOrigin() },
  );
  return data ?? {};
}

export interface ConsentResult {
  redirect?: boolean;
  url?: string;
}

/** Submits `/consent` to Better Auth; the signed `oauth_query` goes back verbatim. */
export async function submitOAuthConsent(
  accept: boolean,
  oauthQuery: string,
): Promise<ConsentResult> {
  const { data } = await apiRequest<ConsentResult>("/v1/auth/oauth2/consent", {
    origin: apiOrigin(),
    method: "POST",
    body: { accept, oauth_query: oauthQuery },
  });
  return data ?? {};
}

export async function signOutWeb(): Promise<void> {
  await apiRequest<unknown>("/v1/auth/sign-out", {
    origin: apiOrigin(),
    method: "POST",
    body: {},
  });
}

/** Native hosts: current user with the opaque bearer token (contract §8). */
export async function getMeWithToken(
  apiBase: string,
  accessToken: string,
): Promise<{ id?: string; email?: string | null; nickname?: string | null } | null> {
  try {
    const { data } = await apiRequest<{ id?: string; email?: string | null; nickname?: string | null }>(
      "/v1/me",
      { origin: apiBase, accessToken },
    );
    return data ?? null;
  } catch {
    return null;
  }
}

export async function joinActivity(id: string, planRevision: number): Promise<ActivityDetail> {
  const { data } = await apiRequest<ActivityDetail>(
    `/v1/activities/${encodeURIComponent(id)}/join`,
    {
      origin: apiOrigin(),
      method: "POST",
      body: { plan_revision: planRevision },
    },
  );
  return data;
}
