/**
 * GoMate shared UI — Phase 0 thin slice:
 * open an activity → sign in (email + password) → return to the same activity
 * → join explicitly. Shared by the Web, desktop and mobile hosts, plus the
 * native sign-in pages `/login?oauth_query` and `/consent`
 * (docs/design-oauth-consent.md, contract §8).
 */

import { host, openUrl, signal, Text, UrlScheme, View } from "nsh";
import { Input } from "nsh/base";
import { ApiError } from "@gomate/api-client";
import {
  getActivity,
  getPublicOAuthClient,
  getWebSession,
  joinActivity,
  signInWithEmail,
  signOutWeb,
  signUpWithEmail,
  submitOAuthConsent,
} from "./api";
import {
  CONSENT_COPY,
  consentDescription,
  consentTitle,
  currentAccountLabel,
  errorMessage,
  lifecycleLabel,
  spotsLabel,
} from "./messages";
import {
  classifyConsentError,
  isAllowedCallbackUrl,
  isAllowedRedirectUri,
  isOAuthQueryExpired,
  parseOAuthQuery,
  scopeCopy,
  type ConsentFailure,
} from "./oauth";
import { parseRoute, routeToPath, type Route } from "./routes";
import type { ActivityDetail } from "./types";

const DEFAULT_APP_NAME = "GoMate 应用";

type ConsentView =
  | { phase: "loading" }
  | {
      phase: "ready";
      appName: string;
      redirectUri: string;
      scopes: string[];
      account: string;
      oauthQuery: string;
      state: string | null;
    }
  | { phase: "expired" }
  | { phase: "abnormal" }
  | { phase: "failed" }
  // The callback URL was handed to the OS (NSH Web opens a new tab): this tab
  // stays in a terminal state, with no actions and no further requests.
  | { phase: "accepted" }
  | { phase: "cancelled" };

function initialRoute(): Route {
  const fromAddress = parseRoute(UrlScheme.url());
  if (fromAddress) return fromAddress;
  const params = host.params as Record<string, unknown> | undefined;
  const activityId = params?.["activity_id"];
  if (typeof activityId === "string" && activityId.length > 0) {
    return { name: "activity", id: activityId };
  }
  return { name: "home" };
}

function failureOf(error: unknown): ConsentFailure {
  if (error instanceof ApiError) return classifyConsentError(error.code, error.status);
  return "generic";
}

/** `window.close()` is best effort in the Web sandbox; failure has no effect. */
function closeThisPage(): void {
  try {
    const scope = globalThis as unknown as {
      close?: () => void;
      window?: { close?: () => void };
    };
    if (typeof scope.window?.close === "function") scope.window.close();
    else if (typeof scope.close === "function") scope.close();
  } catch {
    // Nothing to close here (or the browser refused): the page stays as it is.
  }
}

