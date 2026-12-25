import { createRoute, z } from "@hono/zod-openapi";
import {
  askHost,
  getConversation,
  listConversations,
  listMessages,
  markConversationRead,
  sendMessage,
  updateAnnouncement,
} from "../../modules/messaging";
import { reportMessage } from "../../modules/blocks-reports";
import { actorOf, jsonResponse, problemResponse, requireAuth } from "../route-context";
import type { AppDeps, EntryMode, RouteApp } from "../route-context";
import {
  AskHostBodySchema,
  AskHostResultSchema,
  ConversationListQuerySchema,
  ConversationListResponseSchema,
  ConversationMessagesQuerySchema,
  ConversationSchema,
  IdParamsSchema,
  MarkReadBodySchema,
  MessageReportResultSchema,
  MessageSchema,
  PostMessageBodySchema,
  ReadStateSchema,
  ReportMessageBodySchema,
  UpdateAnnouncementBodySchema,
} from "../schemas";

export function registerMessagingRoutes(app: RouteApp, mode: EntryMode, _deps: AppDeps): void {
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
}
