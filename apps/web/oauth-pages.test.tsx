import { expect, test } from "nsh/test";
import { openDeterministic as open } from "./test-fixtures";

// Not about appearance: pin the campaign clock outside the Christmas window so
// the suite stays deterministic while the real wall clock is inside it.
const OFF_CAMPAIGN_NOW = Date.parse("2026-06-01T04:00:00.000Z");

const ORIGIN = "https://gomate.test";
const STATE = "st-1";
const SIGNED =
  "response_type=code&client_id=gomate-native&redirect_uri=gomate-auth%3A%2F%2Fauth%2Fcallback&scope=profile+email+offline_access&state=st-1&exp=4102444800&ba_iat=1797000000000&sig=sig-1";

function signedWith(overrides: Record<string, string>): string {
  const params = new URLSearchParams(SIGNED);
  for (const [key, value] of Object.entries(overrides)) params.set(key, value);
  return params.toString();
}

type Net = NonNullable<NonNullable<Parameters<typeof open>[1]>["network"]>;

async function launch(start: string, network: Net, hostHandlers?: Record<string, unknown>) {
  return open("./oauth-test-entry.tsx", {
    platform: "web",
    host: {
      params: { api_base: ORIGIN, start, now: OFF_CAMPAIGN_NOW },
      ...(hostHandlers ? { handlers: hostHandlers } : {}),
    },
    network,
  });
}

function network(overrides: Record<string, unknown> = {}) {
  return {
    "GET */v1/auth/get-session": {
      status: 200,
      body: { user: { id: "u-1", email: "linmo@example.com", name: "Lin" } },
    },
    "GET */v1/auth/oauth2/public-client*": {
      status: 200,
      body: { client_id: "gomate-native", client_name: "GoMate 客户端" },
    },
    "POST */v1/auth/sign-in/email": {
      status: 200,
      headers: { "set-cookie": "gomate.session=test; Path=/; HttpOnly; SameSite=Lax" },
      body: { token: "test", user: { id: "u-1", email: "linmo@example.com" } },
    },
    "POST */v1/auth/sign-out": { status: 200, body: { success: true } },
    "POST */v1/auth/oauth2/consent": {
      status: 200,
      body: { redirect: true, url: `gomate-auth://auth/callback?code=code-1&state=${STATE}` },
    },
    ...overrides,
  };
}

test("consent shows app name, scopes, callback and account, then allows back to the app", async () => {
  let consentBody: unknown = null;
  const app = await launch(
    `/consent?oauth_query=${encodeURIComponent(SIGNED)}`,
    network({
      "POST */v1/auth/oauth2/consent": (request: { body?: string }) => {
        consentBody = JSON.parse(request.body ?? "{}");
        return {
          status: 200,
          body: { redirect: true, url: `gomate-auth://auth/callback?code=code-1&state=${STATE}` },
        };
      },
    }),
    { "navigate.top": { navigated: true } },
  );

  await app.waitFor("id:consent-title");
  expect(app.texts()).toContain("允许「GoMate 客户端」使用你的 GoMate 账号？");
  expect(app.texts()).toContain(
    "允许后，GoMate 客户端 会以你的身份使用 GoMate：查看和修改你的资料、活动与消息。它不会拿到你的密码。",
  );
  expect(app.texts()).toContain("查看你的昵称、头像和邮箱");
  expect(app.texts()).toContain("在这台设备上保持登录（30 天）");
  expect(app.texts()).toContain("在应用里退出登录，或在这里取消，都会让它立即失效。");
  expect(app.texts()).toContain("授权后会回到");
  expect(app.texts()).toContain("gomate-auth://auth/callback");
  expect(app.texts()).toContain("当前账号：linmo@example.com");
  expect(app.texts()).toContain("允许并回到 GoMate");
  expect(app.texts()).toContain("取消");

  await app.press("id:consent-allow");
  await app.waitUntil(() => app.openedUrls().length === 1);
  expect(consentBody).toEqual({ accept: true, oauth_query: SIGNED });
  expect(app.openedUrls()).toEqual([`gomate-auth://auth/callback?code=code-1&state=${STATE}`]);
  // A successful new tab keeps the desktop flow: no top-level navigation.
  expect(app.host.calls()).toEqual([]);

  // This tab enters the terminal state: no actions, no account switch, no more requests.
  await app.waitFor("id:consent-terminal-title");
  expect(app.texts()).toContain("正在回到 GoMate…");
  expect(app.texts()).toContain("已交给 GoMate，可以关闭这个标签页了。");
  expect(app.texts()).toContain("关闭页面");
  expect(app.shows("id:consent-allow")).toBe(false);
  expect(app.shows("id:consent-cancel")).toBe(false);
  expect(app.shows("id:consent-switch-account")).toBe(false);
  expect(app.shows("id:consent-title")).toBe(false);
  const requestsAfterAllow = app.requests().length;
  await app.wait(50);
  expect(app.requests().length).toBe(requestsAfterAllow);
});

