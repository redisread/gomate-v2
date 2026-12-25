import { createRoute, z } from "@hono/zod-openapi";
import { createAuth } from "../../auth";
import {
  AVATAR_CONTENT_TYPE,
  AVATAR_MAX_BYTES,
  MULTIPART_OVERHEAD_BYTES,
  deleteAvatarMediaPath,
  generatedAvatarPath,
  getAvatarMedia,
  normalizeAvatarImageType,
  putAvatarMedia,
  sniffImageType,
  stripImageMetadata,
} from "../../modules/avatar-media";
import { listMyActivities } from "../../modules/activities";
import { createBlock, listBlocks, removeBlock } from "../../modules/blocks-reports";
import { getUnread, meDto, patchMe, setAvatarImage } from "../../modules/identity";
import { consumeThrottle, THROTTLE_POLICIES } from "../../throttle";
import { ApiError } from "../problem";
import { actorOf, jsonResponse, problemResponse, requireAuth } from "../route-context";
import type { AppDeps, EntryMode, RouteApp } from "../route-context";
import {
  ActivityDetailSchema,
  BlockedUserSchema,
  CreateBlockBodySchema,
  GenerateAvatarBodySchema,
  MediaAvatarParamsSchema,
  MeSchema,
  MyActivitiesQuerySchema,
  PatchMeBodySchema,
  UnreadTotalsSchema,
} from "../schemas";

export function registerMeRoutes(app: RouteApp, mode: EntryMode, deps: AppDeps): void {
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
      await setAvatarImage(c.env, actor.id, stored.path);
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
      await setAvatarImage(c.env, actor.id, path);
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
        await setAvatarImage(c.env, actor.id, null);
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
}
