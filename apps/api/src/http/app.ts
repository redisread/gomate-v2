import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import {
  createAuth,
  verifyCookieSession,
  verifyOpaqueAccessToken,
  type SessionUser,
} from "../auth";
import type { AppVariables, Env } from "../env";
import type { MailAdapter } from "../mail";
import {
  cancelActivity,
  confirmActivity,
  editActivity,
  getActivityDetail,
  getPublicLocation,
  joinActivity,
  leaveActivity,
  listActivityMembers,
  listMyActivities,
  listPublicActivities,
  listPublicLocations,
  publishActivity,
  removeActivityMember,
} from "../modules/activities";
import {
  AVATAR_CONTENT_TYPE,
  AVATAR_MAX_BYTES,
  MULTIPART_OVERHEAD_BYTES,
  deleteAvatarMediaPath,
  expandMediaJson,
  generatedAvatarPath,
  getAvatarMedia,
  normalizeAvatarImageType,
  putAvatarMedia,
  sniffImageType,
  stripImageMetadata,
} from "../modules/avatar-media";
import { renderDefaultAvatarSvg } from "../modules/avatars";
import { getUnread, meDto, patchMe } from "../modules/identity";
import {
  askHost,
  createBlock,
  getConversation,
  listBlocks,
  listConversations,
  listMessages,
  markConversationRead,
  removeBlock,
  reportMessage,
  sendMessage,
  updateAnnouncement,
} from "../modules/messaging";
import { signInNative, signUpNative } from "../modules/native-auth";
import { getNotice, listNotices, markAllNoticesRead, markNoticeRead } from "../modules/notices";
import { consumeThrottle, THROTTLE_POLICIES, type ThrottlePolicy } from "../throttle";
import { authErrorCode } from "./auth-error";
import { ApiError, errorResponse } from "./problem";
import {
  ActivityDetailSchema,
  ActivityMemberSchema,
  ActivityPublicSchema,
  AskHostBodySchema,
  AskHostResultSchema,
  AvatarSeedFileParamsSchema,
  AvatarSeedParamsSchema,
  BlockedUserSchema,
  CitySchema,
  ConversationListQuerySchema,
  ConversationListResponseSchema,
  ConversationMessagesQuerySchema,
  ConversationSchema,
  CreateBlockBodySchema,
  EmptyBodySchema,
  ErrorResponseSchema,
  GenerateAvatarBodySchema,
  IdParamsSchema,
  ListActivitiesQuerySchema,
  ListLocationsQuerySchema,
  LocationPublicSchema,
  MarkReadBodySchema,
  MediaAvatarParamsSchema,
  MeSchema,
  MemberParamsSchema,
  MessageReportResultSchema,
  MessageSchema,
  MyActivitiesQuerySchema,
  NativeSignInBodySchema,
  NativeSignUpBodySchema,
  NativeTokenResponseSchema,
  NoticeListQuerySchema,
  NoticeReadAllResultSchema,
  NoticeReadResultSchema,
  NoticeSchema,
  PatchActivityBodySchema,
  PatchMeBodySchema,
  PlanRevisionBodySchema,
  PostMessageBodySchema,
  PublishActivityBodySchema,
  ReadStateSchema,
  RemoveMemberResultSchema,
  ReportMessageBodySchema,
  TagSchema,
  UnreadTotalsSchema,
  UpdateAnnouncementBodySchema,
} from "./schemas";

export type EntryMode = "public" | "web";
type AppEnv = { Bindings: Env; Variables: AppVariables };
type AppContext = Context<AppEnv>;

/**
 * Viewer-independent public reads that the PublicCache entrypoint may serve
 * from Cloudflare's Workers Cache. The edge directive permits 30s, 60s, or
 * 300s of edge staleness for these eventually consistent reads; every other
 * /v1 response stays `no-store` (including error responses for these paths),
 * and the entries set these headers only on 200 GET responses without Set-Cookie.
 */
const PUBLIC_READ_CACHE: Record<string, { edgeCacheControl: string; tag: string }> = {
  "/v1/cities": {
    edgeCacheControl: "public, max-age=300, stale-while-revalidate=300",
    tag: "cities",
  },
  "/v1/tags": {
    edgeCacheControl: "public, max-age=300, stale-while-revalidate=300",
    tag: "tags",
  },
  "/v1/locations": {
    edgeCacheControl: "public, max-age=60, stale-while-revalidate=60",
    tag: "locations",
  },
  "/v1/activities": {
    edgeCacheControl: "public, max-age=30, stale-while-revalidate=30",
    tag: "activities",
  },
};

/** True for the four public read paths routed to the cached PublicCache entrypoint. */
export function isPublicCachePath(pathname: string): boolean {
  return Object.hasOwn(PUBLIC_READ_CACHE, pathname);
}

const jsonResponse = (schema: z.ZodType, description: string) => ({
  content: { "application/json": { schema } },
  description,
});
const problemResponse = (description: string) => ({
  content: { "application/problem+json": { schema: ErrorResponseSchema } },
  description,
});
const svgResponse = (description: string) => ({
  content: { "image/svg+xml": { schema: z.string() } },
  description,
});

