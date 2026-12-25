/// <reference types="@cloudflare/vitest-plugin/types" />
import { describe, expect, it } from "vitest";
import { createAuth } from "../src/auth";
import type { Env } from "../src/env";
import {
  DEFAULT_MAIL_FROM,
  buildIdentityEmail,
  createResendAdapter,
  sendIdentityEmail,
  type MailAdapter,
  type MailMessage,
  type MailSendResult,
} from "../src/mail";
import {
  APP_ORIGIN,
  cookieHeader,
  jsonRequest,
  signUpWeb,
  testEnv,
  uniqueIp,
  web,
} from "./helpers";

function fakeAdapter(
  handler: (message: MailMessage) => MailSendResult = () => ({ ok: true }),
): MailAdapter & { calls: MailMessage[] } {
  const calls: MailMessage[] = [];
  return {
    calls,
    async send(message) {
      calls.push(message);
      return handler(message);
    },
  };
}

function tokenFromLink(text: string, path: "verify-email" | "reset-password"): string {
  const match = text.match(
    new RegExp(
      `${APP_ORIGIN.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}/${path}\\?token=([^\\s]+)`,
      "u",
    ),
  );
  if (!match?.[1]) throw new Error(`no ${path} link in email body`);
  return decodeURIComponent(match[1]);
}

describe("Resend adapter boundary", () => {
  it("returns null without RESEND_API_KEY and sends through Resend with idempotency key when configured", async () => {
    expect(createResendAdapter({ ...testEnv, RESEND_API_KEY: "" } as Env)).toBeNull();

    const requests: { url: string; init: RequestInit }[] = [];
    const fakeFetch = (async (url: RequestInfo | URL, init?: RequestInit) => {
      requests.push({ url: String(url), init: init ?? {} });
      return new Response("{}", { status: 200 });
    }) as typeof fetch;
    const adapter = createResendAdapter(
      { ...testEnv, RESEND_API_KEY: "re_test_key" } as Env,
      fakeFetch,
    );
    expect(adapter).not.toBeNull();
    const result = await adapter!.send({
      from: DEFAULT_MAIL_FROM,
      to: "person@example.com",
      subject: "主题",
      text: "正文",
      html: "<p>正文</p>",
      idempotencyKey: "notice:event:user",
    });
    expect(result).toEqual({ ok: true });
    expect(requests).toHaveLength(1);
    expect(requests[0]!.url).toBe("https://api.resend.com/emails");
    expect(requests[0]!.init.method).toBe("POST");
    const headers = requests[0]!.init.headers as Record<string, string>;
    expect(headers.authorization).toBe("Bearer re_test_key");
    expect(headers["idempotency-key"]).toBe("notice:event:user");
    expect(requests[0]!.init.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(String(requests[0]!.init.body))).toEqual({
      from: DEFAULT_MAIL_FROM,
      to: ["person@example.com"],
      subject: "主题",
      text: "正文",
      html: "<p>正文</p>",
    });
  });

  it("classifies provider responses and network errors", async () => {
    const env = { ...testEnv, RESEND_API_KEY: "re_test_key" } as Env;
    const message: MailMessage = {
      from: DEFAULT_MAIL_FROM,
      to: "person@example.com",
      subject: "s",
      text: "t",
      html: "h",
      idempotencyKey: "k",
    };
    const make = (status: number) =>
      createResendAdapter(env, (async () => new Response(null, { status })) as typeof fetch)!;
    expect(await make(202).send(message)).toEqual({ ok: true });
    expect(await make(408).send(message)).toEqual({ ok: false, retryable: true, code: "http_408" });
    expect(await make(429).send(message)).toEqual({ ok: false, retryable: true, code: "http_429" });
    expect(await make(503).send(message)).toEqual({ ok: false, retryable: true, code: "http_503" });
    expect(await make(400).send(message)).toEqual({
      ok: false,
      retryable: false,
      code: "http_400",
    });
    expect(await make(422).send(message)).toEqual({
      ok: false,
      retryable: false,
      code: "http_422",
    });
    const offline = createResendAdapter(env, (async () => {
      throw new Error("offline");
    }) as typeof fetch)!;
    expect(await offline.send(message)).toEqual({
      ok: false,
      retryable: true,
      code: "network_error",
    });
  });
});

