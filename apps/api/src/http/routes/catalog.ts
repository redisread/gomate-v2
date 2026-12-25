import { createRoute, z } from "@hono/zod-openapi";
import { listCities, listTags } from "../../modules/catalog";
import { jsonResponse } from "../route-context";
import type { AppDeps, EntryMode, RouteApp } from "../route-context";
import { CitySchema, TagSchema } from "../schemas";

export function registerCatalogRoutes(app: RouteApp, _mode: EntryMode, _deps: AppDeps): void {
  app.openapi(
    createRoute({
      method: "get",
      path: "/v1/cities",
      responses: {
        200: jsonResponse(z.object({ items: z.array(CitySchema) }), "Open cities"),
      },
    }),
    async (c) => c.json(await listCities(c.env), 200),
  );

  app.openapi(
    createRoute({
      method: "get",
      path: "/v1/tags",
      responses: {
        200: jsonResponse(z.object({ items: z.array(TagSchema) }), "Tag vocabulary"),
      },
    }),
    async (c) => c.json(await listTags(c.env), 200),
  );
}