test("consent shows the loading copy while the consent info is loading", async () => {
  const app = await launch(
    `/consent?oauth_query=${encodeURIComponent(SIGNED)}`,
    network({
      "GET */v1/auth/get-session": {
        status: 200,
        delay: 1000,
        body: { user: { id: "u-1", email: "linmo@example.com" } },
      },
    }),
  );
  expect(app.texts()).toContain("正在确认应用信息…");
  expect(app.shows("id:consent-loading")).toBe(true);
  expect(app.shows("id:consent-allow")).toBe(false);
  expect(app.shows("id:consent-cancel")).toBe(false);
  await app.waitFor("id:consent-title");
  expect(app.shows("id:consent-allow")).toBe(true);
});

test("consent cancel returns access_denied to the app without confirmation", async () => {
  let consentBody: unknown = null;
  const app = await launch(
    `/consent?${SIGNED}`,
    network({
      "POST */v1/auth/oauth2/consent": (request: { body?: string }) => {
        consentBody = JSON.parse(request.body ?? "{}");
        return {
          status: 200,
          body: {
            redirect: true,
            url: `gomate-auth://auth/callback?error=access_denied&state=${STATE}`,
          },
        };
      },
    }),
  );

  await app.waitFor("id:consent-cancel");
  await app.press("id:consent-cancel");
  await app.waitUntil(() => app.openedUrls().length === 1);
  expect(consentBody).toEqual({ accept: false, oauth_query: SIGNED });
  expect(app.openedUrls()).toEqual([
    `gomate-auth://auth/callback?error=access_denied&state=${STATE}`,
  ]);

  await app.waitFor("id:consent-terminal-title");
  expect(app.texts()).toContain("已取消授权");
  expect(app.texts()).toContain("已交给 GoMate，可以关闭这个标签页了。");
  expect(app.texts()).toContain("关闭页面");
  expect(app.shows("id:consent-allow")).toBe(false);
  expect(app.shows("id:consent-cancel")).toBe(false);
  expect(app.shows("id:consent-switch-account")).toBe(false);
  const requestsAfterCancel = app.requests().length;
  await app.wait(50);
  expect(app.requests().length).toBe(requestsAfterCancel);
});

test("a blocked popup falls back to top-level navigation and still completes consent", async () => {
  let calls = 0;
  const callback = `gomate-auth://auth/callback?code=code-1&state=${STATE}`;
  const app = await launch(
    `/consent?oauth_query=${encodeURIComponent(SIGNED)}`,
    network({
      "POST */v1/auth/oauth2/consent": () => {
        calls += 1;
        return { status: 200, body: { redirect: true, url: callback } };
      },
    }),
    { "navigate.top": { navigated: true } },
  );
  await app.waitFor("id:consent-allow");
  await app.failOpenUrls("gomate-auth://*");
  await app.press("id:consent-allow");
  await app.waitFor("id:consent-terminal-title");
  expect(app.texts()).toContain("正在回到 GoMate…");
  expect(app.texts()).toContain("已交给 GoMate，可以关闭这个标签页了。");
  expect(app.shows("id:consent-allow")).toBe(false);
  expect(app.shows("id:consent-cancel")).toBe(false);
  expect(app.shows("id:consent-switch-account")).toBe(false);
  // The popup was blocked, but the callback URL reached the top-level host.
  expect(app.openedUrls()).toEqual([callback]);
  expect(app.host.calls()).toEqual([{ name: "navigate.top", data: { url: callback } }]);
  expect(calls).toBe(1);
});