describe("identity email builder and degradation", () => {
  it("builds Web landing links and Chinese templates, and degrades clearly without an API key", async () => {
    const verify = await buildIdentityEmail(testEnv, {
      kind: "verify_email",
      to: "a@example.com",
      token: "v-token",
    });
    expect(verify.subject).toBe("确认一下你的 GoMate 邮箱");
    expect(verify.link).toBe(`${APP_ORIGIN}/verify-email?token=v-token`);
    expect(verify.text).toContain(
      "嗨，欢迎来到 GoMate！点下面的链接验证一下邮箱，以后活动成行或有变动，我们就能第一时间通知你：",
    );
    expect(verify.text).toContain(
      "链接 1 小时内有效。如果这不是你本人的操作，直接忽略这封邮件就好。",
    );
    expect(verify.text).not.toContain("仅可使用一次");
    expect(verify.html).toContain(`href="${APP_ORIGIN}/verify-email?token=v-token"`);
    expect(verify.html).toContain("验证邮箱");
    expect(verify.idempotencyKey).toMatch(/^identity:verify_email:[0-9a-f]{64}$/u);

    const reset = await buildIdentityEmail(testEnv, {
      kind: "reset_password",
      to: "a@example.com",
      token: "r-token",
    });
    expect(reset.subject).toBe("帮你重设 GoMate 密码");
    expect(reset.link).toBe(`${APP_ORIGIN}/reset-password?token=r-token`);
    expect(reset.text).toContain(`${APP_ORIGIN}/reset-password?token=r-token`);
    expect(reset.text).toContain("收到你重设密码的请求啦，点下面的链接设置一个新密码吧：");
    expect(reset.text).toContain(
      "链接 1 小时内有效，用过一次就会失效。如果刚才不是你在操作，忽略这封邮件就行，账号不会有任何变化。",
    );
    expect(reset.html).toContain("重置密码");
    expect(reset.idempotencyKey).toMatch(/^identity:reset_password:[0-9a-f]{64}$/u);
    const repeat = await buildIdentityEmail(testEnv, {
      kind: "reset_password",
      to: "other@example.com",
      token: "r-token",
    });
    expect(repeat.idempotencyKey).toBe(reset.idempotencyKey);

    const fake = fakeAdapter();
    const sent = await sendIdentityEmail(
      testEnv,
      { kind: "verify_email", to: "person@example.com", token: "v-token" },
      fake,
    );
    expect(sent).toEqual({ ok: true });
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0]).toMatchObject({
      from: DEFAULT_MAIL_FROM,
      to: "person@example.com",
      subject: "确认一下你的 GoMate 邮箱",
      idempotencyKey: verify.idempotencyKey,
    });

    const noKey = await sendIdentityEmail(testEnv, {
      kind: "reset_password",
      to: "person@example.com",
      token: "r-token",
    });
    expect(noKey).toEqual({ ok: false, retryable: false, code: "email_not_configured" });
  });
});