export function GoMateApp(props: { initialRoute?: Route } = {}) {
  const start = props.initialRoute ?? initialRoute();
  const route = signal<Route>(start);
  const detail = signal<ActivityDetail | null>(null);
  const loading = signal(false);
  const loadError = signal<string | null>(null);
  const busy = signal(false);
  const actionError = signal<string | null>(null);
  const notice = signal<string | null>(null);
  const email = signal("");
  const password = signal("");
  const loginBusy = signal(false);
  const loginError = signal<string | null>(null);
  const loginMode = signal<"sign-in" | "sign-up">("sign-in");
  const consent = signal<ConsentView>({ phase: "loading" });
  const consentBusy = signal(false);
  const consentAction = signal<"accept" | "cancel" | null>(null);
  const consentError = signal<string | null>(null);
  const consentGeneration = signal(0);

  async function loadActivity(id: string): Promise<void> {
    loading.set(true);
    loadError.set(null);
    try {
      const next = await getActivity(id);
      const current = route();
      if (current.name === "activity" && current.id === id) detail.set(next);
    } catch (error) {
      const current = route();
      if (current.name === "activity" && current.id === id) {
        loadError.set(
          error instanceof ApiError ? errorMessage(error.code) : "网络异常，请稍后重试",
        );
      }
    } finally {
      loading.set(false);
    }
  }

  function resetConsent(): void {
    consentGeneration.set(consentGeneration() + 1);
    consentBusy.set(false);
    consentAction.set(null);
    consentError.set(null);
  }

  async function loadConsent(oauthQuery: string | null): Promise<void> {
    const generation = consentGeneration() + 1;
    consentGeneration.set(generation);
    const stillHere = (): boolean =>
      route().name === "consent" && consentGeneration() === generation;
    consentError.set(null);
    consentBusy.set(false);
    consentAction.set(null);
    consent.set({ phase: "loading" });

    const info = parseOAuthQuery(oauthQuery);
    if (!oauthQuery || info === null || !info.clientId || !info.redirectUri) {
      consent.set({ phase: "expired" });
      return;
    }
    // Defense in depth (design §5/§6.4): block a foreign callback before any
    // consent submission can be made from this page.
    if (!isAllowedRedirectUri(info.redirectUri)) {
      consent.set({ phase: "abnormal" });
      return;
    }
    if (isOAuthQueryExpired(info)) {
      consent.set({ phase: "expired" });
      return;
    }

    let session;
    try {
      session = await getWebSession();
    } catch (error) {
      if (!stillHere()) return;
      const failure = failureOf(error);
      if (failure === "unauthenticated") {
        navigate({ name: "login", next: "/", oauthQuery });
      } else if (failure === "expired") {
        consent.set({ phase: "expired" });
      } else if (failure === "abnormal") {
        consent.set({ phase: "abnormal" });
      } else {
        consent.set({ phase: "failed" });
      }
      return;
    }
    if (!stillHere()) return;
    if (session === null) {
      navigate({ name: "login", next: "/", oauthQuery });
      return;
    }

    let appName = DEFAULT_APP_NAME;
    try {
      const client = await getPublicOAuthClient(info.clientId);
      const name = typeof client.client_name === "string" ? client.client_name.trim() : "";
      if (name.length > 0) appName = name;
    } catch (error) {
      if (!stillHere()) return;
      const failure = failureOf(error);
      if (failure === "unauthenticated") {
        navigate({ name: "login", next: "/", oauthQuery });
        return;
      }
      if (failure === "expired") {
        consent.set({ phase: "expired" });
        return;
      }
      if (failure === "abnormal") {
        consent.set({ phase: "abnormal" });
        return;
      }
      // The name is decoration: a missing or failed lookup falls back to the
      // generic name and the server still verifies the query on submit.
      appName = DEFAULT_APP_NAME;
    }
    if (!stillHere()) return;

    const user = session.user;
    const account = user.email || user.nickname || user.name || "";
    consent.set({
      phase: "ready",
      appName,
      redirectUri: info.redirectUri,
      scopes: info.scopes,
      account,
      oauthQuery: info.raw,
      state: info.state,
    });
  }

  function navigate(next: Route, updateAddress = true): void {
    actionError.set(null);
    notice.set(null);
    loginError.set(null);
    route.set(next);
    if (next.name !== "activity") {
      detail.set(null);
      loadError.set(null);
      loading.set(false);
    }
    if (next.name === "login") {
      password.set("");
      loginMode.set("sign-in");
    }
    if (next.name !== "consent") resetConsent();
    if (updateAddress) {
      try {
        UrlScheme.setUrl(routeToPath(next), { history: "push" });
      } catch {
        // The address bar is best effort; in-app state still drives the flow.
      }
    }
    if (next.name === "activity") void loadActivity(next.id);
    if (next.name === "consent") void loadConsent(next.oauthQuery);
  }

  async function submitLogin(): Promise<void> {
    if (loginBusy()) return;
    const current = route();
    const emailValue = email().trim();
    if (emailValue.length === 0 || password().length === 0) {
      loginError.set("请输入邮箱和密码");
      return;
    }
    loginBusy.set(true);
    loginError.set(null);
    try {
      if (loginMode() === "sign-up") {
        await signUpWithEmail(emailValue, password());
      } else {
        await signInWithEmail(emailValue, password());
      }
      password.set("");
      if (current.name === "login" && current.oauthQuery !== null) {
        // Native sign-in: never read `next`; continue to consent with the
        // signed query exactly as received.
        navigate({ name: "consent", oauthQuery: current.oauthQuery });
      } else {
        const nextPath = current.name === "login" ? current.next : "/";
        navigate(parseRoute(nextPath) ?? { name: "home" });
      }
    } catch (error) {
      loginError.set(
        error instanceof ApiError ? errorMessage(error.code) : "网络异常，请稍后重试",
      );
    } finally {
      loginBusy.set(false);
    }
  }

  async function submitConsent(accept: boolean): Promise<void> {
    const view = consent();
    if (view.phase !== "ready" || consentBusy()) return;
    consentBusy.set(true);
    consentAction.set(accept ? "accept" : "cancel");
    consentError.set(null);
    try {
      const result = await submitOAuthConsent(accept, view.oauthQuery);
      const url = typeof result.url === "string" ? result.url : "";
      if (result.redirect !== true || url.length === 0 || !isAllowedCallbackUrl(url)) {
        consentBusy.set(false);
        consentAction.set(null);
        consentError.set(CONSENT_COPY.submitFailed);
        return;
      }
      const params = new URL(url).searchParams;
      if (accept) {
        const code = params.get("code") ?? "";
        const returnedState = params.get("state");
        if (code.length === 0 || (view.state !== null && returnedState !== view.state)) {
          consentBusy.set(false);
          consentAction.set(null);
          consentError.set(CONSENT_COPY.submitFailed);
          return;
        }
      }
      let opened = false;
      try {
        const outcome = await openUrl(url);
        opened = outcome.opened;
      } catch {
        opened = false;
      }
      if (!opened) {
        consentBusy.set(false);
        consentAction.set(null);
        consentError.set(CONSENT_COPY.submitFailed);
        return;
      }
      // The callback URL is now with the system (a new tab hands the scheme to
      // the native app): this tab enters a terminal state with no actions and
      // no further requests, so a single-use code cannot be submitted again.
      consentBusy.set(false);
      consentAction.set(null);
      consentError.set(null);
      consent.set({ phase: accept ? "accepted" : "cancelled" });
    } catch (error) {
      const failure = failureOf(error);
      if (failure === "unauthenticated") {
        consentBusy.set(false);
        consentAction.set(null);
        navigate({ name: "login", next: "/", oauthQuery: view.oauthQuery });
      } else if (failure === "expired") {
        consentBusy.set(false);
        consentAction.set(null);
        consent.set({ phase: "expired" });
      } else if (failure === "abnormal") {
        consentBusy.set(false);
        consentAction.set(null);
        consent.set({ phase: "abnormal" });
      } else {
        consentBusy.set(false);
        consentAction.set(null);
        consentError.set(CONSENT_COPY.submitFailed);
      }
    }
  }

  async function switchAccount(): Promise<void> {
    const view = consent();
    if (view.phase !== "ready" || consentBusy()) return;
    consentBusy.set(true);
    consentError.set(null);
    try {
      await signOutWeb();
      navigate({ name: "login", next: "/", oauthQuery: view.oauthQuery });
    } catch {
      consentBusy.set(false);
      consentError.set(CONSENT_COPY.submitFailed);
    }
  }

  async function join(): Promise<void> {
    const current = route();
    const currentDetail = detail();
    if (current.name !== "activity" || currentDetail === null || busy()) return;
    busy.set(true);
    actionError.set(null);
    notice.set(null);
    try {
      const updated = await joinActivity(currentDetail.id, currentDetail.plan_revision);
      const still = route();
      if (still.name === "activity" && still.id === currentDetail.id) {
        // The joined status line below shows「已加入，等发起人确认成行」.
        detail.set(updated);
      }
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.code === "unauthenticated") {
          const target = route();
          if (target.name === "activity") {
            navigate({ name: "login", next: routeToPath(target), oauthQuery: null });
          }
        } else {
          actionError.set(errorMessage(error.code));
          if (
            error.code === "plan_changed" ||
            error.code === "activity_full" ||
            error.code === "recruitment_closed" ||
            error.code === "activity_started" ||
            error.code === "activity_cancelled" ||
            error.code === "removed_cannot_rejoin" ||
            error.code === "not_found"
          ) {
            await loadActivity(currentDetail.id);
          }
        }
      } else {
        actionError.set("网络异常，请稍后重试");
      }
    } finally {
      busy.set(false);
    }
  }

  // Follow browser back/forward and links opened while the app runs.
  try {
    const follow = ({ url }: { url: string }) => {
      const next = parseRoute(url);
      if (next === null) return;
      if (routeToPath(route()) === routeToPath(next)) return;
      navigate(next, false);
    };
    UrlScheme.on("change", follow);
    UrlScheme.on("open", follow);
  } catch {
    // Some hosts have no address bar yet; host params seed the first route.
  }

  if (start.name === "activity") void loadActivity(start.id);
  if (start.name === "consent") void loadConsent(start.oauthQuery);

  const consentScopes = (): ReturnType<typeof scopeCopy> => {
    const view = consent();
    return view.phase === "ready" ? scopeCopy(view.scopes) : { identity: null, offline: false };
  };

  return (
    <View class="flex-1 bg-background">
      <If when={route().name === "consent"}>
        <View class="w-full max-w-[420px] self-center gap-4 px-5 pb-8 pt-24">
          <Text class="text-base font-semibold text-foreground">GoMate</Text>

          <If when={consent().phase === "loading"}>
            <Text
              testID="consent-loading"
              role="header"
              accessibilityLevel={1}
              class="text-xl font-semibold text-muted-foreground"
            >
              {CONSENT_COPY.loading}
            </Text>
          </If>

          <If when={consent().phase === "expired"}>
            <Text
              testID="consent-expired-title"
              role="header"
              accessibilityLevel={1}
              class="text-2xl font-semibold text-foreground"
            >
              {CONSENT_COPY.expiredTitle}
            </Text>
            <Text testID="consent-expired-body" class="text-base text-muted-foreground">
              {CONSENT_COPY.expiredBody}
            </Text>
            <Text class="text-sm text-muted-foreground">{CONSENT_COPY.expiredFooter}</Text>
            <View
              testID="consent-close"
              role="button"
              onPress={closeThisPage}
              class="min-h-11 items-center justify-center rounded-(--radius) border border-border px-5 py-3"
            >
              <Text class="text-base text-foreground">{CONSENT_COPY.close}</Text>
            </View>
          </If>

          <If when={consent().phase === "abnormal"}>
            <Text
              testID="consent-abnormal-title"
              role="header"
              accessibilityLevel={1}
              class="text-2xl font-semibold text-destructive"
            >
              {CONSENT_COPY.abnormalTitle}
            </Text>
            <Text testID="consent-abnormal-body" class="text-base text-muted-foreground">
              {CONSENT_COPY.abnormalBody}
            </Text>
            <View
              testID="consent-close"
              role="button"
              onPress={closeThisPage}
              class="min-h-11 items-center justify-center rounded-(--radius) border border-border px-5 py-3"
            >
              <Text class="text-base text-foreground">{CONSENT_COPY.close}</Text>
            </View>
          </If>

          <If when={consent().phase === "failed"}>
            <Text testID="consent-failed" class="text-base text-destructive">
              {CONSENT_COPY.submitFailed}
            </Text>
            <View
              testID="consent-close"
              role="button"
              onPress={closeThisPage}
              class="min-h-11 items-center justify-center rounded-(--radius) border border-border px-5 py-3"
            >
              <Text class="text-base text-foreground">{CONSENT_COPY.close}</Text>
            </View>
          </If>

          <If when={consent().phase === "accepted" || consent().phase === "cancelled"}>
            <Text
              testID="consent-terminal-title"
              role="header"
              accessibilityLevel={1}
              class="text-2xl font-semibold text-foreground"
            >
              {consent().phase === "accepted"
                ? CONSENT_COPY.terminalAllowTitle
                : CONSENT_COPY.terminalCancelTitle}
            </Text>
            <Text testID="consent-terminal-body" class="text-base text-muted-foreground">
              {CONSENT_COPY.terminalBody}
            </Text>
            <View
              testID="consent-close"
              role="button"
              onPress={closeThisPage}
              class="min-h-11 items-center justify-center rounded-(--radius) border border-border px-5 py-3"
            >
              <Text class="text-base text-foreground">{CONSENT_COPY.close}</Text>
            </View>
          </If>

          <If when={consent().phase === "ready"}>
            <Text
              testID="consent-title"
              role="header"
              accessibilityLevel={1}
              class="text-2xl font-semibold text-foreground"
            >
              {consentTitle(consent().phase === "ready" ? (consent() as { appName: string }).appName : "")}
            </Text>
            <Text testID="consent-description" class="text-base text-muted-foreground">
              {consentDescription(consent().phase === "ready" ? (consent() as { appName: string }).appName : "")}
            </Text>

            <View role="list" class="gap-2">
              <If when={consentScopes().identity !== null}>
                <View role="row">
                  <Text testID="consent-scope" class="text-base text-foreground">
                    {consentScopes().identity ?? ""}
                  </Text>
                </View>
              </If>
              <If when={consentScopes().offline}>
                <View role="row" class="gap-1">
                  <Text testID="consent-scope" class="text-base text-foreground">
                    在这台设备上保持登录（30 天）
                  </Text>
                  <Text testID="consent-scope-note" class="text-sm text-muted-foreground">
                    {CONSENT_COPY.offlineNote}
                  </Text>
                </View>
              </If>
            </View>

            <View class="gap-1 rounded-(--radius) bg-muted p-4">
              <Text class="text-sm text-muted-foreground">{CONSENT_COPY.redirectLabel}</Text>
              <Text testID="consent-redirect-uri" class="text-sm font-medium text-foreground">
                {consent().phase === "ready" ? (consent() as { redirectUri: string }).redirectUri : ""}
              </Text>
            </View>

            <View class="gap-1">
              <Text testID="consent-account" class="text-sm text-muted-foreground">
                {currentAccountLabel(consent().phase === "ready" ? (consent() as { account: string }).account : "")}
              </Text>
              <View
                testID="consent-switch-account"
                role="button"
                accessibilityState={{ disabled: consentBusy() }}
                onPress={() => {
                  void switchAccount();
                }}
                class="self-start py-2"
              >
                <Text class="text-sm text-muted-foreground underline">
                  {CONSENT_COPY.switchAccount}
                </Text>
              </View>
            </View>

            <If when={consentError() !== null}>
              <Text testID="consent-error" class="text-base text-destructive">
                {consentError() ?? ""}
              </Text>
            </If>

            <View class="gap-2">
              <View
                testID="consent-allow"
                role="button"
                accessibilityState={{ disabled: consentBusy() }}
                onPress={() => {
                  void submitConsent(true);
                }}
                class="min-h-11 w-full items-center justify-center rounded-(--radius) bg-primary px-5 py-3 active:bg-primary/90"
              >
                <Text class="text-base text-primary-foreground">
                  {consentBusy() && consentAction() === "accept"
                    ? CONSENT_COPY.allowing
                    : CONSENT_COPY.allow}
                </Text>
              </View>
              <View
                testID="consent-cancel"
                role="button"
                accessibilityState={{ disabled: consentBusy() }}
                onPress={() => {
                  void submitConsent(false);
                }}
                class="min-h-11 w-full items-center justify-center rounded-(--radius) border border-border px-5 py-3"
              >
                <Text class="text-base text-foreground">{CONSENT_COPY.cancel}</Text>
              </View>
            </View>

          </If>
        </View>
      </If>

      <If when={route().name !== "consent"}>
        <View class="w-full max-w-[560px] self-center flex-1 gap-4 p-5">
          <Text class="text-2xl font-semibold text-foreground">GoMate</Text>

          <If when={route().name === "activity"}>
            <If when={loading()}>
              <Text testID="loading" class="text-base text-muted-foreground">
                加载中…
              </Text>
            </If>

            <If when={!loading() && loadError() !== null}>
              <Text testID="load-error" class="text-base text-destructive">
                {loadError() ?? ""}
              </Text>
            </If>

            <If when={!loading() && loadError() === null && detail() !== null}>
              <View class="gap-2">
                <Text testID="activity-title" class="text-xl font-semibold text-foreground">
                  {detail()?.title ?? ""}
                </Text>
                <Text testID="activity-lifecycle" class="text-sm text-muted-foreground">
                  {lifecycleLabel(detail()?.lifecycle ?? "")}
                </Text>
                <Text testID="activity-host" class="text-sm text-muted-foreground">
                  发起人：{detail()?.host.nickname ?? ""}
                </Text>
                <Text testID="activity-location" class="text-sm text-muted-foreground">
                  {detail()?.primary_location.name ?? ""}
                </Text>
                <Text testID="activity-spots" class="text-sm text-muted-foreground">
                  {spotsLabel(
                    detail()?.going_count ?? 0,
                    detail()?.capacity ?? 0,
                    detail()?.spots_left ?? 0,
                  )}
                </Text>
              </View>

              <If when={notice() !== null}>
                <Text testID="notice" class="text-base text-foreground">
                  {notice() ?? ""}
                </Text>
              </If>

              <If when={actionError() !== null}>
                <Text testID="action-error" class="text-base text-destructive">
                  {actionError() ?? ""}
                </Text>
              </If>

              <If when={detail()?.viewer === null}>
                <View
                  testID="login-to-join"
                  role="button"
                  onPress={() => {
                    const current = route();
                    if (current.name === "activity") {
                      navigate({ name: "login", next: routeToPath(current), oauthQuery: null });
                    }
                  }}
                  class="rounded-(--radius) bg-primary px-5 py-3 active:bg-primary/90"
                >
                  <Text class="text-base text-primary-foreground">登录后加入</Text>
                </View>
              </If>

              <If when={detail()?.viewer?.can_join === true && detail()?.viewer?.joined !== true}>
                <View
                  testID="join"
                  role="button"
                  onPress={() => {
                    void join();
                  }}
                  class="rounded-(--radius) bg-primary px-5 py-3 active:bg-primary/90"
                >
                  <Text class="text-base text-primary-foreground">
                    {busy() ? "加入中…" : "加入活动"}
                  </Text>
                </View>
              </If>

              <If when={detail()?.viewer?.joined === true}>
                <Text testID="joined-status" class="text-base font-medium text-foreground">
                  {detail()?.viewer?.role === "host" ? "你是发起人" : "已加入，等发起人确认成行"}
                </Text>
              </If>

              <If
                when={
                  detail()?.viewer !== null &&
                  detail()?.viewer !== undefined &&
                  detail()?.viewer?.joined !== true &&
                  detail()?.viewer?.can_join !== true
                }
              >
                <Text testID="cannot-join" class="text-base text-muted-foreground">
                  {detail()?.spots_left === 0
                    ? "这场已满，未能加入"
                    : lifecycleLabel(detail()?.lifecycle ?? "") === "已取消"
                      ? "活动已取消"
                      : "当前无法加入"}
                </Text>
              </If>
            </If>
          </If>

          <If when={route().name === "login"}>
            <View class="gap-3">
              <Text
                testID="login-title"
                role="header"
                accessibilityLevel={1}
                class="text-xl font-semibold text-foreground"
              >
                {loginMode() === "sign-up" ? "注册 GoMate" : "登录 GoMate"}
              </Text>
              <Text class="text-sm text-muted-foreground">
                {route().name === "login" &&
                (route() as { oauthQuery: string | null }).oauthQuery !== null
                  ? CONSENT_COPY.loginSubtitleOAuth
                  : "使用邮箱和密码登录后，会回到刚才的活动。"}
              </Text>
              <Input
                testID="email"
                value={email()}
                onChange={(e) => email.set(e.value)}
                placeholder="邮箱"
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="email"
                class="h-11 w-full rounded-(--radius) border border-border bg-background px-3 text-base text-foreground"
              />
              <Input
                testID="password"
                value={password()}
                onChange={(e) => password.set(e.value)}
                placeholder="密码"
                masked={true}
                autoComplete={loginMode() === "sign-up" ? "new-password" : "current-password"}
                onSubmit={() => {
                  void submitLogin();
                }}
                class="h-11 w-full rounded-(--radius) border border-border bg-background px-3 text-base text-foreground"
              />
              <If when={loginError() !== null}>
                <Text testID="login-error" class="text-base text-destructive">
                  {loginError() ?? ""}
                </Text>
              </If>
              <View
                testID="sign-in"
                role="button"
                accessibilityState={{ disabled: loginBusy() }}
                onPress={() => {
                  void submitLogin();
                }}
                class="min-h-11 w-full items-center justify-center rounded-(--radius) bg-primary px-5 py-3 active:bg-primary/90"
              >
                <Text class="text-base text-primary-foreground">
                  {loginBusy()
                    ? loginMode() === "sign-up"
                      ? "注册中…"
                      : "登录中…"
                    : loginMode() === "sign-up"
                      ? "注册"
                      : "登录"}
                </Text>
              </View>
              <View
                testID="toggle-auth-mode"
                role="button"
                onPress={() => {
                  loginError.set(null);
                  loginMode.set(loginMode() === "sign-in" ? "sign-up" : "sign-in");
                }}
                class="self-start py-2"
              >
                <Text class="text-sm text-muted-foreground">
                  {loginMode() === "sign-in" ? "还没有账号？注册" : "已有账号？登录"}
                </Text>
              </View>
              <If
                when={
                  route().name === "login" &&
                  (route() as { oauthQuery: string | null }).oauthQuery === null
                }
              >
                <View
                  testID="back-to-activity"
                  role="button"
                  onPress={() => {
                    const current = route();
                    if (current.name === "login") {
                      navigate(parseRoute(current.next) ?? { name: "home" });
                    }
                  }}
                  class="px-2 py-2"
                >
                  <Text class="text-sm text-muted-foreground">返回</Text>
                </View>
              </If>
              <If
                when={
                  route().name === "login" &&
                  (route() as { oauthQuery: string | null }).oauthQuery !== null
                }
              >
                <Text testID="login-oauth-footer" class="text-sm text-muted-foreground">
                  {CONSENT_COPY.loginFooter}
                </Text>
              </If>
            </View>
          </If>

          <If when={route().name === "home"}>
            <Text testID="home-hint" class="text-base text-foreground">
              请从活动链接打开一个活动。
            </Text>
          </If>
        </View>
      </If>
    </View>
  );
}