test("a failed top-level fallback keeps the ready page with the submit-failed copy", async () => {
  let calls = 0;
  const app = await launch(
    `/consent?oauth_query=${encodeURIComponent(SIGNED)}`,
    network({
      "POST */v1/auth/oauth2/consent": () => {
        calls += 1;
        return {
          status: 200,
          body: { redirect: true, url: `gomate-auth://auth/callback?code=code-1&state=${STATE}` },
        };
      },
    }),
    {
      "navigate.top": () => {
        throw new Error("navigation blocked");
      },
    },
  );
  await app.waitFor("id:consent-allow");
  await app.failOpenUrls("gomate-auth://*");
  await app.press("id:consent-allow");
  await app.waitFor("id:consent-error");
  expect(app.texts()).toContain("操作未成功，请稍后重试");
  expect(app.shows("id:consent-allow")).toBe(true);
  expect(app.shows("id:consent-cancel")).toBe(true);
  expect(app.shows("id:consent-switch-account")).toBe(true);
  expect(app.texts()).toContain("允许并回到 GoMate");
  expect(app.shows("id:consent-terminal-title")).toBe(false);
  expect(app.host.calls()).toEqual([
    {
      name: "navigate.top",
      data: { url: `gomate-auth://auth/callback?code=code-1&state=${STATE}` },
    },
  ]);
  expect(calls).toBe(1);
});

test("invalid consent redirect or state never hands a callback to the system", async () => {
  const valid = `gomate-auth://auth/callback?code=code-1&state=${STATE}`;
  const cases: Array<{ label: string; body: unknown }> = [
    { label: "redirect false", body: { redirect: false, url: valid } },
    { label: "missing redirect", body: { url: valid } },
    { label: "foreign callback", body: { redirect: true, url: "https://evil.example/cb?code=1" } },
    {
      label: "missing code",
      body: { redirect: true, url: `gomate-auth://auth/callback?state=${STATE}` },
    },
    {
      label: "state mismatch",
      body: { redirect: true, url: "gomate-auth://auth/callback?code=code-1&state=st-2" },
    },
  ];
  for (const { label, body } of cases) {
    let calls = 0;
    const app = await launch(
      `/consent?oauth_query=${encodeURIComponent(SIGNED)}`,
      network({
        "POST */v1/auth/oauth2/consent": () => {
          calls += 1;
          return { status: 200, body };
        },
      }),
      { "navigate.top": { navigated: true } },
    );
    await app.waitFor("id:consent-allow");
    await app.press("id:consent-allow");
    await app.waitFor("id:consent-error");
    if (app.texts().indexOf("操作未成功，请稍后重试") === -1) {
      throw new Error(`${label}: expected the submit-failed copy`);
    }
    expect(app.openedUrls()).toEqual([]);
    expect(app.host.calls()).toEqual([]);
    expect(app.shows("id:consent-terminal-title")).toBe(false);
    expect(calls).toBe(1);
  }
});

test("an unknown or disabled client (404) is blocked as abnormal with no consent actions", async () => {
  let posted = false;
  const app = await launch(
    `/consent?oauth_query=${encodeURIComponent(SIGNED)}`,
    network({
      "GET */v1/auth/oauth2/public-client*": {
        status: 404,
        body: {
          type: "urn:gomate:problem:not_found",
          title: "Not found",
          status: 404,
          code: "not_found",
        },
      },
      "POST */v1/auth/oauth2/consent": () => {
        posted = true;
        return { status: 200, body: { redirect: true, url: "gomate-auth://auth/callback?code=x" } };
      },
    }),
  );
  await app.waitFor("id:consent-abnormal-title");
  expect(app.texts()).toContain("无法继续");
  expect(app.shows("id:consent-allow")).toBe(false);
  expect(app.shows("id:consent-cancel")).toBe(false);
  expect(app.shows("id:consent-switch-account")).toBe(false);
  expect(app.shows("id:consent-title")).toBe(false);
  expect(app.texts()).not.toContain("GoMate 应用");
  expect(posted).toBe(false);
  expect(app.requests().some((r: { url: string }) => r.url.includes("/oauth2/consent"))).toBe(
    false,
  );
});

test("a bare 404 response (http_404) also blocks instead of falling back to the default app name", async () => {
  const app = await launch(
    `/consent?oauth_query=${encodeURIComponent(SIGNED)}`,
    network({ "GET */v1/auth/oauth2/public-client*": { status: 404, body: {} } }),
  );
  await app.waitFor("id:consent-abnormal-title");
  expect(app.texts()).toContain("无法继续");
  expect(app.shows("id:consent-allow")).toBe(false);
  expect(app.texts()).not.toContain("GoMate 应用");
});

