import { createRoute } from "@hono/zod-openapi";
import { createAuth } from "../../auth";
import { signInNative, signUpNative } from "../../modules/native-auth";
import { consumeThrottle, THROTTLE_POLICIES, type ThrottlePolicy } from "../../throttle";
import { authErrorCode } from "../auth-error";
import { ApiError, errorResponse } from "../problem";
import { jsonResponse, problemResponse } from "../route-context";
import type { AppContext, AppDeps, EntryMode, RouteApp } from "../route-context";
import {
  NativeSignInBodySchema,
  NativeSignUpBodySchema,
  NativeTokenResponseSchema,
} from "../schemas";

const AUTH_THROTTLE_POLICIES: Record<string, ThrottlePolicy> = {
  "/v1/auth/sign-in/email": THROTTLE_POLICIES.authSignIn,
  "/v1/auth/sign-up/email": THROTTLE_POLICIES.authSignUp,
  "/v1/auth/send-verification-email": THROTTLE_POLICIES.authSendVerification,
  "/v1/auth/request-password-reset": THROTTLE_POLICIES.authPasswordReset,
};

async function readAuthEmail(c: AppContext): Promise<string | null> {
  if (!(c.req.header("content-type") ?? "").toLowerCase().includes("application/json")) return null;
  try {
    const body = (await c.req.raw.clone().json()) as { email?: unknown } | null;
    return typeof body?.email === "string" ? body.email : null;
  } catch {
    return null;
  }
}

async function enforceAuthThrottle(c: AppContext): Promise<void> {
  if (c.req.method !== "POST") return;
  const policy = AUTH_THROTTLE_POLICIES[c.req.path];
  if (!policy) return;
  const result = await consumeThrottle(c.env, policy, {
    ip: c.req.header("cf-connecting-ip") ?? "unknown",
    email: await readAuthEmail(c),
  });
  if (!result.allowed) {
    throw new ApiError("rate_limited", {
      headers: { "Retry-After": String(result.retryAfterSeconds) },
    });
  }
}

async function normalizeAuthError(c: AppContext, res: Response): Promise<Response> {
  if (res.status < 400) return res;
  const contentType = res.headers.get("content-type") ?? "";
  if (contentType.includes("application/problem+json")) return res;
  let authCode = "";
  if (contentType.includes("application/json")) {
    try {
      const body = (await res.clone().json()) as { code?: unknown };
      if (typeof body.code === "string") authCode = body.code;
    } catch {
      // Non-JSON error body: fall through to status-based mapping.
    }
  }
  const code = authErrorCode(authCode, res.status);
  if (code === "internal_error")
    console.error("auth_internal_error", res.status, authCode || "unknown");
  const headers: Record<string, string> = {};
  const retryAfter = res.headers.get("x-retry-after") ?? res.headers.get("retry-after");
  if (code === "rate_limited" && retryAfter) headers["Retry-After"] = retryAfter;
  const errors =
    code === "validation_failed" ? [{ path: "body", code: authCode || "invalid" }] : undefined;
  return errorResponse(c, new ApiError(code, { headers, ...(errors ? { errors } : {}) }));
}

export function registerAuthRoutes(app: RouteApp, mode: EntryMode, _deps: AppDeps): void {
  if (mode === "web") {
    app.on(["GET", "POST"], "/v1/auth/*", async (c) => {
      await enforceAuthThrottle(c);
      const auth = createAuth(c.env);
      const res = await auth.handler(c.req.raw);
      // OAuth 2.1 endpoints keep RFC 6749 §5.2 error bodies (contract §8);
      // Better Auth account routes are normalized to Problem Details (§1).
      if (c.req.path.startsWith("/v1/auth/oauth2/")) return res;
      return normalizeAuthError(c, res);
    });
  } else {
    // Native in-app sign-in / sign-up live on the public API entry: Better
    // Auth checks the credential and creates the session, then opaque OAuth
    // tokens for `gomate-native` are issued directly (contract §8). No cookie
    // and no Origin check; throttled in D1 before Better Auth runs.
    app.openapi(
      createRoute({
        method: "post",
        path: "/v1/auth/native/sign-in",
        request: { body: { content: { "application/json": { schema: NativeSignInBodySchema } } } },
        responses: {
          200: jsonResponse(NativeTokenResponseSchema, "Native opaque access and refresh tokens"),
          400: problemResponse("Validation failed or invalid credentials"),
          403: problemResponse("Account is not active"),
          429: problemResponse("Rate limited"),
        },
      }),
      async (c) => {
        const body = c.req.valid("json");
        const ip = c.req.header("cf-connecting-ip") ?? "unknown";
        const throttle = await consumeThrottle(c.env, THROTTLE_POLICIES.authSignIn, {
          ip,
          email: body.email,
        });
        if (!throttle.allowed) {
          throw new ApiError("rate_limited", {
            headers: { "Retry-After": String(throttle.retryAfterSeconds) },
          });
        }
        return c.json(
          await signInNative(c.env, body, {
            ip: c.req.header("cf-connecting-ip"),
            userAgent: c.req.header("user-agent"),
          }),
          200,
        );
      },
    );

    app.openapi(
      createRoute({
        method: "post",
        path: "/v1/auth/native/sign-up",
        request: { body: { content: { "application/json": { schema: NativeSignUpBodySchema } } } },
        responses: {
          200: jsonResponse(NativeTokenResponseSchema, "Native opaque access and refresh tokens"),
          400: problemResponse("Validation failed"),
          409: problemResponse("Email already registered (`email_taken`)"),
          429: problemResponse("Rate limited"),
        },
      }),
      async (c) => {
        const body = c.req.valid("json");
        const ip = c.req.header("cf-connecting-ip") ?? "unknown";
        const throttle = await consumeThrottle(c.env, THROTTLE_POLICIES.authSignUp, {
          ip,
          email: body.email,
        });
        if (!throttle.allowed) {
          throw new ApiError("rate_limited", {
            headers: { "Retry-After": String(throttle.retryAfterSeconds) },
          });
        }
        return c.json(
          await signUpNative(c.env, body, {
            ip: c.req.header("cf-connecting-ip"),
            userAgent: c.req.header("user-agent"),
          }),
          200,
        );
      },
    );

    // Public API never exposes the remaining Better Auth routes (contract §0.1/§8).
    app.all("/v1/auth/*", () => {
      throw new ApiError("not_found");
    });
  }

  const oauthDiscoveryHandler = async (c: AppContext) => {
    const auth = createAuth(c.env);
    const source = new URL(c.req.url);
    source.pathname = "/v1/auth/.well-known/oauth-authorization-server";
    return auth.handler(new Request(source, { method: "GET", headers: c.req.raw.headers }));
  };
  app.get("/.well-known/oauth-authorization-server/v1/auth", oauthDiscoveryHandler);
  app.get("/v1/auth/.well-known/oauth-authorization-server", oauthDiscoveryHandler);
}
