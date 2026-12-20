import {
  base64Url,
  createAuth,
  NATIVE_OAUTH_CLIENT_ID,
  OAUTH_ACCESS_TOKEN_TTL_SECONDS,
  OAUTH_REFRESH_TOKEN_TTL_SECONDS,
} from "../auth";
import type { Env } from "../env";
import { authErrorCode } from "../http/auth-error";
import { ApiError, type FieldError } from "../http/problem";

/** Response body of the native sign-in/sign-up routes (same fields as `/oauth2/token`). */
export interface NativeTokenResponse {
  access_token: string;
  refresh_token: string;
  token_type: "Bearer";
  expires_in: number;
  scope: string;
}

export interface NativeAuthRequestMeta {
  ip?: string | undefined;
  userAgent?: string | undefined;
}

const TOKEN_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const TOKEN_LENGTH = 32;

/**
 * Opaque token in the exact shape the oauth-provider plugin generates
 * (`generateRandomString(32, "A-Z", "a-z")`): 32 characters of [A-Za-z].
 * Rejection sampling keeps every character uniform.
 */
export function generateOpaqueToken(): string {
  const limit = 256 - (256 % TOKEN_ALPHABET.length);
  let token = "";
  while (token.length < TOKEN_LENGTH) {
    for (const byte of crypto.getRandomValues(new Uint8Array(TOKEN_LENGTH))) {
      if (byte >= limit) continue;
      token += TOKEN_ALPHABET[byte % TOKEN_ALPHABET.length];
      if (token.length === TOKEN_LENGTH) break;
    }
  }
  return token;
}

/** base64url(SHA-256(token)) — the only form the plugin stores in D1. */
async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return base64Url(new Uint8Array(digest));
}

interface BetterAuthApiError {
  statusCode: number;
  body?: { code?: unknown } | undefined;
}

function isBetterAuthApiError(error: unknown): error is BetterAuthApiError {
  return (
    typeof error === "object" &&
    error !== null &&
    typeof (error as { statusCode?: unknown }).statusCode === "number"
  );
}

/** Turns a thrown Better Auth `APIError` into its contract Problem Details error. */
function authFailure(error: BetterAuthApiError): ApiError {
  const authCode = typeof error.body?.code === "string" ? error.body.code : "";
  const code = authErrorCode(authCode, error.statusCode);
  if (code === "internal_error") {
    console.error("auth_internal_error", error.statusCode, authCode || "unknown");
    return new ApiError("internal_error");
  }
  const errors: FieldError[] | undefined =
    code === "validation_failed" ? [{ path: "body", code: authCode || "invalid" }] : undefined;
  return new ApiError(code, errors ? { errors } : {});
}

function betterAuthHeaders(meta: NativeAuthRequestMeta): Headers {
  const headers = new Headers();
  if (meta.userAgent) headers.set("user-agent", meta.userAgent);
  if (meta.ip) headers.set("cf-connecting-ip", meta.ip);
  return headers;
}

async function sessionForToken(
  env: Env,
  sessionToken: string,
  userId: string,
): Promise<{ id: string; createdAt: number; expiresAt: number } | null> {
  const row = await env.DB.prepare(
    "SELECT id, user_id, created_at, expires_at FROM sessions WHERE token = ?",
  )
    .bind(sessionToken)
    .first<{ id: string; user_id: string; created_at: number; expires_at: number }>();
  if (!row || row.user_id !== userId) return null;
  return { id: row.id, createdAt: row.created_at, expiresAt: row.expires_at };
}

/**
 * Signs the newly created Better Auth session in as a pair of opaque OAuth
 * tokens for the `gomate-native` client, stored exactly like the plugin's
 * authorization-code grant stores them: `oauth_refresh_token` first, then
 * `oauth_access_token` linked through `refresh_id`. Existing refresh rotation
 * (`POST /v1/auth/oauth2/token`) and revocation (`/oauth2/revoke`) work on the
 * rows without changes.
 */