async function authenticate(
  c: AppContext,
  mode: EntryMode,
): Promise<{
  user: SessionUser | null;
  sessionId: string | null;
  reason?: "unauthenticated" | "account_inactive" | undefined;
}> {
  if (mode === "public") {
    const header = c.req.header("authorization");
    if (!header) return { user: null, sessionId: null, reason: "unauthenticated" };
    const match = /^Bearer\s+(.+)$/iu.exec(header.trim());
    if (!match?.[1]) return { user: null, sessionId: null, reason: "unauthenticated" };
    const result = await verifyOpaqueAccessToken(c.env, match[1]);
    return { user: result.user, sessionId: result.user ? "opaque" : null, reason: result.reason };
  }
  const result = await verifyCookieSession(c.env, c.req.header("cookie"));
  if (result.refreshCookie !== undefined) {
    c.header("set-cookie", result.refreshCookie, { append: true });
  }
  return { user: result.user, sessionId: result.sessionId, reason: result.reason };
}

function requireAuth(mode: EntryMode) {
  return async (c: AppContext, next: () => Promise<void>) => {
    const result = await authenticate(c, mode);
    if (!result.user) {
      throw new ApiError(
        result.reason === "account_inactive" ? "account_inactive" : "unauthenticated",
      );
    }
    c.set("userId", result.user.id);
    c.set("sessionId", result.sessionId);
    c.set("actor", result.user);
    await next();
  };
}

function optionalAuth(mode: EntryMode) {
  return async (c: AppContext, next: () => Promise<void>) => {
    if (mode === "public" && !c.req.header("authorization")) {
      await next();
      return;
    }
    const result = await authenticate(c, mode);
    if (result.user) {
      c.set("userId", result.user.id);
      c.set("sessionId", result.sessionId);
      c.set("actor", result.user);
    } else if (result.reason === "account_inactive") {
      throw new ApiError("account_inactive");
    } else if (mode === "public" && c.req.header("authorization")) {
      throw new ApiError("unauthenticated");
    }
    await next();
  };
}

/** Auth account routes throttled in D1 before they reach Better Auth. */
const AUTH_THROTTLE_POLICIES: Record<string, ThrottlePolicy> = {
  "/v1/auth/sign-in/email": THROTTLE_POLICIES.authSignIn,
  "/v1/auth/sign-up/email": THROTTLE_POLICIES.authSignUp,
  "/v1/auth/send-verification-email": THROTTLE_POLICIES.authSendVerification,
  "/v1/auth/request-password-reset": THROTTLE_POLICIES.authPasswordReset,
};

/** Reads `email` from a JSON auth body without consuming the handler's body. */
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

/**
 * Maps Better Auth's `{ message, code }` error responses on account routes to
 * the contract's Problem Details vocabulary (contract §0.3/§1). Successful
 * responses and non-error bodies pass through untouched.
 */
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
  if (code === "internal_error") {
    console.error("auth_internal_error", res.status, authCode || "unknown");
  }

  const headers: Record<string, string> = {};
  const retryAfter = res.headers.get("x-retry-after") ?? res.headers.get("retry-after");
  if (code === "rate_limited" && retryAfter) headers["Retry-After"] = retryAfter;
  const errors =
    code === "validation_failed" ? [{ path: "body", code: authCode || "invalid" }] : undefined;
  return errorResponse(c, new ApiError(code, { headers, ...(errors ? { errors } : {}) }));
}

function actorOf(c: AppContext): SessionUser {
  const actor = (c.get as (key: string) => unknown)("actor") as SessionUser | undefined;
  if (!actor) throw new ApiError("unauthenticated");
  return actor;
}

export interface AppDeps {
  /** Test-only identity mail override; production resolves Resend from env. */
  mailAdapter?: MailAdapter | null;
}

