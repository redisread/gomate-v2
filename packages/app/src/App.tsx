/**
 * GoMate shared UI — Phase 0 thin slice:
 * open an activity → sign in (email + password) → return to the same activity
 * → join explicitly. Shared by the Web, desktop and mobile hosts.
 */

import { host, signal, Text, UrlScheme, View } from "nsh";
import { Input } from "nsh/base";
import { ApiError } from "@gomate/api-client";
import { getActivity, joinActivity, signInWithEmail } from "./api";
import { errorMessage, lifecycleLabel, spotsLabel } from "./messages";
import { parseRoute, routeToPath, type Route } from "./routes";
import type { ActivityDetail } from "./types";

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

export function GoMateApp() {
  const start = initialRoute();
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
    if (next.name === "login") password.set("");
    if (updateAddress) {
      try {
        UrlScheme.setUrl(routeToPath(next), { history: "push" });
      } catch {
        // The address bar is best effort; in-app state still drives the flow.
      }
    }
    if (next.name === "activity") void loadActivity(next.id);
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
      await signInWithEmail(emailValue, password());
      password.set("");
      const nextPath = current.name === "login" ? current.next : "/";
      navigate(parseRoute(nextPath) ?? { name: "home" });
    } catch (error) {
      loginError.set(
        error instanceof ApiError ? errorMessage(error.code) : "网络异常，请稍后重试",
      );
    } finally {
      loginBusy.set(false);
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
            navigate({ name: "login", next: routeToPath(target) });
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

  return (
    <View class="flex-1 bg-background">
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
                    navigate({ name: "login", next: routeToPath(current) });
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
            <Text testID="login-title" class="text-xl font-semibold text-foreground">
              登录 GoMate
            </Text>
            <Text class="text-sm text-muted-foreground">
              使用邮箱和密码登录后，会回到刚才的活动。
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
              class="h-11 rounded-(--radius) border border-border bg-background px-3 text-base text-foreground"
            />
            <Input
              testID="password"
              value={password()}
              onChange={(e) => password.set(e.value)}
              placeholder="密码"
              masked={true}
              autoComplete="current-password"
              onSubmit={() => {
                void submitLogin();
              }}
              class="h-11 rounded-(--radius) border border-border bg-background px-3 text-base text-foreground"
            />
            <If when={loginError() !== null}>
              <Text testID="login-error" class="text-base text-destructive">
                {loginError() ?? ""}
              </Text>
            </If>
            <View
              testID="sign-in"
              role="button"
              onPress={() => {
                void submitLogin();
              }}
              class="rounded-(--radius) bg-primary px-5 py-3 active:bg-primary/90"
            >
              <Text class="text-base text-primary-foreground">
                {loginBusy() ? "登录中…" : "登录"}
              </Text>
            </View>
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
          </View>
        </If>

        <If when={route().name === "home"}>
          <Text testID="home-hint" class="text-base text-foreground">
            请从活动链接打开一个活动。
          </Text>
        </If>
      </View>
    </View>
  );
}