export async function issueNativeTokens(
  env: Env,
  input: { userId: string; sessionToken: string },
  now: number = Date.now(),
): Promise<NativeTokenResponse> {
  const session = await sessionForToken(env, input.sessionToken, input.userId);
  if (!session || session.expiresAt <= now) {
    console.error("native_auth_session_missing");
    throw new ApiError("internal_error");
  }
  const client = await env.DB.prepare(
    "SELECT scopes, disabled FROM oauth_client WHERE client_id = ?",
  )
    .bind(NATIVE_OAUTH_CLIENT_ID)
    .first<{ scopes: string | null; disabled: number }>();
  if (!client || client.disabled === 1) {
    console.error("native_auth_client_unavailable");
    throw new ApiError("internal_error");
  }
  let scopes: unknown;
  try {
    scopes = JSON.parse(client.scopes ?? "[]");
  } catch {
    scopes = null;
  }
  if (
    !Array.isArray(scopes) ||
    scopes.length === 0 ||
    !scopes.every((s) => typeof s === "string")
  ) {
    console.error("native_auth_client_scopes_invalid");
    throw new ApiError("internal_error");
  }
  const grantedScopes = scopes as string[];

  const accessToken = generateOpaqueToken();
  const refreshToken = generateOpaqueToken();
  const [accessHash, refreshHash] = await Promise.all([
    hashToken(accessToken),
    hashToken(refreshToken),
  ]);
  const refreshId = crypto.randomUUID();
  const accessId = crypto.randomUUID();
  const scopesJson = JSON.stringify(grantedScopes);
  const accessExpiresAt = now + OAUTH_ACCESS_TOKEN_TTL_SECONDS * 1000;
  const refreshExpiresAt = now + OAUTH_REFRESH_TOKEN_TTL_SECONDS * 1000;

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO oauth_refresh_token (
         id, token, client_id, session_id, user_id, reference_id, authorization_code_id, resources,
         requested_user_info_claims, expires_at, created_at, revoked, rotated_at,
         rotation_replay_response, rotation_replay_expires_at, auth_time, confirmation, scopes
       ) VALUES (?, ?, ?, ?, ?, NULL, NULL, NULL, NULL, ?, ?, NULL, NULL, NULL, NULL, ?, NULL, ?)`,
    ).bind(
      refreshId,
      refreshHash,
      NATIVE_OAUTH_CLIENT_ID,
      session.id,
      input.userId,
      refreshExpiresAt,
      now,
      session.createdAt,
      scopesJson,
    ),
    env.DB.prepare(
      `INSERT INTO oauth_access_token (
         id, token, client_id, session_id, user_id, reference_id, authorization_code_id, resources,
         requested_user_info_claims, refresh_id, expires_at, created_at, revoked, confirmation, scopes
       ) VALUES (?, ?, ?, ?, ?, NULL, NULL, NULL, NULL, ?, ?, ?, NULL, NULL, ?)`,
    ).bind(
      accessId,
      accessHash,
      NATIVE_OAUTH_CLIENT_ID,
      session.id,
      input.userId,
      refreshId,
      accessExpiresAt,
      now,
      scopesJson,
    ),
  ]);

  return {
    access_token: accessToken,
    refresh_token: refreshToken,
    token_type: "Bearer",
    expires_in: OAUTH_ACCESS_TOKEN_TTL_SECONDS,
    scope: grantedScopes.join(" "),
  };
}

/**
 * Email/password sign-in for the native apps. Better Auth verifies the
 * credential and creates the session (the `session.create.before` hook
 * refuses non-active accounts); the session is then exchanged for opaque
 * OAuth tokens without any browser step or cookie.
 */
export async function signInNative(
  env: Env,
  input: { email: string; password: string },
  meta: NativeAuthRequestMeta = {},
): Promise<NativeTokenResponse> {
  const auth = createAuth(env);
  let result: Awaited<ReturnType<typeof auth.api.signInEmail>>;
  try {
    result = await auth.api.signInEmail({
      body: { email: input.email, password: input.password },
      headers: betterAuthHeaders(meta),
    });
  } catch (error) {
    if (isBetterAuthApiError(error)) throw authFailure(error);
    throw error;
  }
  const token = (result as { token?: string | null }).token;
  const userId = (result as { user?: { id?: string } }).user?.id;
  if (!token || !userId) {
    console.error("native_auth_sign_in_missing_session");
    throw new ApiError("internal_error");
  }
  return issueNativeTokens(env, { userId, sessionToken: token });
}

/**
 * Email/password sign-up for the native apps: creates the Better Auth user and
 * credential account (same rules as the Web form; `name` is the email local
 * part), then issues the same opaque token pair bound to the new session.
 */
export async function signUpNative(
  env: Env,
  input: { email: string; password: string },
  meta: NativeAuthRequestMeta = {},
): Promise<NativeTokenResponse> {
  const auth = createAuth(env);
  const name = input.email.split("@")[0] || "GoMate";
  let result: Awaited<ReturnType<typeof auth.api.signUpEmail>>;
  try {
    result = await auth.api.signUpEmail({
      body: { email: input.email, password: input.password, name },
      headers: betterAuthHeaders(meta),
    });
  } catch (error) {
    if (isBetterAuthApiError(error)) throw authFailure(error);
    throw error;
  }
  const token = (result as { token?: string | null }).token;
  const userId = (result as { user?: { id?: string } }).user?.id;
  if (!token || !userId) {
    console.error("native_auth_sign_up_missing_session");
    throw new ApiError("internal_error");
  }
  return issueNativeTokens(env, { userId, sessionToken: token });
}
