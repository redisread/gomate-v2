/// <reference types="@cloudflare/vitest-plugin/types" />
import { describe, expect, it } from "vitest";
import { consumeThrottle, THROTTLE_POLICIES, throttleBucket } from "../src/throttle";
import { APP_ORIGIN, cookieHeader, jsonRequest, signUpWeb, testEnv, uniqueIp, web } from "./helpers";

async function bucketRow(action: string, scope: "ip" | "email" | "sender", value: string) {
  const bucket = await throttleBucket(action, scope, value);
  return testEnv.DB.prepare(
    "SELECT bucket, count, window_start, updated_at FROM request_throttle WHERE bucket = ?",
  )
    .bind(bucket)
    .first<{ bucket: string; count: number; window_start: number; updated_at: number }>();
}

function signIn(email: string, password: string, ip: string): Promise<Response> {
  return web(
    "/v1/auth/sign-in/email",
    jsonRequest({ email, password }, { origin: APP_ORIGIN, "cf-connecting-ip": ip }),
  );
}

function signUp(email: string, ip: string): Promise<Response> {
  return web(
    "/v1/auth/sign-up/email",
    jsonRequest(
      { email, password: "correct-horse-battery", name: "Throttle Test" },
      { origin: APP_ORIGIN, "cf-connecting-ip": ip },
    ),
  );
}

