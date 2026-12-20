/**
 * Native sign-in flow shared by the desktop and mobile hosts (contract §8):
 * system-browser OAuth 2.1 with PKCE S256 via `nsh-oauth2`, opaque access
 * token kept in memory only, refresh token in the OS keychain via the
 * self-built `gomate-native` nshm (`SecureStore`), refresh rotation on start,
 * and logout that revokes before deleting the keychain entry. The desktop
 * waiting screen offers Cancel (`closeAuthSession`); closing the browser or
 * an `access_denied` callback shows 「已取消登录」.
 */

import { host, signal, Text, View } from "nsh";
import { getMeWithToken } from "./api";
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
  const account = signal("");

  // Access token: memory only. Refresh token: only in the OS keychain.
  let accessToken: string | null = null;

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

  async function refresh(refreshToken: string): Promise<string> {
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
    return next.accessToken;
  }

  async function loadAccount(token: string): Promise<void> {
    const me = await getMeWithToken(config.apiBase, token);
    account.set(me?.email || me?.nickname || "");
  }

  async function restore(): Promise<void> {
    let stored: string | null = null;
    try {
      stored = await bridge.secureStore.get(REFRESH_TOKEN_KEY);
    } catch {
      stored = null;
    }
    if (!stored) {
      phase.set("signedOut");
      return;
    }
    try {
      const token = await refresh(stored);
      accessToken = token;
      await loadAccount(token);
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

  async function signIn(): Promise<void> {
    if (busy() || phase() === "waiting" || phase() === "signedIn") return;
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
      await loadAccount(tokens.accessToken);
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
      let stored: string | null = null;
      try {
        stored = await bridge.secureStore.get(REFRESH_TOKEN_KEY);
      } catch {
        stored = null;
      }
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
      account.set("");
      phase.set("signedOut");
      busy.set(false);
    }
  }

  void restore();

  return (
    <View class="flex-1 bg-background">
      <View class="w-full max-w-[420px] self-center flex-1 gap-4 p-5">
        <View class="gap-4 rounded-(--radius-panel) border border-border bg-card p-6 shadow-card">
          <View class="flex-row items-center gap-2">
            <BrandMark size={28} />
            <Text class="text-base font-extrabold tracking-tight text-foreground">GoMate</Text>
          </View>

          <If when={phase() === "checking"}>
            <Text testID="native-checking" class="text-base text-muted-foreground">
              正在恢复登录状态…
            </Text>
          </If>

          <If when={phase() === "signedOut"}>
            <View class="gap-3">
              <Text
                testID="native-title"
                role="header"
                accessibilityLevel={1}
                class="text-2xl font-extrabold tracking-tight text-foreground"
              >
                登录 GoMate
              </Text>
              <Text class="text-sm text-muted-foreground">
                使用系统浏览器登录，登录后会自动回到这里。
              </Text>
              <If when={notice() !== null}>
                <Text testID="native-notice" class="text-base text-foreground">
                  {notice() ?? ""}
                </Text>
              </If>
              <If when={error() !== null}>
                <Text testID="native-error" class="text-base text-destructive">
                  {error() ?? ""}
                </Text>
              </If>
              <View
                testID="native-sign-in"
                role="button"
                accessibilityState={{ disabled: busy() }}
                onPress={() => {
                  void signIn();
                }}
                class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) bg-primary px-5 py-3 shadow-amber active:bg-(--amber-deep)"
              >
                <Text class="text-base font-bold text-primary-foreground">使用浏览器登录</Text>
              </View>
            </View>
          </If>

          <If when={phase() === "waiting"}>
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
          </If>

          <If when={phase() === "signedIn"}>
            <View class="gap-3">
              <Text
                testID="native-signed-in"
                role="header"
                accessibilityLevel={1}
                class="text-2xl font-extrabold tracking-tight text-foreground"
              >
                已登录
              </Text>
              <Text testID="native-account" class="text-base text-foreground">
                {account()}
              </Text>
              <View
                testID="native-sign-out"
                role="button"
                accessibilityState={{ disabled: busy() }}
                onPress={() => {
                  void signOut();
                }}
                class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-destructive bg-card px-5 py-3 active:bg-(--pink)"
              >
                <Text class="text-base font-semibold text-destructive">退出登录</Text>
              </View>
            </View>
          </If>
        </View>
      </View>
    </View>
  );
}
