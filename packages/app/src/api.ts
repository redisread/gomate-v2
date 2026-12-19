/** Use-case calls of the Phase 1 Web app; all go through `@gomate/api-client`. */

import { host, UrlScheme } from "nsh";
import { apiRequest } from "@gomate/api-client";
import type {
  ActivityDetail,
  ActivityMember,
  ActivityPublic,
  City,
  Gender,
  LocationPublic,
  Me,
  Paged,
  Tag,
} from "./types";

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

/** Public link of an activity, used by the share dialog (§3.4). */
export function activityShareUrl(id: string): string {
  return `${apiOrigin()}/activities/${encodeURIComponent(id)}`;
}

function withQuery(path: string, params: Record<string, string | null | undefined>): string {
  const query: string[] = [];
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value.length === 0) continue;
    query.push(`${encodeURIComponent(key)}=${encodeURIComponent(value)}`);
  }
  return query.length === 0 ? path : `${path}?${query.join("&")}`;
}

export async function getCities(): Promise<City[]> {
  const { data } = await apiRequest<{ items?: City[] }>("/v1/cities", { origin: apiOrigin() });
  return Array.isArray(data?.items) ? data.items : [];
}

export async function getTags(): Promise<Tag[]> {
  const { data } = await apiRequest<{ items?: Tag[] }>("/v1/tags", { origin: apiOrigin() });
  return Array.isArray(data?.items) ? data.items : [];
}

export interface ActivityListParams {
  cityId?: string | null;
  locationId?: string | null;
  type?: string | null;
  tagIds?: string[];
  cursor?: string | null;
  limit?: number;
}

export async function listActivities(params: ActivityListParams): Promise<Paged<ActivityPublic>> {
  const path = withQuery("/v1/activities", {
    city_id: params.cityId ?? null,
    location_id: params.locationId ?? null,
    type: params.type ?? null,
    tag_ids: params.tagIds && params.tagIds.length > 0 ? params.tagIds.join(",") : null,
    cursor: params.cursor ?? null,
    limit: params.limit !== undefined ? String(params.limit) : null,
  });
  const { data } = await apiRequest<Paged<ActivityPublic>>(path, { origin: apiOrigin() });
  return {
    items: Array.isArray(data?.items) ? data.items : [],
    next_cursor: typeof data?.next_cursor === "string" && data.next_cursor.length > 0 ? data.next_cursor : null,
  };
}

export interface LocationListParams {
  cityId: string;
  tagIds?: string[];
  cursor?: string | null;
  limit?: number;
}

export async function listLocations(params: LocationListParams): Promise<Paged<LocationPublic>> {
  const path = withQuery("/v1/locations", {
    city_id: params.cityId,
    tag_ids: params.tagIds && params.tagIds.length > 0 ? params.tagIds.join(",") : null,
    cursor: params.cursor ?? null,
    limit: params.limit !== undefined ? String(params.limit) : null,
  });
  const { data } = await apiRequest<Paged<LocationPublic>>(path, { origin: apiOrigin() });
  return {
    items: Array.isArray(data?.items) ? data.items : [],
    next_cursor: typeof data?.next_cursor === "string" && data.next_cursor.length > 0 ? data.next_cursor : null,
  };
}

export async function getLocation(id: string): Promise<LocationPublic> {
  const { data } = await apiRequest<LocationPublic>(`/v1/locations/${encodeURIComponent(id)}`, {
    origin: apiOrigin(),
  });
  return data;
}

export async function getActivity(id: string): Promise<ActivityDetail> {
  const { data } = await apiRequest<ActivityDetail>(`/v1/activities/${encodeURIComponent(id)}`, {
    origin: apiOrigin(),
  });
  return data;
}

export async function getActivityMembers(id: string): Promise<ActivityMember[]> {
  const { data } = await apiRequest<{ items?: ActivityMember[] }>(
    `/v1/activities/${encodeURIComponent(id)}/members`,
    { origin: apiOrigin() },
  );
  return Array.isArray(data?.items) ? data.items : [];
}

export interface AuthUser {
  id?: string;
  email?: string | null;
  name?: string | null;
  nickname?: string | null;
}

export interface AuthResult {
  user?: AuthUser | null;
  token?: string | null;
}

export async function signInWithEmail(email: string, password: string): Promise<AuthResult> {
  const { data } = await apiRequest<AuthResult>("/v1/auth/sign-in/email", {
    origin: apiOrigin(),
    method: "POST",
    body: { email, password },
  });
  return data && typeof data === "object" ? data : {};
}

