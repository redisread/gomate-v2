import { ApiError } from "../../../packages/api-client/src";
import { expect, test } from "nsh/test";
import { createAuthStore, type AuthStoreOptions } from "@gomate/app/stores";
import type { AppRuntime } from "../../../packages/app/src/app/runtime";
import type { Route } from "../../../packages/app/src/navigation/routes";

const loginRoute: Route = { name: "login", next: "/activities/activity-1", mode: "sign-in" };

function options(overrides: Partial<AuthStoreOptions> = {}): AuthStoreOptions {
  let current = loginRoute;
  return {
    runtime: null,
    route: () => current,
    navigate: (next) => {
      current = next;
    },
    loginDestination: (nextPath) => ({ name: "activity", id: nextPath }),
    ...overrides,
  };
}

function nativeRuntime(overrides: Partial<AppRuntime> = {}): AppRuntime {
  return {
    apiBase: "https://api.gomate.live",
    webBase: "https://gomate.live",
    accessToken: () => "access-token",
    refreshAccessToken: async () => "access-token",
    onUnauthorized: () => undefined,
    getSession: async () => ({ id: "native-user" }),
    signInWithPassword: async () => undefined,
    signUpWithPassword: async () => undefined,
    signOut: async () => undefined,
    sendVerificationEmail: async () => undefined,
    ...overrides,
  };
}

test("auth store uses the web sign-in API, trims email, and updates the session", async () => {
  let received: { email: string; password: string } | null = null;
  const navigated: Route[] = [];
  const store = createAuthStore(
    options({
      navigate: (next) => navigated.push(next),
      signInWithEmail: async (email, password) => {
        received = { email, password };
        return { user: { id: "web-user", email, name: "Web User", nickname: "Web" } };
      },
    }),
  );
  store.email.set("  user@example.com ");
  store.password.set("password");

  await store.submitLogin();

  expect(received).toEqual({ email: "user@example.com", password: "password" });
  expect(store.session()).toEqual({
    id: "web-user",
    email: "user@example.com",
    name: "Web User",
    nickname: "Web",
  });
  expect(store.sessionReady()).toBe(true);
  expect(store.password()).toBe("");
  expect(navigated).toEqual([{ name: "activity", id: "/activities/activity-1" }]);
  expect(store.loginBusy()).toBe(false);
});

test("auth store uses native sign-up and gets the native session before navigating", async () => {
  const calls: string[] = [];
  const runtime = nativeRuntime({
    signUpWithPassword: async (email, password) => {
      calls.push(`sign-up:${email}:${password}`);
    },
    getSession: async () => {
      calls.push("session");
      return { id: "native-user", email: "native@example.com" };
    },
  });
  const store = createAuthStore(
    options({
      runtime,
      initialMode: "sign-up",
      navigate: (next) => calls.push(`navigate:${next.name}`),
    }),
  );
  store.email.set("native@example.com");
  store.password.set("password");
  store.loginMode.set("sign-up");

  await store.submitLogin();

  expect(calls).toEqual(["sign-up:native@example.com:password", "session", "navigate:activity"]);
  expect(store.session()?.id).toBe("native-user");
  expect(store.sessionReady()).toBe(true);
});

test("login activity summaries use the shared cache and ignore stale route results", async () => {
  const activity = { id: "activity-1", title: "Cached activity" } as never;
  const cache = { "activity-1": activity };
  let fetches = 0;
  const store = createAuthStore(
    options({
      activityCache: cache,
      fetchActivity: async () => {
        fetches += 1;
        return activity;
      },
    }),
  );

  await store.loadLoginSummary(loginRoute);
  expect(store.loginSummary()).toBe(activity);
  expect(fetches).toBe(0);

  let resolve!: (value: typeof activity) => void;
  const uncached = { name: "login", next: "/activities/activity-2", mode: "sign-in" } as const;
  const pending = createAuthStore(
    options({
      fetchActivity: () =>
        new Promise((done) => {
          resolve = done;
        }),
    }),
  );
  const request = pending.loadLoginSummary(uncached);
  pending.enterRoute({ name: "discover", cityId: null, type: null, tagIds: [] });
  resolve({ id: "activity-2", title: "Stale" } as never);
  await request;
  expect(pending.loginSummary()).toBe(null);
});

test("verify-email maps phases and ignores an older request", async () => {
  let resolve!: () => void;
  const store = createAuthStore(
    options({
      verifyEmailToken: () =>
        new Promise((done) => {
          resolve = done;
        }),
    }),
  );
  const first = store.runVerifyEmail("old-token");
  const second = store.runVerifyEmail(null);
  await second;
  resolve();
  await first;
  expect(store.verifyPhase()).toBe("missing");

  const expired = createAuthStore(
    options({
      verifyEmailToken: async () => {
        throw new ApiError(401, "invalid_token", null);
      },
    }),
  );
  await expired.runVerifyEmail("expired-token");
  expect(expired.verifyPhase()).toBe("expired");

  const invalid = createAuthStore(
    options({
      verifyEmailToken: async () => {
        throw new ApiError(400, "bad_token", null);
      },
    }),
  );
  await invalid.runVerifyEmail("bad-token");
  expect(invalid.verifyPhase()).toBe("invalid");
});

test("reset-password validates locally and invalidates an older submission", async () => {
  let resolve!: () => void;
  const store = createAuthStore(
    options({
      resetPasswordWithToken: () =>
        new Promise((done) => {
          resolve = done;
        }),
    }),
  );
  store.startResetPassword("old-token");
  store.resetPasswordValue.set("short");
  store.resetConfirmValue.set("short");
  await store.submitResetPassword();
  expect(store.resetError()).toBe("密码至少需要 8 位");

  store.resetPasswordValue.set("long-enough");
  store.resetConfirmValue.set("different");
  await store.submitResetPassword();
  expect(store.resetError()).toBe("两次输入的密码不一致");

  store.resetPasswordValue.set("long-enough");
  store.resetConfirmValue.set("long-enough");
  const request = store.submitResetPassword();
  expect(store.resetBusy()).toBe(true);
  store.startResetPassword("new-token");
  resolve();
  await request;
  expect(store.resetToken()).toBe("new-token");
  expect(store.resetPhase()).toBe("form");
  expect(store.resetBusy()).toBe(false);
});