describe("D1-backed cross-isolate request throttle", () => {
  it("hashes bucket keys and normalizes email case", async () => {
    const upper = await throttleBucket("auth.sign_in", "email", "  User@Example.com ");
    const lower = await throttleBucket("auth.sign_in", "email", "user@example.com");
    expect(upper).toBe(lower);
    expect(upper).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(upper).not.toContain("example");
    expect(await throttleBucket("auth.sign_in", "ip", "user@example.com")).not.toBe(upper);
    expect(await throttleBucket("auth.sign_up", "email", "user@example.com")).not.toBe(upper);
  });

  it("counts sign-in attempts per IP and per email in D1 (5/min each)", async () => {
    const user = await signUpWeb("signin-throttle@example.com", "the-right-password");
    const ip = uniqueIp();

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const res = await signIn(user.email, user.password, ip);
      expect(res.status).toBe(200);
    }
    expect((await bucketRow("auth.sign_in", "ip", ip))?.count).toBe(5);
    expect((await bucketRow("auth.sign_in", "email", user.email))?.count).toBe(5);

    const blocked = await signIn(user.email, user.password, ip);
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("content-type")).toContain("application/problem+json");
    expect(await blocked.json()).toMatchObject({ code: "rate_limited", status: 429 });
    const retryAfter = Number(blocked.headers.get("retry-after"));
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(60);

    // Email limit holds even from a brand-new IP.
    const otherIp = await signIn(user.email, user.password, uniqueIp());
    expect(otherIp.status).toBe(429);

    // IP limit holds even for a different email.
    const otherEmail = await signIn("someone-else@example.com", "whatever-password", ip);
    expect(otherEmail.status).toBe(429);

    // Stored buckets never carry the raw email or IP.
    const rows = await testEnv.DB.prepare("SELECT bucket FROM request_throttle").all<{ bucket: string }>();
    for (const row of rows.results ?? []) {
      expect(row.bucket).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(row.bucket).not.toContain("example.com");
      expect(row.bucket).not.toContain(ip);
    }
  });

  it("trusts a counter written by another isolate and resets after the window", async () => {
    const ip = uniqueIp();
    const now = Date.now();
    const bucket = await throttleBucket("auth.sign_in", "ip", ip);
    // Simulate another isolate that already consumed the full 5/min window.
    await testEnv.DB.prepare(
      "INSERT INTO request_throttle (bucket, count, window_start, updated_at) VALUES (?, 5, ?, ?)",
    )
      .bind(bucket, now, now)
      .run();

    const blocked = await signIn("fresh-address@example.com", "whatever-password", ip);
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await bucketRow("auth.sign_in", "ip", ip))?.count).toBe(6);

    // Move the stored window into the past: the next request opens a new window.
    const expired = now - 61_000;
    await testEnv.DB.prepare(
      "UPDATE request_throttle SET window_start = ?, updated_at = ? WHERE bucket = ?",
    )
      .bind(expired, expired, bucket)
      .run();
    const allowed = await signIn("fresh-address@example.com", "whatever-password", ip);
    expect(allowed.status).toBe(400);
    expect(await allowed.json()).toMatchObject({ code: "invalid_credentials" });
    expect((await bucketRow("auth.sign_in", "ip", ip))?.count).toBe(1);
  });

  it("limits sign-up to 3/min per IP and per email", async () => {
    const ip = uniqueIp();
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const res = await signUp(`signup-ip-${attempt}@example.com`, ip);
      expect(res.status).toBe(200);
    }
    expect((await bucketRow("auth.sign_up", "ip", ip))?.count).toBe(3);

    const blocked = await signUp("signup-ip-extra@example.com", ip);
    expect(blocked.status).toBe(429);
    expect(await blocked.json()).toMatchObject({ code: "rate_limited", status: 429 });

    // Same email from distinct IPs: 3 counted attempts, then 429 on the 4th.
    const sharedEmail = "signup-email-limit@example.com";
    const first = await signUp(sharedEmail, uniqueIp());
    expect(first.status).toBe(200);
    const duplicate = await signUp(sharedEmail, uniqueIp());
    expect(duplicate.status).toBe(409);
    const third = await signUp(sharedEmail, uniqueIp());
    expect(third.status).toBe(409);
    expect((await bucketRow("auth.sign_up", "email", sharedEmail))?.count).toBe(3);
    const fourth = await signUp(sharedEmail, uniqueIp());
    expect(fourth.status).toBe(429);
  });

  it("throttles send-verification-email (5/min) and request-password-reset (3/min)", async () => {
    const user = await signUpWeb("actions-throttle@example.com");
    const ip = uniqueIp();
    const cookie = cookieHeader(user.cookieJar);

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const res = await web(
        "/v1/auth/send-verification-email",
        jsonRequest(
          { email: user.email },
          { origin: APP_ORIGIN, "cf-connecting-ip": ip, cookie },
        ),
      );
      expect(res.status).toBe(200);
    }
    const verificationBlocked = await web(
      "/v1/auth/send-verification-email",
      jsonRequest({ email: user.email }, { origin: APP_ORIGIN, "cf-connecting-ip": ip, cookie }),
    );
    expect(verificationBlocked.status).toBe(429);
    expect(await verificationBlocked.json()).toMatchObject({ code: "rate_limited" });
    expect((await bucketRow("auth.send_verification", "email", user.email))?.count).toBe(6);

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const res = await web(
        "/v1/auth/request-password-reset",
        jsonRequest({ email: user.email }, { origin: APP_ORIGIN, "cf-connecting-ip": ip }),
      );
      expect(res.status).toBe(200);
    }
    const resetBlocked = await web(
      "/v1/auth/request-password-reset",
      jsonRequest({ email: user.email }, { origin: APP_ORIGIN, "cf-connecting-ip": ip }),
    );
    expect(resetBlocked.status).toBe(429);
    expect(Number(resetBlocked.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await bucketRow("auth.password_reset", "email", user.email))?.count).toBe(4);
  });

  it("keeps concurrent sign-in attempts at the limit (atomic D1 upsert)", async () => {
    const user = await signUpWeb("concurrent-throttle@example.com", "the-right-password");
    const ip = uniqueIp();
    const responses = await Promise.all(
      Array.from({ length: 8 }, () => signIn(user.email, user.password, ip)),
    );
    const statuses = responses.map((res) => res.status);
    expect(statuses.filter((status) => status === 200)).toHaveLength(5);
    expect(statuses.filter((status) => status === 429)).toHaveLength(3);
  });

  it("exposes the ask-host sender policy for the Phase 1 route (5 / 10 min)", async () => {
    const sender = crypto.randomUUID();
    const now = Date.now();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const result = await consumeThrottle(
        testEnv,
        THROTTLE_POLICIES.askHost,
        { sender },
        now + attempt * 1000,
      );
      expect(result.allowed).toBe(true);
    }
    const blocked = await consumeThrottle(
      testEnv,
      THROTTLE_POLICIES.askHost,
      { sender },
      now + 5000,
    );
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
    expect(blocked.retryAfterSeconds).toBeLessThanOrEqual(600);

    const otherSender = await consumeThrottle(
      testEnv,
      THROTTLE_POLICIES.askHost,
      { sender: crypto.randomUUID() },
      now + 5000,
    );
    expect(otherSender.allowed).toBe(true);
    expect((await bucketRow("ask_host", "sender", sender))?.count).toBe(6);

    const afterWindow = await consumeThrottle(
      testEnv,
      THROTTLE_POLICIES.askHost,
      { sender },
      now + 600_001,
    );
    expect(afterWindow.allowed).toBe(true);
  });
});
