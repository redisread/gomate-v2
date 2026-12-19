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
