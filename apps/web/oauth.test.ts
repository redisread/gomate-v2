import { expect, test } from "nsh/test";
import { parseRoute, routeToPath } from "@gomate/app/routes";
import {
  classifyConsentError,
  extractOAuthQuery,
  isAllowedCallbackUrl,
  isAllowedRedirectUri,
  isOAuthQueryExpired,
  parseOAuthQuery,
  scopeCopy,
} from "@gomate/app/oauth";
import { CONSENT_COPY, consentDescription, consentTitle, errorMessage } from "@gomate/app/messages";

const SIGNED =
  "response_type=code&client_id=gomate-native&redirect_uri=gomate-auth%3A%2F%2Fauth%2Fcallback&scope=profile+email+offline_access&state=st-1&exp=4102444800&ba_iat=1797000000000&sig=abc";

test("login and consent accept the signed query as the page's own search or as oauth_query", () => {
  const rawRoute = parseRoute(`/login?${SIGNED}`);
  expect(rawRoute).toEqual({ name: "login", next: "/", oauthQuery: SIGNED, mode: "sign-in" });
  const rawConsent = parseRoute(`/consent?${SIGNED}`);
  expect(rawConsent).toEqual({ name: "consent", oauthQuery: SIGNED });

  // Better Auth redirects with the signed params directly; the app also
  // forwards the same value wrapped as oauth_query (design §3/§4).
  expect(parseRoute(`/login?oauth_query=${encodeURIComponent(SIGNED)}`)).toEqual({
    name: "login",
    next: "/",
    oauthQuery: SIGNED,
    mode: "sign-in",
  });
  expect(parseRoute(`/consent?oauth_query=${encodeURIComponent(SIGNED)}`)).toEqual({
    name: "consent",
    oauthQuery: SIGNED,
  });
  expect(routeToPath({ name: "consent", oauthQuery: SIGNED })).toBe(
    `/consent?oauth_query=${encodeURIComponent(SIGNED)}`,
  );
  expect(routeToPath({ name: "login", next: "/", oauthQuery: SIGNED, mode: "sign-in" })).toBe(
    `/login?oauth_query=${encodeURIComponent(SIGNED)}`,
  );
});

test("plain login, empty oauth_query and consent without a query keep their meanings", () => {
  expect(parseRoute("/login?next=%2Factivities%2Fact-1&oauth_query=")).toEqual({
    name: "login",
    next: "/activities/act-1",
    oauthQuery: null,
    mode: "sign-in",
  });
  expect(parseRoute("/consent")).toEqual({ name: "consent", oauthQuery: null });
  expect(parseRoute("/consent?oauth_query=")).toEqual({ name: "consent", oauthQuery: null });
  expect(extractOAuthQuery("/login", new URLSearchParams("next=%2F"), "?next=%2F")).toBe(null);
});

test("only GoMate's own callback addresses are allowed", () => {
  expect(isAllowedRedirectUri("gomate-auth://auth/callback")).toBe(true);
  expect(isAllowedRedirectUri("gomate://auth/callback")).toBe(true);
  expect(isAllowedRedirectUri("https://evil.example/callback")).toBe(false);
  expect(isAllowedRedirectUri("gomate-auth://evil.example/callback")).toBe(false);
  expect(isAllowedRedirectUri("gomate-auth://auth/callback/extra")).toBe(false);
  expect(isAllowedRedirectUri("gomate-auth://auth/callback?x=1")).toBe(false);
  expect(isAllowedRedirectUri("gomate-auth://user@auth/callback")).toBe(false);
  expect(isAllowedRedirectUri(null)).toBe(false);

  expect(isAllowedCallbackUrl("gomate-auth://auth/callback?code=c1&state=s1")).toBe(true);
  expect(isAllowedCallbackUrl("gomate-auth://auth/callback?error=access_denied&state=s1")).toBe(
    true,
  );
  expect(isAllowedCallbackUrl("https://evil.example/callback?code=c1")).toBe(false);
});

test("signed query fields feed the consent page and expiry check", () => {
  const info = parseOAuthQuery(SIGNED);
  expect(info).not.toBe(null);
  expect(info?.clientId).toBe("gomate-native");
  expect(info?.redirectUri).toBe("gomate-auth://auth/callback");
  expect(info?.scopes).toEqual(["profile", "email", "offline_access"]);
  expect(info?.state).toBe("st-1");
  expect(info?.exp).toBe(4102444800);
  expect(isOAuthQueryExpired(info!, 4102444800 * 1000 + 1)).toBe(true);
  expect(isOAuthQueryExpired(info!, 4102444800 * 1000 - 1)).toBe(false);
  expect(parseOAuthQuery("client_id=gomate-native")).not.toBe(null);
  expect(isOAuthQueryExpired(parseOAuthQuery("client_id=gomate-native")!)).toBe(true);
  expect(parseOAuthQuery("")).toBe(null);
});

test("scope mapping and consent copy follow the design table", () => {
  expect(scopeCopy(["profile", "email", "offline_access"])).toEqual({
    identity: "查看你的昵称、头像和邮箱",
    offline: true,
  });
  expect(scopeCopy(["profile"])).toEqual({ identity: "查看你的昵称和头像", offline: false });
  expect(scopeCopy(["unknown_scope"])).toEqual({ identity: null, offline: false });
  expect(consentTitle("GoMate 手机端")).toBe("允许「GoMate 手机端」使用你的 GoMate 账号？");
  expect(consentDescription("GoMate 手机端")).toBe(
    "允许后，GoMate 手机端 会以你的身份使用 GoMate：查看和修改你的资料、活动与消息。它不会拿到你的密码。",
  );
  expect(CONSENT_COPY.expiredTitle).toBe("登录请求已过期");
  expect(CONSENT_COPY.submitFailed).toBe("操作未成功，请稍后重试");
  expect(CONSENT_COPY.terminalAllowTitle).toBe("正在回到 GoMate…");
  expect(CONSENT_COPY.terminalCancelTitle).toBe("已取消授权");
  expect(CONSENT_COPY.terminalBody).toBe("已交给 GoMate，可以关闭这个标签页了。");
  expect(errorMessage("consent_expired")).toBe("登录请求已过期");
  expect(errorMessage("invalid_client")).toBe("无法继续");
});

test("consent errors map to expired, abnormal, unauthenticated or generic", () => {
  expect(classifyConsentError("invalid_signature", 400)).toBe("expired");
  expect(classifyConsentError("invalid_oauth_query", 400)).toBe("expired");
  expect(classifyConsentError("invalid_grant", 400)).toBe("expired");
  expect(classifyConsentError("invalid_redirect", 302)).toBe("abnormal");
  expect(classifyConsentError("invalid_client", 400)).toBe("abnormal");
  expect(classifyConsentError("not_found", 404)).toBe("abnormal");
  expect(classifyConsentError("http_404", 404)).toBe("abnormal");
  expect(classifyConsentError(null, 404)).toBe("abnormal");
  expect(classifyConsentError("http_401", 401)).toBe("unauthenticated");
  expect(classifyConsentError("internal_error", 500)).toBe("generic");
  expect(classifyConsentError(null, null)).toBe("generic");
});
