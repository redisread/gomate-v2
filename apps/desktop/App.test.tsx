import { expect, open, test } from "nsh/test";
import type { StubRequest, StubResponse } from "nsh/test";

// Distinct stub origins exercise explicit host.params on the allowed hosts.
const AUTH = "https://gomate.live:8443";
const API = "https://api.gomate.live:8443";
const TOKEN_KEY = `refresh_token:${AUTH}|${API}`;
const CITY = { id: "city-sz", name: "深圳" };
const ME = {
  user_id: "u-1",
  name: "林墨",
  nickname: "林墨",
  email: "linmo@example.com",
  email_verified: false,
  avatar_url: null,
  bio: null,
  gender: null,
  role: "user",
  status: "active",
  created_at: "2026-12-19T08:00:00.000Z",
};

type Req = StubRequest;
type Handler = (request: StubRequest) => StubResponse | Promise<StubResponse>;
type StubNet = Record<string, StubResponse | Handler>;

interface StoreCall {
  op: "get" | "set" | "delete";
  key: string;
  value?: string;
}

function fakeStore(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const calls: StoreCall[] = [];
  return {
    data,
    calls,
    modules: {
      "gomate-native": {
        "SecureStore.get": async (key: string) => {
          calls.push({ op: "get", key });
          return data.get(key) ?? null;
        },
        "SecureStore.set": async (key: string, value: string) => {
          calls.push({ op: "set", key, value });
          data.set(key, value);
        },
        "SecureStore.delete": async (key: string) => {
          calls.push({ op: "delete", key });
          data.delete(key);
        },
      },
    },
  };
}

function tokens(access: string, refresh: string) {
  return {
    status: 200,
    body: {
      access_token: access,
      refresh_token: refresh,
      token_type: "Bearer",
      expires_in: 3600,
      scope: "profile email offline_access",
    },
  };
}

function form(body: string | null | undefined): Record<string, string> {
  return Object.fromEntries(new URLSearchParams(body ?? ""));
}