test("an expired or missing query shows the expired state without actions", async () => {
  const expired = signedWith({ exp: "1000000000" });
  const app = await launch(`/consent?oauth_query=${encodeURIComponent(expired)}`, network());
  await app.waitFor("id:consent-expired-title");
  expect(app.texts()).toContain("登录请求已过期");
  expect(app.texts()).toContain("请回到 GoMate 重新登录。");
  expect(app.texts()).toContain("可以关闭这个标签页了。");
  expect(app.shows("id:consent-allow")).toBe(false);
  expect(app.shows("id:consent-cancel")).toBe(false);
  await app.press("id:consent-close");
  expect(app.requests().length).toBe(0);

  const missing = await launch(`/consent`, network());
  await missing.waitFor("id:consent-expired-title");
  expect(missing.shows("id:consent-allow")).toBe(false);
});

test("a foreign callback URL is blocked and never submitted", async () => {
  const foreign = signedWith({ redirect_uri: "https://evil.example/cb" });
  let posted = false;
  const app = await launch(
    `/consent?oauth_query=${encodeURIComponent(foreign)}`,
    network({
      "POST */v1/auth/oauth2/consent": () => {
        posted = true;
        return { status: 200, body: { redirect: true, url: "gomate-auth://auth/callback?code=x" } };
      },
    }),
  );
  await app.waitFor("id:consent-abnormal-title");
  expect(app.texts()).toContain("无法继续");
  expect(app.texts()).toContain(
    "这个登录请求的返回地址不是 GoMate 应用。请不要继续，关闭此页后回到 GoMate 重新登录。",
  );
  expect(app.shows("id:consent-allow")).toBe(false);
  expect(app.shows("id:consent-cancel")).toBe(false);
  expect(app.requests().some((r: { url: string }) => r.url.includes("/oauth2/consent"))).toBe(
    false,
  );
  expect(posted).toBe(false);
});

test("an unauthenticated consent redirects to login and returns to consent after sign-in", async () => {
  let sessionSignedIn = false;
  let consentBody: unknown = null;
  const app = await launch(
    `/login?next=%2Factivities%2Fact-1&oauth_query=${encodeURIComponent(SIGNED)}`,
    network({
      "GET */v1/auth/get-session": () =>
        sessionSignedIn
          ? { status: 200, body: { user: { id: "u-1", email: "linmo@example.com" } } }
          : { status: 200, body: null },
      "POST */v1/auth/sign-in/email": () => {
        sessionSignedIn = true;
        return {
          status: 200,
          headers: { "set-cookie": "gomate.session=test; Path=/; HttpOnly; SameSite=Lax" },
          body: { token: "test", user: { id: "u-1", email: "linmo@example.com" } },
        };
      },
      "POST */v1/auth/oauth2/consent": (request: { body?: string }) => {
        consentBody = JSON.parse(request.body ?? "{}");
        return {
          status: 200,
          body: { redirect: true, url: `gomate-auth://auth/callback?code=c-2&state=${STATE}` },
        };
      },
    }),
  );

  await app.waitFor("id:login-title");
  expect(app.texts()).toContain("登录后，会回到 GoMate 应用。");
  expect(app.texts()).toContain("不是你操作的？关闭此页即可。");
  expect(app.shows("id:back-to-activity")).toBe(false);

  // A failed sign-in keeps the OAuth context on the login page.
  await app.type("id:email", "linmo@example.com");
  await app.type("id:password", "secret123");
  await app.press("id:sign-in");
  await app.waitFor("id:consent-title");
  await app.type("id:password", "x").catch(() => {});
  await app.press("id:consent-allow");
  await app.waitUntil(() => app.openedUrls().length === 1);
  expect(consentBody).toEqual({ accept: true, oauth_query: SIGNED });
  expect(app.requests().some((r: { url: string }) => r.url.includes("/activities/"))).toBe(false);
});

test("consent load for a signed-out session goes straight to login", async () => {
  const app = await launch(
    `/consent?${SIGNED}`,
    network({ "GET */v1/auth/get-session": { status: 200, body: null } }),
  );
  await app.waitFor("id:login-title");
  expect(app.texts()).toContain("登录后，会回到 GoMate 应用。");
  expect(app.texts()).toContain("不是你操作的？关闭此页即可。");
  expect(app.shows("id:consent-allow")).toBe(false);
});

