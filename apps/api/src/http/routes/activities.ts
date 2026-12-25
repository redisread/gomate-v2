import { createRoute, z } from "@hono/zod-openapi";
import {
  cancelActivity,
  confirmActivity,
  editActivity,
  getActivityDetail,
  joinActivity,
  leaveActivity,
  listActivityMembers,
  listPublicActivities,
  publishActivity,
  removeActivityMember,
} from "../../modules/activities";
import {
  actorOf,
  jsonResponse,
  optionalAuth,
  problemResponse,
  requireAuth,
} from "../route-context";
import type { AppDeps, EntryMode, RouteApp } from "../route-context";
import {
  ActivityDetailSchema,
  ActivityMemberSchema,
  ActivityPublicSchema,
  EmptyBodySchema,
  IdParamsSchema,
  ListActivitiesQuerySchema,
  MemberParamsSchema,
  PatchActivityBodySchema,
  PlanRevisionBodySchema,
  PublishActivityBodySchema,
  RemoveMemberResultSchema,
} from "../schemas";

export function registerActivityRoutes(app: RouteApp, mode: EntryMode, _deps: AppDeps): void {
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
}