describe("Better Auth identity email flows", () => {
  it("requests reset through the adapter, consumes the token once, and rejects expired tokens", async () => {
    const user = await signUpWeb("reset-flow@example.com", "old-password-123");
    const fake = fakeAdapter();
    const auth = createAuth(testEnv, fake);

    const requestReset = () =>
      auth.handler(
        new Request(
          `${APP_ORIGIN}/v1/auth/request-password-reset`,
          jsonRequest(
            { email: user.email },
            { origin: APP_ORIGIN, "cf-connecting-ip": uniqueIp() },
          ),
        ),
      );
    const first = await requestReset();
    expect(first.status).toBe(200);
    expect(fake.calls).toHaveLength(1);
    const message = fake.calls[0]!;
    expect(message.from).toBe(DEFAULT_MAIL_FROM);
    expect(message.to).toBe(user.email);
    expect(message.subject).toBe("帮你重设 GoMate 密码");
    expect(message.idempotencyKey).toMatch(/^identity:reset_password:/u);
    const token = tokenFromLink(message.text, "reset-password");

    const stored = await testEnv.DB.prepare(
      "SELECT identifier, value FROM verifications WHERE identifier = ?",
    )
      .bind(`reset-password:${token}`)
      .first<{ identifier: string; value: string }>();
    expect(stored?.value).toBe(user.userId);

    const reset = await web(
      "/v1/auth/reset-password",
      jsonRequest(
        { token, newPassword: "new-password-456" },
        { origin: APP_ORIGIN, "cf-connecting-ip": uniqueIp() },
      ),
    );
    expect(reset.status).toBe(200);

    const oldLogin = await web(
      "/v1/auth/sign-in/email",
      jsonRequest(
        { email: user.email, password: "old-password-123" },
        { origin: APP_ORIGIN, "cf-connecting-ip": uniqueIp() },
      ),
    );
    expect(oldLogin.status).toBe(400);
    const newLogin = await web(
      "/v1/auth/sign-in/email",
      jsonRequest(
        { email: user.email, password: "new-password-456" },
        { origin: APP_ORIGIN, "cf-connecting-ip": uniqueIp() },
      ),
    );
    expect(newLogin.status).toBe(200);

    const replay = await web(
      "/v1/auth/reset-password",
      jsonRequest(
        { token, newPassword: "another-password-789" },
        { origin: APP_ORIGIN, "cf-connecting-ip": uniqueIp() },
      ),
    );
    expect(replay.status).toBe(400);
    expect(((await replay.json()) as { code: string }).code).toBe("validation_failed");

    const second = await requestReset();
    expect(second.status).toBe(200);
    expect(fake.calls).toHaveLength(2);
    const expiredToken = tokenFromLink(fake.calls[1]!.text, "reset-password");
    await testEnv.DB.prepare("UPDATE verifications SET expires_at = 0 WHERE identifier = ?")
      .bind(`reset-password:${expiredToken}`)
      .run();
    const expired = await web(
      "/v1/auth/reset-password",
      jsonRequest(
        { token: expiredToken, newPassword: "expired-password-000" },
        { origin: APP_ORIGIN, "cf-connecting-ip": uniqueIp() },
      ),
    );
    expect(expired.status).toBe(400);
    expect(((await expired.json()) as { code: string }).code).toBe("validation_failed");
  });

  it("sends verification through the adapter and verifies the address via the Web endpoint", async () => {
    const user = await signUpWeb("verify-flow@example.com");
    expect(
      (
        await testEnv.DB.prepare("SELECT email_verified FROM users WHERE id = ?")
          .bind(user.userId)
          .first<{ email_verified: number }>()
      )?.email_verified,
    ).toBe(0);

    const fake = fakeAdapter();
    const auth = createAuth(testEnv, fake);
    const send = () =>
      auth.handler(
        new Request(
          `${APP_ORIGIN}/v1/auth/send-verification-email`,
          jsonRequest(
            { email: user.email },
            {
              origin: APP_ORIGIN,
              cookie: cookieHeader(user.cookieJar),
              "cf-connecting-ip": uniqueIp(),
            },
          ),
        ),
      );
    const sent = await send();
    expect(sent.status).toBe(200);
    expect(fake.calls).toHaveLength(1);
    const message = fake.calls[0]!;
    expect(message.subject).toBe("确认一下你的 GoMate 邮箱");
    expect(message.idempotencyKey).toMatch(/^identity:verify_email:/u);
    const token = tokenFromLink(message.text, "verify-email");

    const verified = await web(`/v1/auth/verify-email?token=${encodeURIComponent(token)}`);
    expect(verified.status).toBe(200);
    expect(await verified.json()).toMatchObject({ status: true });
    expect(
      (
        await testEnv.DB.prepare("SELECT email_verified FROM users WHERE id = ?")
          .bind(user.userId)
          .first<{ email_verified: number }>()
      )?.email_verified,
    ).toBe(1);

    // Repeated access with a still-valid token is idempotent and changes nothing.
    const repeated = await web(`/v1/auth/verify-email?token=${encodeURIComponent(token)}`);
    expect(repeated.status).toBe(200);
    expect(await repeated.json()).toMatchObject({ status: true, user: null });
    expect(
      (
        await testEnv.DB.prepare("SELECT email_verified FROM users WHERE id = ?")
          .bind(user.userId)
          .first<{ email_verified: number }>()
      )?.email_verified,
    ).toBe(1);

    const invalid = await web("/v1/auth/verify-email?token=not-a-valid-token");
    expect(invalid.status).toBe(401);
    expect(((await invalid.json()) as { code: string }).code).toBe("unauthenticated");
  });

  it("does not fail password-reset or verification requests when RESEND_API_KEY is absent", async () => {
    expect(testEnv.RESEND_API_KEY).toBeFalsy();
    const user = await signUpWeb("no-key-flow@example.com");
    const reset = await web(
      "/v1/auth/request-password-reset",
      jsonRequest({ email: user.email }, { origin: APP_ORIGIN, "cf-connecting-ip": uniqueIp() }),
    );
    expect(reset.status).toBe(200);
    const verify = await web(
      "/v1/auth/send-verification-email",
      jsonRequest(
        { email: user.email },
        {
          origin: APP_ORIGIN,
          cookie: cookieHeader(user.cookieJar),
          "cf-connecting-ip": uniqueIp(),
        },
      ),
    );
    expect(verify.status).toBe(200);

    // Sign-up and login still work without mail configured.
    const login = await web(
      "/v1/auth/sign-in/email",
      jsonRequest(
        { email: user.email, password: user.password },
        { origin: APP_ORIGIN, "cf-connecting-ip": uniqueIp() },
      ),
    );
    expect(login.status).toBe(200);
  });
});
