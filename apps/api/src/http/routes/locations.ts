import { createRoute, z } from "@hono/zod-openapi";
import { getPublicLocation, listPublicLocations } from "../../modules/locations";
import { jsonResponse, problemResponse } from "../route-context";
import type { AppDeps, EntryMode, RouteApp } from "../route-context";
import { IdParamsSchema, ListLocationsQuerySchema, LocationPublicSchema } from "../schemas";

export function registerLocationRoutes(app: RouteApp, _mode: EntryMode, _deps: AppDeps): void {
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
}