test("a failed consent submission stays on the page with the error copy and no retry", async () => {
  let calls = 0;
  const app = await launch(
    `/consent?${SIGNED}`,
    network({
      "POST */v1/auth/oauth2/consent": () => {
        calls += 1;
        return {
          status: 500,
          body: {
            type: "urn:gomate:problem:internal_error",
            title: "Internal",
            status: 500,
            code: "internal_error",
          },
        };
      },
    }),
  );
  await app.waitFor("id:consent-allow");
  await app.press("id:consent-allow");
  await app.waitFor("id:consent-error");
  expect(app.texts()).toContain("操作未成功，请稍后重试");
  expect(app.shows("id:consent-allow")).toBe(true);
  expect(app.texts()).toContain("允许并回到 GoMate");
  await app.wait(50);
  expect(calls).toBe(1);
});

test("an invalid signature on submit switches to the expired state", async () => {
  const app = await launch(
    `/consent?${SIGNED}`,
    network({
      "POST */v1/auth/oauth2/consent": {
        status: 400,
        body: { error: "invalid_signature", error_description: "invalid signature" },
      },
    }),
  );
  await app.waitFor("id:consent-allow");
  await app.press("id:consent-allow");
  await app.waitFor("id:consent-expired-title");
  expect(app.texts()).toContain("登录请求已过期");
  expect(app.shows("id:consent-allow")).toBe(false);
});

test("switching account signs out and returns to login with the same OAuth query", async () => {
  let signedOut = false;
  let consentBody: unknown = null;
  const app = await launch(
    `/consent?${SIGNED}`,
    network({
      "POST */v1/auth/sign-out": () => {
        signedOut = true;
        return { status: 200, body: { success: true } };
      },
      "POST */v1/auth/sign-in/email": () => {
        signedOut = false;
        return {
          status: 200,
          headers: { "set-cookie": "gomate.session=test; Path=/; HttpOnly; SameSite=Lax" },
          body: { token: "test", user: { id: "u-2", email: "other@example.com" } },
        };
      },
      "GET */v1/auth/get-session": () =>
        signedOut
          ? { status: 200, body: null }
          : { status: 200, body: { user: { id: "u-1", email: "linmo@example.com" } } },
      "POST */v1/auth/oauth2/consent": (request: { body?: string }) => {
        consentBody = JSON.parse(request.body ?? "{}");
        return {
          status: 200,
          body: { redirect: true, url: `gomate-auth://auth/callback?code=c-3&state=${STATE}` },
        };
      },
    }),
  );
  await app.waitFor("id:consent-switch-account");
  await app.press("id:consent-switch-account");
  await app.waitFor("id:login-title");
  expect(app.texts()).toContain("登录后，会回到 GoMate 应用。");
  expect(consentBody).toBe(null);
  expect(signedOut).toBe(true);
  // Signing in again continues with the original signed query.
  await app.type("id:email", "other@example.com");
  await app.type("id:password", "secret123");
  await app.press("id:sign-in");
  await app.waitFor("id:consent-title");
  expect(app.shows("id:consent-allow")).toBe(true);
});

test("native login also has a registration entry that keeps the OAuth context", async () => {
  let signUpBody: unknown = null;
  let signedIn = false;
  const app = await launch(
    `/login?oauth_query=${encodeURIComponent(SIGNED)}`,
    network({
      "GET */v1/auth/get-session": () =>
        signedIn
          ? { status: 200, body: { user: { id: "u-2", email: "new@example.com" } } }
          : { status: 200, body: null },
      "POST */v1/auth/sign-up/email": (request: { body?: string }) => {
        signUpBody = JSON.parse(request.body ?? "{}");
        signedIn = true;
        return { status: 200, body: { user: { id: "u-2", email: "new@example.com" } } };
      },
    }),
  );
  await app.waitFor("id:login-title");
  await app.press("id:toggle-auth-mode");
  expect(app.texts()).toContain("注册 GoMate");
  await app.type("id:email", "new@example.com");
  await app.type("id:password", "secret123");
  await app.press("id:sign-in");
  await app.waitFor("id:consent-title");
  expect(signUpBody).toMatchObject({ email: "new@example.com", password: "secret123" });
});