export function createApp(mode: EntryMode, deps: AppDeps = {}) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: (result, c) => {
      if (!result.success) {
        const errors = result.error.issues.map((issue) => ({
          path: issue.path.length > 0 ? issue.path.join(".") : "body",
          code: issue.code,
        }));
        return errorResponse(c, new ApiError("validation_failed", { errors }));
      }
    },
  });

  // Common response headers + request id (contract §0.1).
  app.use("*", async (c, next) => {
    const incoming = c.req.header("x-request-id");
    const requestId =
      incoming && /^[\x21-\x7e]{1,128}$/u.test(incoming) ? incoming : `req_${crypto.randomUUID()}`;
    c.set("requestId", requestId);
    c.set("userId", null);
    c.set("sessionId", null);
    await next();
    const headers = new Headers(c.res.headers);
    headers.set("X-Request-Id", requestId);
    const path = c.req.path;
    const isApi = path === "/v1" || path.startsWith("/v1/");
    // Default is no-store; routes that declare their own caching (immutable
    // avatars) keep it. Only successful GETs of the four public read routes
    // carry the edge-only cache policy: Cloudflare's cache honors
    // Cloudflare-CDN-Cache-Control (and strips it before the client), while
    // browsers always receive no-store so writes show up on the next read.
    const publicCache = c.req.method === "GET" ? PUBLIC_READ_CACHE[path] : undefined;
    if (publicCache && c.res.status === 200 && !headers.has("Set-Cookie")) {
      headers.set("Cache-Control", "no-store");
      headers.set("Cloudflare-CDN-Cache-Control", publicCache.edgeCacheControl);
      headers.set("Cache-Tag", publicCache.tag);
    } else if (isApi && !headers.has("Cache-Control")) {
      headers.set("Cache-Control", "no-store");
    }
    // Response boundary for stored avatar URLs: D1 stores relative
    // `/v1/media/...` (uploaded) and `/v1/avatars/<seed>.svg` (generated)
    // paths in `users.image`; JSON DTOs and auth responses return absolute URLs
    // on the request origin. Bodies without such fields pass through verbatim.
    let body: BodyInit | null = c.res.body;
    const contentType = (headers.get("Content-Type") ?? "").toLowerCase();
    if (
      isApi &&
      c.res.status >= 200 &&
      c.res.status < 300 &&
      contentType.includes("application/json") &&
      c.res.body !== null
    ) {
      const text = await c.res.text();
      const expanded = expandMediaJson(new URL(c.req.url).origin, text);
      if (expanded !== null) {
        headers.delete("Content-Length");
        body = expanded;
      } else {
        body = text;
      }
    }
    c.res = new Response(body, {
      status: c.res.status,
      statusText: c.res.statusText,
      headers,
    });
  });

  // Web entry: cookie-dependent writes require the app Origin (contract §0.1/§8).
  if (mode === "web") {
    app.use("*", async (c, next) => {
      const method = c.req.method.toUpperCase();
      const path = c.req.path;
      const isWrite = method !== "GET" && method !== "HEAD" && method !== "OPTIONS";
      const originExempt = path === "/v1/auth/oauth2/token" || path === "/v1/auth/oauth2/revoke";
      if (isWrite && path.startsWith("/v1/") && !originExempt) {
        const expected = new URL(c.env.APP_URL).origin;
        if (c.req.header("origin") !== expected) throw new ApiError("origin_not_allowed");
      }
      await next();
    });
  }

  app.onError((error, c) => {
    if (error instanceof ApiError) return errorResponse(c, error);
    console.error(
      "unhandled_error",
      error instanceof Error ? `${error.name}: ${error.message}` : typeof error,
    );
    return errorResponse(c, new ApiError("internal_error"));
  });

  app.notFound((c) => errorResponse(c, new ApiError("not_found")));

  // -------------------------------------------------------------------------
  // Health
  // -------------------------------------------------------------------------
  app.openapi(
    createRoute({
      method: "get",
      path: "/healthz",
      responses: {
        200: jsonResponse(
          z.object({
            ok: z.literal(true),
            service: z.string(),
            environment: z.string(),
            version: z.string(),
            commit: z.string(),
          }),
          "Service health",
        ),
      },
    }),
    (c) =>
      c.json({
        ok: true as const,
        service: "gomate-v2-api",
        environment: c.env.ENVIRONMENT ?? "unknown",
        version: c.env.RELEASE_VERSION ?? "dev",
        commit: c.env.RELEASE_COMMIT ?? "unknown",
      }),
  );

  // -------------------------------------------------------------------------
  // Default avatars (public, seed = user_id, no DB read)
  // -------------------------------------------------------------------------
  // Public contract: GET /v1/avatars/{seed}.svg. Hono cannot express a literal
  // `.svg` suffix on a path parameter, so the OpenAPI document and the runtime
  // route are registered separately: the contract path uses
  // AvatarSeedParamsSchema, while the hidden runtime route matches the whole
  // segment, validates `{uuid}.svg` and strips the extension.
  app.openAPIRegistry.registerPath(
    createRoute({
      method: "get",
      path: "/v1/avatars/{seed}.svg",
      request: { params: AvatarSeedParamsSchema },
      responses: {
        200: svgResponse("Default winkfold Doodles avatar SVG"),
        400: problemResponse("Validation failed"),
      },
    }),
  );
  app.openapi(
    createRoute({
      method: "get",
      hide: true,
      path: "/v1/avatars/{seed}",
      request: { params: AvatarSeedFileParamsSchema },
      responses: {
        200: svgResponse("Default winkfold Doodles avatar SVG"),
        400: problemResponse("Validation failed"),
      },
    }),
    async (c) => {
      const svg = await renderDefaultAvatarSvg(c.req.valid("param").seed);
      return c.body(svg, 200, {
        "Content-Type": "image/svg+xml; charset=utf-8",
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      });
    },
  );

  // -------------------------------------------------------------------------
  // Auth (Better Auth) entry wiring
  // -------------------------------------------------------------------------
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

  // -------------------------------------------------------------------------
  // Me
  // -------------------------------------------------------------------------
  app.openapi(
    createRoute({
      method: "get",
      path: "/v1/me",
      middleware: [requireAuth(mode)],
      responses: {
        200: jsonResponse(MeSchema, "Current user"),
        401: problemResponse("Unauthenticated"),
      },
    }),
    (c) => c.json(meDto(actorOf(c)), 200),
  );

  app.openapi(
    createRoute({
      method: "patch",
      path: "/v1/me",
      middleware: [requireAuth(mode)],
      request: { body: { content: { "application/json": { schema: PatchMeBodySchema } } } },
      responses: {
        200: jsonResponse(MeSchema, "Updated current user"),
        400: problemResponse("Validation failed"),
      },
    }),
    async (c) => {
      const updated = await patchMe(c.env, actorOf(c), c.req.valid("json"));
      return c.json(meDto(updated), 200);
    },
  );

  // -------------------------------------------------------------------------
  // Uploaded avatar (R2 MEDIA) + public media read
  // -------------------------------------------------------------------------
  // Contract: POST /v1/me/avatar (multipart/form-data, field `file`). The
  // contract entry is registered separately from the hidden runtime route so
  // the hand-written checks below own the size/type/magic-byte error codes
  // instead of the generic form validator.
  app.openAPIRegistry.registerPath(
    createRoute({
      method: "post",
      path: "/v1/me/avatar",
      request: {
        body: {
          required: true,
          content: {
            "multipart/form-data": {
              schema: z.object({
                file: z.string().openapi({ type: "string", format: "binary" }),
              }),
            },
          },
        },
      },
      responses: {
        200: jsonResponse(MeSchema, "Updated current user with the uploaded avatar"),
        400: problemResponse("Validation failed (missing file, unsupported type or invalid image)"),
        401: problemResponse("Unauthenticated"),
        403: problemResponse("Account is not active"),
        413: problemResponse("File exceeds 2 MiB (payload_too_large)"),
        429: problemResponse("Rate limited"),
      },
    }),
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/v1/me/avatar",
      hide: true,
      middleware: [requireAuth(mode)],
      responses: {
        200: jsonResponse(MeSchema, "Updated current user with the uploaded avatar"),
        400: problemResponse("Validation failed"),
        401: problemResponse("Unauthenticated"),
        403: problemResponse("Account is not active"),
        413: problemResponse("Payload too large"),
        429: problemResponse("Rate limited"),
      },
    }),
    async (c) => {
      const actor = actorOf(c);
      const throttle = await consumeThrottle(c.env, THROTTLE_POLICIES.avatarUpload, {
        user: actor.id,
      });
      if (!throttle.allowed) {
        throw new ApiError("rate_limited", {
          headers: { "Retry-After": String(throttle.retryAfterSeconds) },
        });
      }
      const declaredLength = Number(c.req.header("content-length") ?? NaN);
      if (
        Number.isFinite(declaredLength) &&
        declaredLength > AVATAR_MAX_BYTES + MULTIPART_OVERHEAD_BYTES
      ) {
        throw new ApiError("payload_too_large");
      }
      let form: FormData;
      try {
        form = await c.req.raw.formData();
      } catch {
        throw new ApiError("validation_failed", {
          errors: [{ path: "body.file", code: "required" }],
        });
      }
      const entry = form.get("file");
      if (entry === null || typeof entry === "string") {
        throw new ApiError("validation_failed", {
          errors: [{ path: "body.file", code: "required" }],
        });
      }
      const file = entry as File;
      if (file.size > AVATAR_MAX_BYTES) throw new ApiError("payload_too_large");
      if (file.size === 0) {
        throw new ApiError("validation_failed", {
          errors: [{ path: "body.file", code: "invalid_image" }],
        });
      }
      const declared = normalizeAvatarImageType(file.type);
      if (declared === null) {
        throw new ApiError("validation_failed", {
          errors: [{ path: "body.file", code: "unsupported_type" }],
        });
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (bytes.length > AVATAR_MAX_BYTES) throw new ApiError("payload_too_large");
      if (sniffImageType(bytes) !== declared) {
        throw new ApiError("validation_failed", {
          errors: [{ path: "body.file", code: "invalid_image" }],
        });
      }
      const clean = stripImageMetadata(declared, bytes);
      const stored = await putAvatarMedia(c.env, actor.id, declared, clean);
      await c.env.DB.prepare("UPDATE users SET image = ?, updated_at = ? WHERE id = ?")
        .bind(stored.path, Date.now(), actor.id)
        .run();
      if (actor.image !== null && actor.image !== stored.path) {
        await deleteAvatarMediaPath(c.env, actor.image);
      }
      return c.json(meDto({ ...actor, image: stored.path }), 200);
    },
  );

  // Contract: POST /v1/me/avatar/generated (JSON `{ seed }`). Stores a
  // client-generated Doodles seed as the avatar (`users.image` holds the
  // relative `/v1/avatars/<seed>.svg`, expanded at the response boundary).
  // Invalid bodies fail before the throttle bucket is counted; a previous
  // uploaded R2 object is removed best-effort, generated paths are not R2.
  app.openapi(
    createRoute({
      method: "post",
      path: "/v1/me/avatar/generated",
      middleware: [requireAuth(mode)],
      request: {
        body: {
          required: true,
          content: { "application/json": { schema: GenerateAvatarBodySchema } },
        },
      },
      responses: {
        200: jsonResponse(MeSchema, "Updated current user with the generated Doodles avatar"),
        400: problemResponse("Validation failed (invalid seed or body)"),
        401: problemResponse("Unauthenticated"),
        403: problemResponse("Account is not active"),
        429: problemResponse("Rate limited"),
      },
    }),
    async (c) => {
      const actor = actorOf(c);
      const { seed } = c.req.valid("json");
      const throttle = await consumeThrottle(c.env, THROTTLE_POLICIES.avatarGenerate, {
        user: actor.id,
      });
      if (!throttle.allowed) {
        throw new ApiError("rate_limited", {
          headers: { "Retry-After": String(throttle.retryAfterSeconds) },
        });
      }
      const path = generatedAvatarPath(seed);
      await c.env.DB.prepare("UPDATE users SET image = ?, updated_at = ? WHERE id = ?")
        .bind(path, Date.now(), actor.id)
        .run();
      if (actor.image !== null && actor.image !== path) {
        await deleteAvatarMediaPath(c.env, actor.image);
      }
      return c.json(meDto({ ...actor, image: path }), 200);
    },
  );

  app.openapi(
    createRoute({
      method: "delete",
      path: "/v1/me/avatar",
      middleware: [requireAuth(mode)],
      responses: {
        200: jsonResponse(
          MeSchema,
          "Updated current user with the default avatar (avatar_url null)",
        ),
        401: problemResponse("Unauthenticated"),
        403: problemResponse("Account is not active"),
      },
    }),
    async (c) => {
      const actor = actorOf(c);
      if (actor.image !== null) {
        await c.env.DB.prepare("UPDATE users SET image = NULL, updated_at = ? WHERE id = ?")
          .bind(Date.now(), actor.id)
          .run();
        await deleteAvatarMediaPath(c.env, actor.image);
      }
      return c.json(meDto({ ...actor, image: null }), 200);
    },
  );

  app.openapi(
    createRoute({
      method: "get",
      path: "/v1/media/avatars/{user_id}/{file}",
      request: { params: MediaAvatarParamsSchema },
      responses: {
        200: {
          content: {
            "image/jpeg": { schema: z.string() },
            "image/png": { schema: z.string() },
            "image/webp": { schema: z.string() },
          },
          description: "Uploaded avatar image bytes",
        },
        400: problemResponse("Validation failed"),
        404: problemResponse("Not found"),
      },
    }),
    async (c) => {
      const { user_id, file } = c.req.valid("param");
      const object = await getAvatarMedia(c.env, `avatars/${user_id}/${file}`);
      if (object === null || object.body === null) throw new ApiError("not_found");
      const ext = file.slice(file.lastIndexOf(".") + 1);
      return c.body(object.body, 200, {
        "Content-Type": AVATAR_CONTENT_TYPE[ext] ?? "application/octet-stream",
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      });
    },
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/v1/me/verification-email",
      middleware: [requireAuth(mode)],
      responses: {
        204: { description: "Verification email sent" },
        400: problemResponse("Validation failed (email already verified)"),
        401: problemResponse("Unauthenticated"),
        403: problemResponse("Account is not active"),
        429: problemResponse("Rate limited"),
      },
    }),
    async (c) => {
      const actor = actorOf(c);
      const throttle = await consumeThrottle(c.env, THROTTLE_POLICIES.authSendVerification, {
        ip: c.req.header("cf-connecting-ip") ?? "unknown",
        email: actor.email,
      });
      if (!throttle.allowed) {
        throw new ApiError("rate_limited", {
          headers: { "Retry-After": String(throttle.retryAfterSeconds) },
        });
      }
      // Web parity for a signed-in user: Better Auth refuses an address that
      // is already verified with EMAIL_ALREADY_VERIFIED, which the Web entry's
      // normalizer turns into validation_failed (contract §0.3).
      if (actor.emailVerified) {
        throw new ApiError("validation_failed", {
          errors: [{ path: "body", code: "EMAIL_ALREADY_VERIFIED" }],
        });
      }
      // Only the bearer-resolved user's own address is used; any email in the
      // request body is ignored. Better Auth signs the verification JWT and
      // sends the Web /verify-email link through the shared mail adapter.
      const auth = createAuth(c.env, deps.mailAdapter);
      await auth.api.sendVerificationEmail({ body: { email: actor.email } });
      return c.body(null, 204);
    },
  );

  app.openapi(
    createRoute({
      method: "get",
      path: "/v1/me/unread",
      middleware: [requireAuth(mode)],
      responses: {
        200: jsonResponse(UnreadTotalsSchema, "Unread totals"),
        401: problemResponse("Unauthenticated"),
      },
    }),
    async (c) => c.json(await getUnread(c.env, actorOf(c).id), 200),
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/v1/me/blocks",
      middleware: [requireAuth(mode)],
      request: { body: { content: { "application/json": { schema: CreateBlockBodySchema } } } },
      responses: {
        204: { description: "User blocked" },
        400: problemResponse("Validation failed"),
        401: problemResponse("Unauthenticated"),
        404: problemResponse("Not found"),
      },
    }),
    async (c) => {
      await createBlock(c.env, actorOf(c).id, c.req.valid("json").user_id);
      return c.body(null, 204);
    },
  );

  app.openapi(
    createRoute({
      method: "delete",
      path: "/v1/me/blocks/{user_id}",
      middleware: [requireAuth(mode)],
      request: { params: z.object({ user_id: z.string().min(1) }) },
      responses: {
        204: { description: "Block removed" },
        401: problemResponse("Unauthenticated"),
      },
    }),
    async (c) => {
      await removeBlock(c.env, actorOf(c).id, c.req.valid("param").user_id);
      return c.body(null, 204);
    },
  );

  app.openapi(
    createRoute({
      method: "get",
      path: "/v1/me/blocks",
      middleware: [requireAuth(mode)],
      responses: {
        200: jsonResponse(z.object({ items: z.array(BlockedUserSchema) }), "Blocked users"),
        401: problemResponse("Unauthenticated"),
      },
    }),
    async (c) => c.json(await listBlocks(c.env, actorOf(c).id), 200),
  );

  app.openapi(
    createRoute({
      method: "get",
      path: "/v1/me/activities",
      middleware: [requireAuth(mode)],
      request: { query: MyActivitiesQuerySchema },
      responses: {
        200: jsonResponse(
          z.object({ items: z.array(ActivityDetailSchema), next_cursor: z.string().nullable() }),
          "My activities",
        ),
        400: problemResponse("Validation failed"),
        401: problemResponse("Unauthenticated"),
      },
    }),
    async (c) => {
      const query = c.req.valid("query");
      const page = await listMyActivities(c.env, actorOf(c).id, {
        role: query.role,
        when: query.when,
        limit: query.limit,
        cursor: query.cursor || null,
      });
      return c.json(page, 200);
    },
  );

  // -------------------------------------------------------------------------
  // Public catalog: cities / tags / locations
  // -------------------------------------------------------------------------
  app.openapi(
    createRoute({
      method: "get",
      path: "/v1/cities",
      responses: {
        200: jsonResponse(z.object({ items: z.array(CitySchema) }), "Open cities"),
      },
    }),
    async (c) => {
      const rows = await c.env.DB.prepare(
        "SELECT id, name FROM region WHERE level = 'city' AND service_enabled = 1 ORDER BY sort_order, id",
      ).all<{ id: string; name: string }>();
      return c.json({ items: rows.results ?? [] }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: "get",
      path: "/v1/tags",
      responses: {
        200: jsonResponse(z.object({ items: z.array(TagSchema) }), "Tag vocabulary"),
      },
    }),
    async (c) => {
      const rows = await c.env.DB.prepare(
        "SELECT id, name FROM tag ORDER BY name COLLATE NOCASE, id",
      ).all<{ id: string; name: string }>();
      return c.json({ items: rows.results ?? [] }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: "get",
      path: "/v1/locations",
      request: {
        query: ListLocationsQuerySchema,
      },
      responses: {
        200: jsonResponse(
          z.object({ items: z.array(LocationPublicSchema), next_cursor: z.string().nullable() }),
          "Published locations",
        ),
        400: problemResponse("Validation failed"),
        404: problemResponse("City not open"),
      },
    }),
    async (c) => {
      const query = c.req.valid("query");
      const tagIds = query.tag_ids
        ? [
            ...new Set(
              query.tag_ids
                .split(",")
                .map((id) => id.trim())
                .filter((id) => id.length > 0),
            ),
          ]
        : [];
      const page = await listPublicLocations(c.env, {
        cityId: query.city_id,
        q: query.q,
        type: query.type,
        hasOpen: query.has_open === "1",
        tagIds,
        limit: query.limit ?? 20,
        cursor: query.cursor ?? null,
      });
      return c.json(page, 200);
    },
  );

  app.openapi(
    createRoute({
      method: "get",
      path: "/v1/locations/{id}",
      request: { params: IdParamsSchema },
      responses: {
        200: jsonResponse(LocationPublicSchema, "Location detail"),
        404: problemResponse("Not found"),
      },
    }),
    async (c) => c.json(await getPublicLocation(c.env, c.req.valid("param").id), 200),
  );

  // -------------------------------------------------------------------------
  // Activities
  // -------------------------------------------------------------------------
  app.openapi(
    createRoute({
      method: "get",
      path: "/v1/activities",
      request: { query: ListActivitiesQuerySchema },
      responses: {
        200: jsonResponse(
          z.object({ items: z.array(ActivityPublicSchema), next_cursor: z.string().nullable() }),
          "Open activities",
        ),
        400: problemResponse("Validation failed"),
        404: problemResponse("City not open"),
      },
    }),
    async (c) => {
      const query = c.req.valid("query");
      const tagIds = query.tag_ids ? [...new Set(query.tag_ids.split(",").filter(Boolean))] : [];
      const page = await listPublicActivities(c.env, {
        cityId: query.city_id,
        locationId: query.location_id,
        type: query.type,
        tagIds,
        limit: query.limit,
        cursor: query.cursor || null,
      });
      return c.json(page, 200);
    },
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/v1/activities",
      middleware: [requireAuth(mode)],
      request: { body: { content: { "application/json": { schema: PublishActivityBodySchema } } } },
      responses: {
        200: jsonResponse(ActivityDetailSchema, "Replayed publish"),
        201: jsonResponse(ActivityDetailSchema, "Created activity"),
        400: problemResponse("Validation failed"),
        409: problemResponse("Conflict"),
      },
    }),
    async (c) => {
      const body = c.req.valid("json");
      const result = await publishActivity(c.env, actorOf(c).id, {
        ...body,
        description: body.description ?? "",
        tag_ids: body.tag_ids ?? [],
        is_multi_stop: body.is_multi_stop ?? false,
      });
      return c.json(result.detail, result.status);
    },
  );

  app.openapi(
    createRoute({
      method: "get",
      path: "/v1/activities/{id}",
      middleware: [optionalAuth(mode)],
      request: { params: IdParamsSchema },
      responses: {
        200: jsonResponse(ActivityDetailSchema, "Activity detail"),
        404: problemResponse("Not found"),
      },
    }),
    async (c) => {
      const viewerId = (c.get("userId") as string | null) ?? null;
      return c.json(await getActivityDetail(c.env, c.req.valid("param").id, viewerId), 200);
    },
  );

  app.openapi(
    createRoute({
      method: "get",
      path: "/v1/activities/{id}/members",
      middleware: [requireAuth(mode)],
      request: { params: IdParamsSchema },
      responses: {
        200: jsonResponse(
          z.object({ items: z.array(ActivityMemberSchema) }),
          "Activity members (host first, then active members)",
        ),
        401: problemResponse("Unauthenticated"),
        404: problemResponse("Not found"),
      },
    }),
    async (c) =>
      c.json(await listActivityMembers(c.env, actorOf(c).id, c.req.valid("param").id), 200),
  );

  app.openapi(
    createRoute({
      method: "patch",
      path: "/v1/activities/{id}",
      middleware: [requireAuth(mode)],
      request: {
        params: IdParamsSchema,
        body: { content: { "application/json": { schema: PatchActivityBodySchema } } },
      },
      responses: {
        200: jsonResponse(ActivityDetailSchema, "Updated activity"),
        409: problemResponse("Conflict"),
      },
    }),
    async (c) => {
      const body = c.req.valid("json");
      return c.json(await editActivity(c.env, actorOf(c).id, c.req.valid("param").id, body), 200);
    },
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/v1/activities/{id}/join",
      middleware: [requireAuth(mode)],
      request: {
        params: IdParamsSchema,
        body: { content: { "application/json": { schema: PlanRevisionBodySchema } } },
      },
      responses: {
        200: jsonResponse(ActivityDetailSchema, "Already a member"),
        201: jsonResponse(ActivityDetailSchema, "Joined"),
        409: problemResponse("Conflict"),
      },
    }),
    async (c) => {
      const result = await joinActivity(
        c.env,
        actorOf(c).id,
        c.req.valid("param").id,
        c.req.valid("json").plan_revision,
      );
      return c.json(result.detail, result.status);
    },
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/v1/activities/{id}/leave",
      middleware: [requireAuth(mode)],
      request: {
        params: IdParamsSchema,
        body: {
          content: { "application/json": { schema: EmptyBodySchema.optional() } },
          required: false,
        },
      },
      responses: {
        200: jsonResponse(ActivityDetailSchema, "Left or already not a member"),
        409: problemResponse("Conflict"),
      },
    }),
    async (c) => c.json(await leaveActivity(c.env, actorOf(c).id, c.req.valid("param").id), 200),
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/v1/activities/{id}/confirm",
      middleware: [requireAuth(mode)],
      request: {
        params: IdParamsSchema,
        body: { content: { "application/json": { schema: PlanRevisionBodySchema } } },
      },
      responses: {
        200: jsonResponse(ActivityDetailSchema, "Confirmed or already confirmed"),
        409: problemResponse("Conflict"),
      },
    }),
    async (c) => {
      return c.json(
        await confirmActivity(
          c.env,
          actorOf(c).id,
          c.req.valid("param").id,
          c.req.valid("json").plan_revision,
        ),
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/v1/activities/{id}/cancel",
      middleware: [requireAuth(mode)],
      request: {
        params: IdParamsSchema,
        body: {
          content: { "application/json": { schema: EmptyBodySchema.optional() } },
          required: false,
        },
      },
      responses: {
        200: jsonResponse(ActivityDetailSchema, "Cancelled or already cancelled"),
        409: problemResponse("Conflict"),
      },
    }),
    async (c) => c.json(await cancelActivity(c.env, actorOf(c).id, c.req.valid("param").id), 200),
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/v1/activities/{id}/members/{user_id}/remove",
      middleware: [requireAuth(mode)],
      request: {
        params: MemberParamsSchema,
        body: {
          content: { "application/json": { schema: EmptyBodySchema.optional() } },
          required: false,
        },
      },
      responses: {
        200: jsonResponse(RemoveMemberResultSchema, "Member removed"),
        401: problemResponse("Unauthenticated"),
        403: problemResponse("Forbidden"),
        404: problemResponse("Not found"),
        409: problemResponse("Conflict"),
      },
    }),
    async (c) => {
      const params = c.req.valid("param");
      return c.json(
        await removeActivityMember(c.env, actorOf(c).id, params.id, params.user_id),
        200,
      );
    },
  );

  // -------------------------------------------------------------------------
  // Messaging (conversations, messages, announcements, blocks, reports)
  // -------------------------------------------------------------------------
  app.openapi(
    createRoute({
      method: "get",
      path: "/v1/conversations",
      middleware: [requireAuth(mode)],
      request: { query: ConversationListQuerySchema },
      responses: {
        200: jsonResponse(ConversationListResponseSchema, "Visible conversations"),
        400: problemResponse("Validation failed"),
        401: problemResponse("Unauthenticated"),
      },
    }),
    async (c) => {
      const query = c.req.valid("query");
      return c.json(
        await listConversations(c.env, actorOf(c).id, {
          limit: query.limit,
          cursor: query.cursor || null,
          updatedSince: query.updated_since ?? null,
        }),
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: "get",
      path: "/v1/conversations/{id}",
      middleware: [requireAuth(mode)],
      request: { params: IdParamsSchema },
      responses: {
        200: jsonResponse(ConversationSchema, "Conversation detail"),
        401: problemResponse("Unauthenticated"),
        404: problemResponse("Not found"),
      },
    }),
    async (c) => c.json(await getConversation(c.env, actorOf(c).id, c.req.valid("param").id), 200),
  );

  app.openapi(
    createRoute({
      method: "put",
      path: "/v1/conversations/{id}/announcement",
      middleware: [requireAuth(mode)],
      request: {
        params: IdParamsSchema,
        body: { content: { "application/json": { schema: UpdateAnnouncementBodySchema } } },
      },
      responses: {
        200: jsonResponse(ConversationSchema, "Latest conversation"),
        400: problemResponse("Validation failed"),
        401: problemResponse("Unauthenticated"),
        403: problemResponse("Forbidden"),
        404: problemResponse("Not found"),
        409: problemResponse("Conflict"),
      },
    }),
    async (c) =>
      c.json(
        await updateAnnouncement(
          c.env,
          actorOf(c).id,
          c.req.valid("param").id,
          c.req.valid("json"),
        ),
        200,
      ),
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/v1/conversations/{id}/read",
      middleware: [requireAuth(mode)],
      request: {
        params: IdParamsSchema,
        body: { content: { "application/json": { schema: MarkReadBodySchema } } },
      },
      responses: {
        200: jsonResponse(ReadStateSchema, "Updated read state"),
        400: problemResponse("Validation failed"),
        401: problemResponse("Unauthenticated"),
        404: problemResponse("Not found"),
        409: problemResponse("Conflict"),
      },
    }),
    async (c) =>
      c.json(
        await markConversationRead(
          c.env,
          actorOf(c).id,
          c.req.valid("param").id,
          c.req.valid("json"),
        ),
        200,
      ),
  );

  app.openapi(
    createRoute({
      method: "get",
      path: "/v1/conversations/{id}/messages",
      middleware: [requireAuth(mode)],
      request: { params: IdParamsSchema, query: ConversationMessagesQuerySchema },
      responses: {
        200: jsonResponse(
          z.object({ items: z.array(MessageSchema), next_cursor: z.string().nullable() }),
          "Messages in ascending id order",
        ),
        400: problemResponse("Validation failed"),
        401: problemResponse("Unauthenticated"),
        404: problemResponse("Not found"),
      },
    }),
    async (c) => {
      const query = c.req.valid("query");
      return c.json(
        await listMessages(c.env, actorOf(c).id, c.req.valid("param").id, {
          limit: query.limit,
          before: query.before,
          after: query.after,
        }),
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/v1/conversations/{id}/messages",
      middleware: [requireAuth(mode)],
      request: {
        params: IdParamsSchema,
        body: { content: { "application/json": { schema: PostMessageBodySchema } } },
      },
      responses: {
        200: jsonResponse(MessageSchema, "Replayed message"),
        201: jsonResponse(MessageSchema, "Created message"),
        400: problemResponse("Validation failed"),
        401: problemResponse("Unauthenticated"),
        403: problemResponse("Forbidden or blocked"),
        404: problemResponse("Not found"),
        409: problemResponse("Conflict"),
      },
    }),
    async (c) => {
      const result = await sendMessage(
        c.env,
        actorOf(c).id,
        c.req.valid("param").id,
        c.req.valid("json"),
      );
      return c.json(result.message, result.status);
    },
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/v1/activities/{id}/ask-host",
      middleware: [requireAuth(mode)],
      request: {
        params: IdParamsSchema,
        body: { content: { "application/json": { schema: AskHostBodySchema } } },
      },
      responses: {
        200: jsonResponse(AskHostResultSchema, "Replayed first question"),
        201: jsonResponse(AskHostResultSchema, "Created direct message"),
        400: problemResponse("Validation failed"),
        401: problemResponse("Unauthenticated"),
        403: problemResponse("Blocked"),
        404: problemResponse("Activity or host unavailable"),
        409: problemResponse("Conflict"),
        429: problemResponse("Rate limited"),
      },
    }),
    async (c) => {
      const result = await askHost(
        c.env,
        actorOf(c).id,
        c.req.valid("param").id,
        c.req.valid("json"),
      );
      return c.json(
        { conversation_id: result.conversation_id, message: result.message },
        result.status,
      );
    },
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/v1/messages/{id}/report",
      middleware: [requireAuth(mode)],
      request: {
        params: IdParamsSchema,
        body: { content: { "application/json": { schema: ReportMessageBodySchema } } },
      },
      responses: {
        200: jsonResponse(MessageReportResultSchema, "Existing report"),
        201: jsonResponse(MessageReportResultSchema, "Report created"),
        400: problemResponse("Validation failed"),
        401: problemResponse("Unauthenticated"),
        404: problemResponse("Message not readable"),
      },
    }),
    async (c) => {
      const result = await reportMessage(
        c.env,
        actorOf(c).id,
        c.req.valid("param").id,
        c.req.valid("json"),
      );
      return c.json(result.report, result.status);
    },
  );

  // -------------------------------------------------------------------------
  // Formal notices
  // -------------------------------------------------------------------------
  app.openapi(
    createRoute({
      method: "get",
      path: "/v1/notices",
      middleware: [requireAuth(mode)],
      request: { query: NoticeListQuerySchema },
      responses: {
        200: jsonResponse(
          z.object({
            items: z.array(NoticeSchema),
            next_cursor: z.string().nullable(),
            unread_count: z.number().int(),
          }),
          "Notices for the current user",
        ),
        400: problemResponse("Validation failed"),
        401: problemResponse("Unauthenticated"),
      },
    }),
    async (c) => {
      const query = c.req.valid("query");
      return c.json(
        await listNotices(c.env, actorOf(c).id, {
          limit: query.limit,
          cursor: query.cursor || null,
        }),
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/v1/notices/read-all",
      middleware: [requireAuth(mode)],
      responses: {
        200: jsonResponse(NoticeReadAllResultSchema, "Updated unread notices"),
        401: problemResponse("Unauthenticated"),
      },
    }),
    async (c) => c.json(await markAllNoticesRead(c.env, actorOf(c).id), 200),
  );

  app.openapi(
    createRoute({
      method: "get",
      path: "/v1/notices/{id}",
      middleware: [requireAuth(mode)],
      request: { params: IdParamsSchema },
      responses: {
        200: jsonResponse(NoticeSchema, "Notice detail"),
        401: problemResponse("Unauthenticated"),
        404: problemResponse("Not found"),
      },
    }),
    async (c) => c.json(await getNotice(c.env, actorOf(c).id, c.req.valid("param").id), 200),
  );

  app.openapi(
    createRoute({
      method: "post",
      path: "/v1/notices/{id}/read",
      middleware: [requireAuth(mode)],
      request: { params: IdParamsSchema },
      responses: {
        200: jsonResponse(NoticeReadResultSchema, "Updated read state"),
        401: problemResponse("Unauthenticated"),
        404: problemResponse("Not found"),
      },
    }),
    async (c) => c.json(await markNoticeRead(c.env, actorOf(c).id, c.req.valid("param").id), 200),
  );

  return app;
}

/** Shared OpenAPI 3.1 metadata used by export/check scripts and tests. */
export const OPENAPI_CONFIG = {
  openapi: "3.1.0",
  info: {
    title: "GoMate API",
    version: "0.1.0-phase0",
    description: "Phase 1 contract implementation — Phase 0 verified subset.",
  },
  servers: [{ url: "https://api.gomate.local", description: "API origin (bearer)" }],
} as const;
