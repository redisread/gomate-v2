/**
 * Native shell shared by the desktop and mobile hosts (contract §8, task #43):
 * system-browser OAuth 2.1 with PKCE S256 via `nsh-oauth2`, opaque access
 * token kept in memory only, refresh token in the OS keychain via the
 * self-built `gomate-native` nshm (`SecureStore`), refresh rotation on start,
 * and logout that revokes before deleting the keychain entry.
 *
 * Signed in and signed out both render the shared `GoMateApp`: signed out it
 * shows the guest home, and every sign-in entry calls the native flow below.
 * The runtime it passes wires the public API origin + bearer token, 401
 * refresh-and-retry, the session (`GET /v1/me`), sign-out and the native
 * verification-email endpoint. The desktop waiting screen offers Cancel
 * (`closeAuthSession`); closing the browser or an `access_denied` callback
 * shows 「已取消登录」.
 */

import { host, safeArea, signal, Storage, Text, View } from "nsh";
import { GoMateApp } from "./App";
import { getMe, sendVerificationEmailNative } from "./api";
import type { AppRuntime, SessionUser } from "./runtime";
import { BrandMark } from "./warm-ui";
import {
  buildAuthorizeUrl,
  makePkce,
  NATIVE_CALLBACK_SCHEME,
  NATIVE_CLIENT_ID,
  NATIVE_REDIRECT_URI,
  NativeAuthError,
  parseAuthCallback,
  parseTokenSet,
  randomUrlSafe,
  REFRESH_TOKEN_KEY,
  resolveNativeConfig,
  type NativeBridge,
  type NativeConfig,
  type TokenSet,
} from "./native-auth";

interface FormResult {
  status: number;
  ok: boolean;
  data: unknown;
}

async function postForm(url: string, fields: Record<string, string>): Promise<FormResult> {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams(fields).toString(),
  });
  const text = await response.text();
  let data: unknown = null;
  if (text.length > 0) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  return { status: response.status, ok: response.ok, data };
}

export interface GoMateNativeProps {
  bridge: NativeBridge;
  /** Overrides the preview origins; tests and other builds pass `host.params`. */
  config?: Partial<NativeConfig>;
}

/** The slice of the Web Storage API the shared UI reads synchronously. */
interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  clear(): void;
  key(index: number): string | null;
  readonly length: number;
}