export async function signUpWithEmail(email: string, password: string): Promise<AuthResult> {
  const { data } = await apiRequest<AuthResult>("/v1/auth/sign-up/email", {
    origin: apiOrigin(),
    method: "POST",
    body: { email, password, name: email.split("@")[0] || "GoMate" },
  });
  return data && typeof data === "object" ? data : {};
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

export async function leaveActivity(id: string): Promise<ActivityDetail> {
  const { data } = await apiRequest<ActivityDetail>(
    `/v1/activities/${encodeURIComponent(id)}/leave`,
    { origin: apiOrigin(), method: "POST", body: {} },
  );
  return data;
}

export async function confirmActivity(id: string, planRevision: number): Promise<ActivityDetail> {
  const { data } = await apiRequest<ActivityDetail>(
    `/v1/activities/${encodeURIComponent(id)}/confirm`,
    { origin: apiOrigin(), method: "POST", body: { plan_revision: planRevision } },
  );
  return data;
}

export async function cancelActivity(id: string): Promise<ActivityDetail> {
  const { data } = await apiRequest<ActivityDetail>(
    `/v1/activities/${encodeURIComponent(id)}/cancel`,
    { origin: apiOrigin(), method: "POST", body: {} },
  );
  return data;
}

export async function removeActivityMember(
  id: string,
  userId: string,
): Promise<{ removed: boolean; user_id: string }> {
  const { data } = await apiRequest<{ removed?: boolean; user_id?: string }>(
    `/v1/activities/${encodeURIComponent(id)}/members/${encodeURIComponent(userId)}/remove`,
    { origin: apiOrigin(), method: "POST", body: {} },
  );
  return { removed: data?.removed === true, user_id: data?.user_id ?? userId };
}

/** Contract §3.2 publish payload; `request_key` makes retries idempotent. */
export interface PublishActivityInput {
  request_key: string;
  title: string;
  description: string;
  primary_location_id: string;
  type: string;
  tag_ids: string[];
  starts_at: string;
  ends_at: string;
  capacity: number;
  is_multi_stop: boolean;
}

export async function publishActivity(input: PublishActivityInput): Promise<ActivityDetail> {
  const { data } = await apiRequest<ActivityDetail>("/v1/activities", {
    origin: apiOrigin(),
    method: "POST",
    body: input,
  });
  return data;
}

/** Contract §3.2 edit payload: only supplied fields change. */
export interface PatchActivityInput {
  plan_revision: number;
  title?: string;
  description?: string;
  type?: string;
  tag_ids?: string[];
  capacity?: number;
  is_multi_stop?: boolean;
  starts_at?: string;
  ends_at?: string;
  primary_location_id?: string;
}

export async function patchActivity(
  id: string,
  input: PatchActivityInput,
): Promise<ActivityDetail> {
  const { data } = await apiRequest<ActivityDetail>(`/v1/activities/${encodeURIComponent(id)}`, {
    origin: apiOrigin(),
    method: "PATCH",
    body: input,
  });
  return data;
}

export interface MyActivitiesParams {
  role?: "joined" | "hosted" | null;
  when?: "upcoming" | "past" | null;
  cursor?: string | null;
  limit?: number;
}

export async function listMyActivities(
  params: MyActivitiesParams,
): Promise<Paged<ActivityDetail>> {
  const path = withQuery("/v1/me/activities", {
    role: params.role ?? null,
    when: params.when ?? null,
    cursor: params.cursor ?? null,
    limit: params.limit !== undefined ? String(params.limit) : null,
  });
  const { data } = await apiRequest<Paged<ActivityDetail>>(path, { origin: apiOrigin() });
  return {
    items: Array.isArray(data?.items) ? data.items : [],
    next_cursor:
      typeof data?.next_cursor === "string" && data.next_cursor.length > 0
        ? data.next_cursor
        : null,
  };
}

export async function getMe(): Promise<Me> {
  const { data } = await apiRequest<Me>("/v1/me", { origin: apiOrigin() });
  return data;
}

export interface PatchMeInput {
  nickname?: string;
  bio?: string | null;
  gender?: Gender | null;
}

export async function patchMe(input: PatchMeInput): Promise<Me> {
  const { data } = await apiRequest<Me>("/v1/me", {
    origin: apiOrigin(),
    method: "PATCH",
    body: input,
  });
  return data;
}
