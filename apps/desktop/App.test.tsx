import { expect, open, test } from "nsh/test";
import type { StubRequest, StubResponse } from "nsh/test";

const AUTH = "https://gomate-v2-web-preview.wujiahong2013.workers.dev";
const API = "https://gomate-v2-api-preview.wujiahong2013.workers.dev";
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

function sha256Base64Url(input: string): Promise<string> {
  return crypto.subtle.digest("SHA-256", new TextEncoder().encode(input)).then((digest) => {
    let out = "";
    const bytes = new Uint8Array(digest);
    const table = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    for (let i = 0; i < bytes.length; i += 3) {
      const a = bytes[i] ?? 0;
      const b = bytes[i + 1];
      const c = bytes[i + 2];
      out += table[a >> 2] ?? "";
      out += table[((a & 3) << 4) | ((b ?? 0) >> 4)] ?? "";
      if (b !== undefined) out += table[((b & 15) << 2) | ((c ?? 0) >> 6)] ?? "";
      if (c !== undefined) out += table[c & 63] ?? "";
    }
    return out;
  });
}

function form(body: string | null | undefined): Record<string, string> {
  return Object.fromEntries(new URLSearchParams(body ?? ""));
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
  const store = fakeStore({ refresh_token: "rt-old" });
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
  expect(meAuth).toEqual(["Bearer at-new"]);
  expect(store.data.get("refresh_token")).toBe("rt-new");
  expect(store.calls.filter((call) => call.op === "set")).toEqual([
    { op: "set", key: "refresh_token", value: "rt-new" },
  ]);
  expect(store.data.size).toBe(1);
  expect(JSON.stringify(store.calls)).not.toContain("at-new");
});

