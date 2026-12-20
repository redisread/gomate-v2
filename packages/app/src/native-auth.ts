/**
 * Pure pieces of the native sign-in flow (contract §8):
 * native client registration, PKCE S256, authorize URL, callback parsing.
 * Tokens never pass through here except in the opaque response helpers.
 */

export const NATIVE_CLIENT_ID = "gomate-native";
export const NATIVE_REDIRECT_URI = "gomate-auth://auth/callback";
export const NATIVE_CALLBACK_SCHEME = "gomate-auth";
export const NATIVE_SCOPE = "profile email offline_access";
/** Key under which the refresh token lives in the OS keychain (`SecureStore`). */
export const REFRESH_TOKEN_KEY = "refresh_token";

/** The OAuth endpoints live on the application domain (Web Worker; contract §8). */
export const DEFAULT_AUTH_BASE = "https://gomate-v2-web-preview.wujiahong2013.workers.dev";
/** Business requests (`GET /v1/me`) go to the public API domain. */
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

export interface AuthSessionOptions {
  url: string;
  callbackScheme: string;
  ephemeral?: boolean;
}

/** The host's injection of nsh-oauth2 and gomate-native. */
export interface NativeBridge {
  openAuthSession(options: AuthSessionOptions): Promise<string | null>;
  closeAuthSession(): Promise<void>;
  secureStore: NativeSecureStore;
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

const BASE64URL = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

export function base64Url(bytes: Uint8Array): string {
  let out = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const a = bytes[index] ?? 0;
    const b = bytes[index + 1];
    const c = bytes[index + 2];
    out += BASE64URL[a >> 2] ?? "";
    out += BASE64URL[((a & 0x03) << 4) | ((b ?? 0) >> 4)] ?? "";
    if (b !== undefined) out += BASE64URL[((b & 0x0f) << 2) | ((c ?? 0) >> 6)] ?? "";
    if (c !== undefined) out += BASE64URL[c & 0x3f] ?? "";
  }
  return out;
}

export function randomUrlSafe(bytes = 32): string {
  const buffer = new Uint8Array(bytes);
  crypto.getRandomValues(buffer);
  return base64Url(buffer);
}

export interface PkcePair {
  verifier: string;
  challenge: string;
}

/** PKCE S256: 32 random bytes (43 base64url chars) → SHA-256 challenge. */
export async function makePkce(): Promise<PkcePair> {
  const verifier = randomUrlSafe(32);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return { verifier, challenge: base64Url(new Uint8Array(digest)) };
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

export function buildAuthorizeUrl(
  config: NativeConfig,
  input: { state: string; codeChallenge: string },
): string {
  const url = new URL(`${config.authBase}/v1/auth/oauth2/authorize`);
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: NATIVE_CLIENT_ID,
    redirect_uri: NATIVE_REDIRECT_URI,
    scope: NATIVE_SCOPE,
    state: input.state,
    code_challenge: input.codeChallenge,
    code_challenge_method: "S256",
  }).toString();
  return url.toString();
}

export type CallbackResult =
  | { kind: "code"; code: string; state: string }
  | { kind: "cancelled" }
  | { kind: "error"; reason: string };

/**
 * Reads the redirect back from the browser. A callback for another `state`,
 * or one without a code, is an error and never reaches token exchange.
 */
export function parseAuthCallback(callbackUrl: string, expectedState: string): CallbackResult {
  let params: URLSearchParams;
  try {
    const parsed = new URL(callbackUrl);
    if (parsed.protocol !== "gomate-auth:") {
      return { kind: "error", reason: "invalid_callback" };
    }
    if (parsed.hostname !== "auth" || parsed.pathname !== "/callback") {
      return { kind: "error", reason: "invalid_callback" };
    }
    params = parsed.searchParams;
  } catch {
    return { kind: "error", reason: "invalid_callback" };
  }
  if (params.get("state") !== expectedState) return { kind: "error", reason: "state_mismatch" };
  const error = params.get("error");
  if (error === "access_denied") return { kind: "cancelled" };
  if (error) return { kind: "error", reason: error };
  const code = params.get("code") ?? "";
  if (code.length === 0) return { kind: "error", reason: "missing_code" };
  return { kind: "code", code, state: expectedState };
}

export function parseTokenSet(value: unknown, status: number): TokenSet {
  const body = (typeof value === "object" && value !== null ? value : {}) as Record<
    string,
    unknown
  >;
  if (status < 200 || status >= 300) {
    const code = typeof body.error === "string" ? body.error : `http_${status}`;
    throw new NativeAuthError(code, status);
  }
  const accessToken = typeof body.access_token === "string" ? body.access_token : "";
  const refreshToken = typeof body.refresh_token === "string" ? body.refresh_token : "";
  if (accessToken.length === 0 || refreshToken.length === 0) {
    throw new NativeAuthError("invalid_token_response", status);
  }
  return { accessToken, refreshToken };
}
