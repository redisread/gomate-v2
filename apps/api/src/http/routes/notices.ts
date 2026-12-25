import { createRoute, z } from "@hono/zod-openapi";
import { getNotice, listNotices, markAllNoticesRead, markNoticeRead } from "../../modules/notices";
import { actorOf, jsonResponse, problemResponse, requireAuth } from "../route-context";
import type { AppDeps, EntryMode, RouteApp } from "../route-context";
import {
  IdParamsSchema,
  NoticeListQuerySchema,
  NoticeReadAllResultSchema,
  NoticeReadResultSchema,
  NoticeSchema,
} from "../schemas";

export function registerNoticeRoutes(app: RouteApp, mode: EntryMode, _deps: AppDeps): void {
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
}