export function GoMateNativeApp(props: GoMateNativeProps) {
  const bridge = props.bridge;
  const params = host.params as Record<string, unknown> | undefined;
  const fromHost = resolveNativeConfig(params);
  const config: NativeConfig = {
    authBase: props.config?.authBase ?? fromHost.authBase,
    apiBase: props.config?.apiBase ?? fromHost.apiBase,
  };

  const phase = signal<"checking" | "signedOut" | "waiting" | "signedIn">("checking");
  const busy = signal(false);
  const notice = signal<string | null>(null);
  const error = signal<string | null>(null);

  // Access token: memory only. Refresh token: only in the OS keychain.
  let accessToken: string | null = null;

  // Device storage: preloaded from nsh `Storage` before the first render of
  // GoMateApp, then exposed as synchronous `localStorage`/`sessionStorage`
  // with write-through (`gm:city-id`, `gm:guest-recent-places`).
  const storageCache = new Map<string, string>();

  function installWebStorage(): void {
    try {
      const scope = globalThis as unknown as Record<string, unknown>;
      const make = (): StorageLike => ({
        getItem: (key: string) => storageCache.get(String(key)) ?? null,
        setItem: (key: string, value: string) => {
          const name = String(key);
          const text = String(value);
          storageCache.set(name, text);
          void Storage.setItem(name, text).catch(() => undefined);
        },
        removeItem: (key: string) => {
          const name = String(key);
          storageCache.delete(name);
          void Storage.removeItem(name).catch(() => undefined);
        },
        clear: () => {
          storageCache.clear();
          void Storage.clear().catch(() => undefined);
        },
        key: (index: number) => Array.from(storageCache.keys())[index] ?? null,
        get length() {
          return storageCache.size;
        },
      });
      scope.localStorage = make();
      scope.sessionStorage = make();
    } catch {
      // Without a writable global the shared UI keeps its in-memory state.
    }
  }

  async function loadStorage(): Promise<void> {
    try {
      const keys = await Storage.keys();
      for (const key of keys) {
        const value = await Storage.getItem(key);
        if (value !== null) storageCache.set(key, value);
      }
    } catch {
      // Storage unavailable: the cache starts empty and writes are best effort.
    }
    installWebStorage();
  }

  async function revokeToken(token: string, hint: "refresh_token" | "access_token"): Promise<void> {
    try {
      await postForm(`${config.authBase}/v1/auth/oauth2/revoke`, {
        token,
        token_type_hint: hint,
        client_id: NATIVE_CLIENT_ID,
      });
    } catch {
      // Best effort: the caller still clears local credentials.
    }
  }

  async function exchangeCode(code: string, verifier: string): Promise<TokenSet> {
    const result = await postForm(`${config.authBase}/v1/auth/oauth2/token`, {
      grant_type: "authorization_code",
      code,
      redirect_uri: NATIVE_REDIRECT_URI,
      client_id: NATIVE_CLIENT_ID,
      code_verifier: verifier,
    });
    return parseTokenSet(result.data, result.status);
  }

  async function rotateRefreshToken(refreshToken: string): Promise<string> {
    const result = await postForm(`${config.authBase}/v1/auth/oauth2/token`, {
      grant_type: "refresh_token",
      refresh_token: refreshToken,
      client_id: NATIVE_CLIENT_ID,
    });
    const next = parseTokenSet(result.data, result.status);
    // Rotation invalidates the old refresh token immediately
    // (`refreshTokenReuseInterval: 0`): persist the new one before using it.
    try {
      await bridge.secureStore.set(REFRESH_TOKEN_KEY, next.refreshToken);
    } catch {
      try {
        await bridge.secureStore.delete(REFRESH_TOKEN_KEY);
      } catch {
        // Best effort: the rotated value is already unusable.
      }
      throw new NativeAuthError("keychain_write_failed", 0);
    }
    accessToken = next.accessToken;
    return next.accessToken;
  }

  async function storedRefreshToken(): Promise<string | null> {
    try {
      return await bridge.secureStore.get(REFRESH_TOKEN_KEY);
    } catch {
      return null;
    }
  }

  // Concurrent 401s share one rotation: the old refresh token dies with the
  // first rotation, so a second parallel request would otherwise fail.
  let refreshing: Promise<string | null> | null = null;

  function refreshAccessToken(): Promise<string | null> {
    if (refreshing !== null) return refreshing;
    const run = (async (): Promise<string | null> => {
      const stored = await storedRefreshToken();
      if (!stored) return null;
      try {
        return await rotateRefreshToken(stored);
      } catch (err) {
        if (err instanceof NativeAuthError && err.code === "invalid_grant") {
          try {
            await bridge.secureStore.delete(REFRESH_TOKEN_KEY);
          } catch {
            // Already unusable.
          }
        }
        return null;
      }
    })();
    refreshing = run;
    void run.finally(() => {
      if (refreshing === run) refreshing = null;
    });
    return run;
  }

  async function loadNativeSession(): Promise<SessionUser | null> {
    // Signed out: no request, the guest home renders without an error banner.
    if (accessToken === null) return null;
    try {
      const me = await getMe();
      if (!me || typeof me.user_id !== "string" || me.user_id.length === 0) return null;
      return {
        id: me.user_id,
        email: me.email ?? null,
        name: me.name ?? null,
        nickname: me.nickname ?? null,
        image: me.avatar_url ?? null,
      };
    } catch {
      return null;
    }
  }

  async function restore(): Promise<void> {
    await loadStorage();
    const stored = await storedRefreshToken();
    if (!stored) {
      phase.set("signedOut");
      return;
    }
    try {
      await rotateRefreshToken(stored);
      phase.set("signedIn");
    } catch (err) {
      accessToken = null;
      if (err instanceof NativeAuthError) {
        if (err.code === "invalid_grant") {
          try {
            await bridge.secureStore.delete(REFRESH_TOKEN_KEY);
          } catch {
            // Already unusable.
          }
        }
        error.set("登录已失效，请重新登录");
      } else {
        error.set("网络异常，请稍后重试");
      }
      phase.set("signedOut");
    }
  }

  async function startSignIn(): Promise<void> {
    if (busy() || phase() === "checking" || phase() === "waiting") return;
    busy.set(true);
    notice.set(null);
    error.set(null);
    try {
      const pkce = await makePkce();
      const state = randomUrlSafe(16);
      const url = buildAuthorizeUrl(config, { state, codeChallenge: pkce.challenge });
      phase.set("waiting");
      const callback = await bridge.openAuthSession({
        url,
        callbackScheme: NATIVE_CALLBACK_SCHEME,
        ephemeral: false,
      });
      if (callback === null) {
        phase.set("signedOut");
        notice.set("已取消登录");
        return;
      }
      const parsed = parseAuthCallback(callback, state);
      if (parsed.kind === "cancelled") {
        phase.set("signedOut");
        notice.set("已取消登录");
        return;
      }
      if (parsed.kind === "error") {
        phase.set("signedOut");
        error.set("登录未完成，请稍后重试");
        return;
      }
      const tokens = await exchangeCode(parsed.code, pkce.verifier);
      try {
        await bridge.secureStore.set(REFRESH_TOKEN_KEY, tokens.refreshToken);
      } catch {
        // The refresh token could not be stored securely: never leave it
        // usable, revoke it with the server before giving up.
        await revokeToken(tokens.refreshToken, "refresh_token");
        phase.set("signedOut");
        error.set("无法安全保存登录信息，请稍后重试");
        return;
      }
      accessToken = tokens.accessToken;
      phase.set("signedIn");
    } catch (err) {
      phase.set("signedOut");
      if (err instanceof NativeAuthError) error.set("登录未完成，请稍后重试");
      else error.set("网络异常，请稍后重试");
    } finally {
      busy.set(false);
    }
  }

  async function cancelSignIn(): Promise<void> {
    if (phase() !== "waiting") return;
    try {
      await bridge.closeAuthSession();
    } catch {
      // The waiting session may already have ended.
    }
  }

  async function signOut(): Promise<void> {
    if (busy()) return;
    busy.set(true);
    notice.set(null);
    error.set(null);
    try {
      const stored = await storedRefreshToken();
      // Revoke before deleting the keychain entry (contract §8).
      if (stored) await revokeToken(stored, "refresh_token");
      if (accessToken) await revokeToken(accessToken, "access_token");
    } finally {
      try {
        await bridge.secureStore.delete(REFRESH_TOKEN_KEY);
      } catch {
        // Best effort; nothing else can be done from here.
      }
      accessToken = null;
      phase.set("signedOut");
      busy.set(false);
    }
  }

  const expiredListeners = new Set<() => void>();

  function onUnauthorized(): void {
    if (busy() || phase() !== "signedIn") return;
    accessToken = null;
    error.set("登录已失效，请重新登录");
    phase.set("signedOut");
    for (const listener of [...expiredListeners]) {
      try {
        listener();
      } catch {
        // A listener failure must not keep the other listeners from resetting.
      }
    }
  }

  const runtime: AppRuntime = {
    apiBase: config.apiBase,
    webBase: config.authBase,
    accessToken: () => accessToken,
    refreshAccessToken: () => refreshAccessToken(),
    onUnauthorized: () => {
      onUnauthorized();
    },
    onSessionExpired: (listener: () => void) => {
      expiredListeners.add(listener);
      return () => {
        expiredListeners.delete(listener);
      };
    },
    getSession: () => loadNativeSession(),
    signIn: () => {
      void startSignIn();
    },
    signOut: () => signOut(),
    sendVerificationEmail: () => sendVerificationEmailNative(),
  };

  void restore();

  return (
    <View
      class="flex-1 bg-background"
      style={{
        paddingTop: safeArea().top,
        paddingBottom: safeArea().bottom,
        paddingLeft: safeArea().left,
        paddingRight: safeArea().right,
      }}
    >
      <If when={error() !== null || notice() !== null}>
        <View class="w-full items-center gap-1 px-4 pt-3">
          <If when={error() !== null}>
            <Text testID="native-error" class="text-base text-destructive">
              {error() ?? ""}
            </Text>
          </If>
          <If when={notice() !== null}>
            <Text testID="native-notice" class="text-base text-foreground">
              {notice() ?? ""}
            </Text>
          </If>
        </View>
      </If>

      <If when={phase() === "checking"}>
        <View class="w-full max-w-[420px] self-center flex-1 gap-4 p-5">
          <View class="gap-4 rounded-(--radius-panel) border border-border bg-card p-6 shadow-card">
            <View class="flex-row items-center gap-2">
              <BrandMark size={28} />
              <Text class="text-base font-extrabold tracking-tight text-foreground">GoMate</Text>
            </View>
            <Text testID="native-checking" class="text-base text-muted-foreground">
              正在恢复登录状态…
            </Text>
          </View>
        </View>
      </If>

      <If when={phase() === "waiting"}>
        <View class="w-full max-w-[420px] self-center flex-1 gap-4 p-5">
          <View class="gap-4 rounded-(--radius-panel) border border-border bg-card p-6 shadow-card">
            <View class="flex-row items-center gap-2">
              <BrandMark size={28} />
              <Text class="text-base font-extrabold tracking-tight text-foreground">GoMate</Text>
            </View>
            <View class="gap-3">
              <Text
                testID="native-waiting"
                role="header"
                accessibilityLevel={1}
                class="text-2xl font-extrabold tracking-tight text-foreground"
              >
                正在等待浏览器登录…
              </Text>
              <Text class="text-sm text-muted-foreground">
                请在浏览器中完成登录；完成后会自动回到 GoMate。
              </Text>
              <View
                testID="native-cancel"
                role="button"
                onPress={() => {
                  void cancelSignIn();
                }}
                class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
              >
                <Text class="text-base font-semibold text-(--ink-2)">取消</Text>
              </View>
            </View>
          </View>
        </View>
      </If>

      {/* One instance across signed-in and signed-out: logout clears the
          session in place and a refresh failure resets it via onSessionExpired. */}
      <If when={phase() === "signedOut" || phase() === "signedIn"}>
        <GoMateApp runtime={runtime} />
      </If>
    </View>
  );
}