function jsonBody(body: string | null | undefined): Record<string, unknown> {
  try {
    const parsed = JSON.parse(body ?? "{}");
    return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function problem(status: number, code: string): StubResponse {
  return {
    status,
    body: { type: `urn:gomate:problem:${code}`, title: code, status, code },
  };
}

function header(request: Req, name: string): string | null {
  const headers = request.headers ?? {};
  const key = Object.keys(headers).find((entry) => entry.toLowerCase() === name);
  return key ? (headers[key] ?? null) : null;
}

function unauthorized() {
  return {
    status: 401,
    body: {
      type: "urn:gomate:problem:unauthenticated",
      title: "unauthenticated",
      status: 401,
      code: "unauthenticated",
    },
  };
}

function apiRoutes(overrides: StubNet = {}): StubNet {
  return {
    "GET */v1/me": (request: StubRequest) => {
      const auth = header(request, "authorization");
      if (auth !== null && auth.startsWith("Bearer ")) return { status: 200, body: ME };
      return unauthorized();
    },
    "GET */v1/cities": { status: 200, body: { items: [CITY] } },
    "GET */v1/tags": { status: 200, body: { items: [] } },
    "GET */v1/me/unread": {
      status: 200,
      body: { total: 0, direct: 0, activity_group: 0, notices: 0 },
    },
    "GET */v1/activities?*": { status: 200, body: { items: [], next_cursor: null } },
    "GET */v1/locations?*": { status: 200, body: { items: [], next_cursor: null } },
    "GET */v1/conversations?*": { status: 200, body: { items: [], next_cursor: null } },
    "GET */v1/notices?*": { status: 200, body: { items: [], next_cursor: null } },
    ...overrides,
  };
}

function launch(store: ReturnType<typeof fakeStore>, network: StubNet) {
  return open("./App.tsx", {
    platform: "macos",
    host: { params: { auth_base: AUTH, api_base: API } },
    modules: store.modules,
    network,
  });
}

test("restore rotates the stored refresh token and uses the access token in memory only", async () => {
  const store = fakeStore({ [TOKEN_KEY]: "rt-old" });
  let refreshBody: Record<string, string> | null = null;
  const meAuth: string[] = [];
  const app = await launch(store, {
    ...apiRoutes(),
    [`POST ${AUTH}/v1/auth/oauth2/token`]: (request: StubRequest) => {
      refreshBody = form(request.body);
      return tokens("at-new", "rt-new");
    },
    ["GET */v1/me"]: (request: StubRequest) => {
      meAuth.push(header(request, "authorization") ?? "");
      return { status: 200, body: ME };
    },
  });

  await app.waitFor("id:app-shell");
  expect(refreshBody).toEqual({
    grant_type: "refresh_token",
    refresh_token: "rt-old",
    client_id: "gomate-native",
  });
  // One GET /v1/me comes from the native restore, one from the shared app's
  // session-start appearance sync; both carry the rotated in-memory token.
  expect(meAuth).toEqual(["Bearer at-new", "Bearer at-new"]);
  expect(store.data.get(TOKEN_KEY)).toBe("rt-new");
  expect(store.calls.filter((call) => call.op === "set")).toEqual([
    { op: "set", key: TOKEN_KEY, value: "rt-new" },
  ]);
  expect(store.data.size).toBe(1);
  expect(JSON.stringify(store.calls)).not.toContain("at-new");
});

test("in-app sign-in posts credentials, stores only the refresh token, and logout revokes before deleting", async () => {
  const store = fakeStore();
  const events: string[] = [];
  const signInBodies: Record<string, unknown>[] = [];
  const revokeBodies: Record<string, string>[] = [];
  const setSpy = store.modules["gomate-native"]["SecureStore.set"];
  const deleteSpy = store.modules["gomate-native"]["SecureStore.delete"];
  store.modules["gomate-native"]["SecureStore.set"] = async (key: string, value: string) => {
    events.push(`set:${key}`);
    await setSpy(key, value);
  };
  store.modules["gomate-native"]["SecureStore.delete"] = async (key: string) => {
    events.push(`delete:${key}`);
    await deleteSpy(key);
  };

  let meAuth: string | null = null;
  const app = await launch(store, {
    ...apiRoutes(),
    [`POST ${API}/v1/auth/native/sign-in`]: (request: StubRequest) => {
      signInBodies.push(jsonBody(request.body));
      return tokens("at-1", "rt-1");
    },
    [`POST ${AUTH}/v1/auth/oauth2/revoke`]: (request: StubRequest) => {
      const body = form(request.body);
      revokeBodies.push(body);
      events.push(`revoke:${body["token_type_hint"] ?? ""}`);
      return { status: 200, body: {} };
    },
    ["GET */v1/me"]: (request: StubRequest) => {
      meAuth = header(request, "authorization");
      return { status: 200, body: ME };
    },
  });

  await app.waitFor("id:guest-login");
  await app.press("id:guest-login");
  await app.waitFor("id:login-page");
  await app.waitFor("id:login-title");
  expect(app.texts()).toContain("登录 GoMate");
  expect(app.shows("id:native-waiting")).toBe(false);
  expect(app.openedUrls().length).toBe(0);

  await app.type("id:email", "linmo@example.com");
  await app.type("id:password", "secret123");
  await app.press("id:sign-in");
  await app.waitFor("id:app-shell");
  expect(signInBodies).toEqual([{ email: "linmo@example.com", password: "secret123" }]);
  expect(
    app.requests().some((r) => r.method === "POST" && r.url === `${API}/v1/auth/native/sign-in`),
  ).toBe(true);
  expect(app.requests().some((r) => r.url.includes("/oauth2/"))).toBe(false);
  expect(app.openedUrls().length).toBe(0);
  expect(meAuth).toBe("Bearer at-1");
  expect(store.data.get(TOKEN_KEY)).toBe("rt-1");
  expect(store.data.size).toBe(1);
  expect(JSON.stringify(store.calls)).not.toContain("at-1");

  await app.press("id:nav-me");
  await app.waitFor("id:me-content");
  expect(app.texts()).toContain("linmo@example.com");
  await app.press("id:sign-out");
  await app.waitFor("id:confirm-action");
  await app.press("id:confirm-action");
  await app.waitFor("id:guest-login");
  expect(revokeBodies).toEqual([
    { token: "rt-1", token_type_hint: "refresh_token", client_id: "gomate-native" },
    { token: "at-1", token_type_hint: "access_token", client_id: "gomate-native" },
  ]);
  expect(store.data.has(TOKEN_KEY)).toBe(false);
  expect(events.indexOf("revoke:refresh_token")).toBeLessThan(
    events.indexOf(`delete:${TOKEN_KEY}`),
  );
  const meRequests = app.requests().filter((r) => r.url.endsWith("/v1/me"));
  expect(meRequests.length).toBeGreaterThanOrEqual(1);
  for (const request of meRequests) {
    expect(header(request, "authorization")).toBe("Bearer at-1");
  }
  expect(app.shows("id:app-shell")).toBe(false);
});

test("desktop sign-up lands signed in and credential errors render the login page copy", async () => {
  const signupStore = fakeStore();
  const signUpBodies: Record<string, unknown>[] = [];
  const signupApp = await launch(signupStore, {
    ...apiRoutes(),
    [`POST ${API}/v1/auth/native/sign-up`]: (request: StubRequest) => {
      signUpBodies.push(jsonBody(request.body));
      return tokens("at-new", "rt-new");
    },
  });
  await signupApp.waitFor("id:guest-login");
  await signupApp.press("id:guest-login");
  await signupApp.waitFor("id:login-title");
  await signupApp.press("id:toggle-auth-mode");
  await signupApp.waitUntil(() => signupApp.texts().includes("注册 GoMate"));
  await signupApp.type("id:email", "new@example.com");
  await signupApp.type("id:password", "secret123");
  await signupApp.press("id:sign-in");
  await signupApp.waitFor("id:app-shell");
  expect(signUpBodies).toEqual([{ email: "new@example.com", password: "secret123" }]);
  expect(signupStore.data.get(TOKEN_KEY)).toBe("rt-new");

  const wrongStore = fakeStore();
  const wrongApp = await launch(wrongStore, {
    ...apiRoutes(),
    [`POST ${API}/v1/auth/native/sign-in`]: problem(400, "invalid_credentials"),
  });
  await wrongApp.waitFor("id:guest-login");
  await wrongApp.press("id:guest-login");
  await wrongApp.waitFor("id:login-title");
  await wrongApp.type("id:email", "linmo@example.com");
  await wrongApp.type("id:password", "wrong-password");
  await wrongApp.press("id:sign-in");
  await wrongApp.waitFor("id:login-error");
  expect(wrongApp.texts()).toContain("邮箱或密码不正确");
  expect(wrongApp.shows("id:app-shell")).toBe(false);
  expect(wrongStore.data.size).toBe(0);
  expect(wrongApp.openedUrls().length).toBe(0);

  const dupStore = fakeStore();
  const dupApp = await launch(dupStore, {
    ...apiRoutes(),
    [`POST ${API}/v1/auth/native/sign-up`]: problem(409, "email_taken"),
  });
  await dupApp.waitFor("id:guest-login");
  await dupApp.press("id:guest-login");
  await dupApp.waitFor("id:login-title");
  await dupApp.press("id:toggle-auth-mode");
  await dupApp.waitUntil(() => dupApp.texts().includes("注册 GoMate"));
  await dupApp.type("id:email", "linmo@example.com");
  await dupApp.type("id:password", "secret123");
  await dupApp.press("id:sign-in");
  await dupApp.waitFor("id:login-error");
  expect(dupApp.texts()).toContain("该邮箱已注册，请直接登录");
  expect(dupApp.shows("id:app-shell")).toBe(false);
  expect(dupStore.data.size).toBe(0);
});

test("a login deep link opens the in-app form with no browser waiting card", async () => {
  const store = fakeStore();
  const app = await launch(store, {
    ...apiRoutes(),
    [`POST ${API}/v1/auth/native/sign-in`]: () => tokens("at-1", "rt-1"),
  });
  await app.waitFor("id:guest-login");
  await app.openWithUrl("gomate:///login?next=/me");
  await app.waitFor("id:login-page");
  await app.waitFor("id:login-title");
  expect(app.shows("id:native-waiting")).toBe(false);
  expect(app.shows("id:login-oauth-footer")).toBe(false);
  expect(app.texts()).not.toContain("正在等待浏览器登录…");
  expect(app.texts()).not.toContain("请在浏览器中完成登录；完成后会自动回到 GoMate。");
  expect(app.openedUrls().length).toBe(0);

  await app.type("id:email", "linmo@example.com");
  await app.type("id:password", "secret123");
  await app.press("id:sign-in");
  await app.waitFor("id:app-shell");
  await app.waitFor("id:me-content");
  expect(app.texts()).toContain("linmo@example.com");
  expect(store.data.get(TOKEN_KEY)).toBe("rt-1");
});

test("restore with an invalid_grant removes the unusable keychain entry", async () => {
  const store = fakeStore({ [TOKEN_KEY]: "rt-dead" });
  const app = await launch(store, {
    ...apiRoutes(),
    [`POST ${AUTH}/v1/auth/oauth2/token`]: {
      status: 400,
      body: { error: "invalid_grant", error_description: "invalid refresh token" },
    },
  });

  await app.waitFor("id:guest-login");
  await app.waitFor("id:native-error");
  expect(app.texts()).toContain("登录已失效，请重新登录");
  expect(store.data.has(TOKEN_KEY)).toBe(false);
  expect(store.calls.some((call) => call.op === "delete" && call.key === TOKEN_KEY)).toBe(true);
});

test("a keychain write failure after native sign-in revokes the refresh token and does not sign in", async () => {
  const store = fakeStore();
  const revokeBodies: Record<string, string>[] = [];
  store.modules["gomate-native"]["SecureStore.set"] = async () => {
    throw new Error("keychain unavailable");
  };
  const app = await launch(store, {
    ...apiRoutes(),
    [`POST ${API}/v1/auth/native/sign-in`]: () => tokens("at-1", "rt-1"),
    [`POST ${AUTH}/v1/auth/oauth2/revoke`]: (request: StubRequest) => {
      revokeBodies.push(form(request.body));
      return { status: 200, body: {} };
    },
  });

  await app.waitFor("id:guest-login");
  await app.press("id:guest-login");
  await app.waitFor("id:login-title");
  await app.type("id:email", "linmo@example.com");
  await app.type("id:password", "secret123");
  await app.press("id:sign-in");
  await app.waitFor("id:login-error");
  expect(app.texts()).toContain("无法安全保存登录信息，请稍后重试");
  expect(app.shows("id:app-shell")).toBe(false);
  expect(revokeBodies).toEqual([
    { token: "rt-1", token_type_hint: "refresh_token", client_id: "gomate-native" },
  ]);
  expect(store.data.size).toBe(0);
  expect(app.requests().some((r) => r.url.endsWith("/v1/me"))).toBe(false);
  expect(JSON.stringify(store.calls)).not.toContain("at-1");
});