test("sign in uses PKCE, stores only the refresh token, and logout revokes before deleting", async () => {
  const store = fakeStore();
  const events: string[] = [];
  const tokenBodies: Record<string, string>[] = [];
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
    [`POST ${AUTH}/v1/auth/oauth2/token`]: (request: StubRequest) => {
      tokenBodies.push(form(request.body));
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
  await app.waitFor("id:native-waiting");
  expect(app.openedUrls().length).toBe(1);
  const authorize = new URL(app.openedUrls()[0] ?? "");
  expect(authorize.origin + authorize.pathname).toBe(`${AUTH}/v1/auth/oauth2/authorize`);
  const params = authorize.searchParams;
  expect(params.get("response_type")).toBe("code");
  expect(params.get("client_id")).toBe("gomate-native");
  expect(params.get("redirect_uri")).toBe("gomate-auth://auth/callback");
  expect(params.get("scope")).toBe("profile email offline_access");
  expect(params.get("code_challenge_method")).toBe("S256");
  const state = params.get("state") ?? "";
  const challenge = params.get("code_challenge") ?? "";
  expect(state.length).toBeGreaterThanOrEqual(16);
  expect(challenge.length).toBe(43);

  await app.openWithUrl(
    `gomate-auth://auth/callback?code=code-1&state=${encodeURIComponent(state)}`,
  );
  await app.waitFor("id:app-shell");
  expect(tokenBodies.length).toBe(1);
  const exchange = tokenBodies[0] ?? {};
  expect(exchange["grant_type"]).toBe("authorization_code");
  expect(exchange["code"]).toBe("code-1");
  expect(exchange["redirect_uri"]).toBe("gomate-auth://auth/callback");
  expect(exchange["client_id"]).toBe("gomate-native");
  expect(await sha256Base64Url(exchange["code_verifier"] ?? "")).toBe(challenge);
  expect(meAuth).toBe("Bearer at-1");
  expect(store.data.get("refresh_token")).toBe("rt-1");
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
  expect(store.data.has("refresh_token")).toBe(false);
  expect(events.indexOf("revoke:refresh_token")).toBeLessThan(
    events.indexOf("delete:refresh_token"),
  );
  const meRequests = app.requests().filter((r) => r.url.endsWith("/v1/me"));
  expect(meRequests.length).toBeGreaterThanOrEqual(1);
  for (const request of meRequests) {
    expect(header(request, "authorization")).toBe("Bearer at-1");
  }
  expect(app.shows("id:app-shell")).toBe(false);
});

test("desktop Cancel closes the waiting session and shows 已取消登录 without token exchange", async () => {
  const store = fakeStore();
  const app = await launch(store, {
    ...apiRoutes(),
    [`POST ${AUTH}/v1/auth/oauth2/token`]: { status: 500, body: {} },
  });

  await app.waitFor("id:guest-login");
  await app.press("id:guest-login");
  await app.waitFor("id:native-waiting");
  expect(app.texts()).toContain("正在等待浏览器登录…");
  await app.press("id:native-cancel");
  await app.waitFor("id:guest-login");
  await app.waitFor("id:native-notice");
  expect(app.texts()).toContain("已取消登录");
  expect(app.requests().some((r) => r.url.includes("/oauth2/token"))).toBe(false);
  expect(store.data.size).toBe(0);
});

test("an access_denied callback shows 已取消登录 and a state mismatch is rejected", async () => {
  const store = fakeStore();
  const app = await launch(store, {
    ...apiRoutes(),
    [`POST ${AUTH}/v1/auth/oauth2/token`]: { status: 500, body: {} },
  });

  await app.waitFor("id:guest-login");
  await app.press("id:guest-login");
  await app.waitFor("id:native-waiting");
  const state = new URL(app.openedUrls()[0] ?? "").searchParams.get("state") ?? "";
  await app.openWithUrl(
    `gomate-auth://auth/callback?error=access_denied&error_description=User+denied+access&state=${encodeURIComponent(state)}`,
  );
  await app.waitFor("id:native-notice");
  expect(app.texts()).toContain("已取消登录");
  await app.waitFor("id:guest-login");

  await app.press("id:guest-login");
  await app.waitFor("id:native-waiting");
  await app.openWithUrl("gomate-auth://auth/callback?code=code-x&state=wrong-state");
  await app.waitFor("id:native-error");
  expect(app.texts()).toContain("登录未完成，请稍后重试");
  await app.waitFor("id:guest-login");
  expect(app.requests().some((r) => r.url.includes("/oauth2/token"))).toBe(false);
  expect(store.data.size).toBe(0);
});

test("restore with an invalid_grant removes the unusable keychain entry", async () => {
  const store = fakeStore({ refresh_token: "rt-dead" });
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
  expect(store.data.has("refresh_token")).toBe(false);
  expect(store.calls.some((call) => call.op === "delete" && call.key === "refresh_token")).toBe(
    true,
  );
});

test("a keychain write failure after token exchange revokes the refresh token and does not sign in", async () => {
  const store = fakeStore();
  const revokeBodies: Record<string, string>[] = [];
  store.modules["gomate-native"]["SecureStore.set"] = async () => {
    throw new Error("keychain unavailable");
  };
  const app = await launch(store, {
    ...apiRoutes(),
    [`POST ${AUTH}/v1/auth/oauth2/token`]: () => tokens("at-1", "rt-1"),
    [`POST ${AUTH}/v1/auth/oauth2/revoke`]: (request: StubRequest) => {
      revokeBodies.push(form(request.body));
      return { status: 200, body: {} };
    },
  });

  await app.waitFor("id:guest-login");
  await app.press("id:guest-login");
  await app.waitFor("id:native-waiting");
  const state = new URL(app.openedUrls()[0] ?? "").searchParams.get("state") ?? "";
  await app.openWithUrl(
    `gomate-auth://auth/callback?code=code-1&state=${encodeURIComponent(state)}`,
  );
  await app.waitFor("id:native-error");
  expect(app.texts()).toContain("无法安全保存登录信息，请稍后重试");
  expect(app.shows("id:app-shell")).toBe(false);
  expect(revokeBodies).toEqual([
    { token: "rt-1", token_type_hint: "refresh_token", client_id: "gomate-native" },
  ]);
  expect(store.data.size).toBe(0);
  expect(app.requests().some((r) => r.url.endsWith("/v1/me"))).toBe(false);
  expect(JSON.stringify(store.calls)).not.toContain("rt-1");
});
