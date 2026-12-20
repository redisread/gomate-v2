/**
 * Pure pieces of the native auth flow (contract §8):
 * config resolution, the keychain key, and token response parsing.
 * Tokens never pass through here except in the opaque response helpers.
 */

import { ApiError } from "@gomate/api-client";

export const NATIVE_CLIENT_ID = "gomate-native";
/** Key under which the refresh token lives in the OS keychain (`SecureStore`). */
export const REFRESH_TOKEN_KEY = "refresh_token";

/** The OAuth refresh/revoke endpoints live on the application domain (Web Worker; contract §8). */
export const DEFAULT_AUTH_BASE = "https://gomate-v2-web-preview.wujiahong2013.workers.dev";
/** Business requests and native credential sign-in go to the public API domain. */
export const DEFAULT_API_BASE = "https://gomate-v2-api-preview.wujiahong2013.workers.dev";

export interface NativeConfig {
  authBase: string;
  apiBase: string;
}

export interface NativeSecureStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface TokenSet {
  accessToken: string;
  refreshToken: string;
}

export class NativeAuthError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, status: number) {
    super(`native auth failed: ${code}`);
    this.name = "NativeAuthError";
    this.code = code;
    this.status = status;
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  return (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
}

function readTokenSet(value: unknown): TokenSet | null {
  const body = asRecord(value);
  const accessToken = typeof body.access_token === "string" ? body.access_token : "";
  const refreshToken = typeof body.refresh_token === "string" ? body.refresh_token : "";
  if (accessToken.length === 0 || refreshToken.length === 0) return null;
  return { accessToken, refreshToken };
}

export function resolveNativeConfig(params: Record<string, unknown> | undefined): NativeConfig {
  const pick = (key: string, fallback: string): string => {
    const value = params?.[key];
    if (typeof value !== "string" || value.length === 0) return fallback;
    try {
      return new URL(value).origin;
    } catch {
      return fallback;
    }
  };
  return {
    authBase: pick("auth_base", DEFAULT_AUTH_BASE),
    apiBase: pick("api_base", DEFAULT_API_BASE),
  };
}

/** Parses an OAuth token endpoint response (`refresh_token` grant). */
export function parseTokenSet(value: unknown, status: number): TokenSet {
  if (status < 200 || status >= 300) {
    const body = asRecord(value);
    const code = typeof body.error === "string" ? body.error : `http_${status}`;
    throw new NativeAuthError(code, status);
  }
  const tokens = readTokenSet(value);
  if (tokens === null) throw new NativeAuthError("invalid_token_response", status);
  return tokens;
}

/** Parses a 2xx `/v1/auth/native/sign-in|sign-up` response body. */
export function parseCredentialTokenSet(value: unknown, status: number): TokenSet {
  const tokens = readTokenSet(value);
  if (tokens === null) throw new ApiError(status, "invalid_token_response", null);
  return tokens;
}
