import { expect, open, test } from "nsh/test";

const AUTH = "https://gomate-v2-web-preview.wujiahong2013.workers.dev";
const API = "https://gomate-v2-api-preview.wujiahong2013.workers.dev";

function fakeStore(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const calls: { op: string; key: string; value?: string }[] = [];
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

function form(body: string | null | undefined): Record<string, string> {
  return Object.fromEntries(new URLSearchParams(body ?? ""));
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

test("mobile sign in uses PKCE, keeps the refresh token in SecureStore, and revokes on logout", async () => {
  const store = fakeStore();
  const tokenBodies: Record<string, string>[] = [];
  const revokeBodies: Record<string, string>[] = [];
  let meAuth: string | null = null;
  const app = await open("./App.tsx", {
    platform: "ios",
    host: { params: { auth_base: AUTH, api_base: API } },
    modules: store.modules,
    network: {
      [`POST ${AUTH}/v1/auth/oauth2/token`]: (request) => {
        tokenBodies.push(form(request.body));
        return tokens("at-m1", "rt-m1");
      },
      [`POST ${AUTH}/v1/auth/oauth2/revoke`]: (request) => {
        revokeBodies.push(form(request.body));
        return { status: 200, body: {} };
      },
      [`GET ${API}/v1/me`]: (request) => {
        meAuth = request.headers?.["authorization"] ?? request.headers?.["Authorization"] ?? null;
        return { status: 200, body: { id: "u-1", email: "linmo@example.com" } };
      },
    },
  });

  await app.waitFor("id:native-sign-in");
  await app.press("id:native-sign-in");
  await app.waitFor("id:native-waiting");
  expect(app.openedUrls().length).toBe(1);
  const authorize = new URL(app.openedUrls()[0] ?? "");
  expect(authorize.origin + authorize.pathname).toBe(`${AUTH}/v1/auth/oauth2/authorize`);
  expect(authorize.searchParams.get("client_id")).toBe("gomate-native");
  expect(authorize.searchParams.get("redirect_uri")).toBe("gomate-auth://auth/callback");
  expect(authorize.searchParams.get("scope")).toBe("profile email offline_access");
  expect(authorize.searchParams.get("code_challenge_method")).toBe("S256");
  const state = authorize.searchParams.get("state") ?? "";

  await app.openWithUrl(
    `gomate-auth://auth/callback?code=code-m1&state=${encodeURIComponent(state)}`,
  );
  await app.waitFor("id:native-signed-in");
  expect(app.texts()).toContain("linmo@example.com");
  expect(meAuth).toBe("Bearer at-m1");
  expect(tokenBodies[0]?.["grant_type"]).toBe("authorization_code");
  expect(tokenBodies[0]?.["code_verifier"]?.length).toBeGreaterThanOrEqual(43);
  expect(store.data.get("refresh_token")).toBe("rt-m1");
  expect(store.data.size).toBe(1);
  expect(JSON.stringify(store.calls)).not.toContain("at-m1");

  await app.press("id:native-sign-out");
  await app.waitFor("id:native-title");
  expect(revokeBodies[0]).toEqual({
    token: "rt-m1",
    token_type_hint: "refresh_token",
    client_id: "gomate-native",
  });
  expect(revokeBodies[1]).toEqual({
    token: "at-m1",
    token_type_hint: "access_token",
    client_id: "gomate-native",
  });
  expect(store.data.size).toBe(0);
});

test("mobile restore refreshes a stored session and clears an invalid refresh token", async () => {
  const store = fakeStore({ refresh_token: "rt-old" });
  const app = await open("./App.tsx", {
    platform: "ios",
    host: { params: { auth_base: AUTH, api_base: API } },
    modules: store.modules,
    network: {
      [`POST ${AUTH}/v1/auth/oauth2/token`]: (request) => {
        const body = form(request.body);
        if (body["refresh_token"] === "rt-old") return tokens("at-r", "rt-r");
        return { status: 400, body: { error: "invalid_grant" } };
      },
      [`GET ${API}/v1/me`]: { status: 200, body: { id: "u-1", email: "linmo@example.com" } },
    },
  });
  await app.waitFor("id:native-signed-in");
  expect(store.data.get("refresh_token")).toBe("rt-r");

  const dead = fakeStore({ refresh_token: "rt-dead" });
  const app2 = await open("./App.tsx", {
    platform: "ios",
    host: { params: { auth_base: AUTH, api_base: API } },
    modules: dead.modules,
    network: {
      [`POST ${AUTH}/v1/auth/oauth2/token`]: {
        status: 400,
        body: { error: "invalid_grant" },
      },
    },
  });
  await app2.waitFor("id:native-title");
  expect(app2.texts()).toContain("登录已失效，请重新登录");
  expect(dead.data.has("refresh_token")).toBe(false);
});

test("mobile revokes the newly issued refresh token when the keychain write fails", async () => {
  const store = fakeStore();
  const revokeBodies: Record<string, string>[] = [];
  store.modules["gomate-native"]["SecureStore.set"] = async () => {
    throw new Error("keychain unavailable");
  };
  const app = await open("./App.tsx", {
    platform: "ios",
    host: { params: { auth_base: AUTH, api_base: API } },
    modules: store.modules,
    network: {
      [`POST ${AUTH}/v1/auth/oauth2/token`]: () => tokens("at-m2", "rt-m2"),
      [`POST ${AUTH}/v1/auth/oauth2/revoke`]: (request) => {
        revokeBodies.push(form(request.body));
        return { status: 200, body: {} };
      },
      [`GET ${API}/v1/me`]: { status: 200, body: { id: "u-1", email: "linmo@example.com" } },
    },
  });

  await app.waitFor("id:native-sign-in");
  await app.press("id:native-sign-in");
  await app.waitFor("id:native-waiting");
  const state = new URL(app.openedUrls()[0] ?? "").searchParams.get("state") ?? "";
  await app.openWithUrl(
    `gomate-auth://auth/callback?code=code-m2&state=${encodeURIComponent(state)}`,
  );
  await app.waitFor("id:native-error");
  expect(app.texts()).toContain("无法安全保存登录信息，请稍后重试");
  expect(app.shows("id:native-signed-in")).toBe(false);
  expect(revokeBodies).toEqual([
    { token: "rt-m2", token_type_hint: "refresh_token", client_id: "gomate-native" },
  ]);
  expect(store.data.size).toBe(0);
  expect(app.requests().some((r) => r.url.endsWith("/v1/me"))).toBe(false);
});
