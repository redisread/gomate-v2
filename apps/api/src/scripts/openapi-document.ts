import { createApp, OPENAPI_CONFIG } from "../http/app";
import { STATIC_AUTH_PATHS, STATIC_AUTH_SCHEMAS } from "../http/openapi-auth";

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) sorted[key] = canonicalize(record[key]);
    return sorted;
  }
  return value;
}

export function buildOpenApiDocument() {
  const app = createApp("public");
  const document = app.getOpenAPI31Document({
    openapi: OPENAPI_CONFIG.openapi,
    info: OPENAPI_CONFIG.info,
    servers: [...OPENAPI_CONFIG.servers],
  }) as unknown as {
    paths: Record<string, unknown>;
    components?: { schemas?: Record<string, unknown> } & Record<string, unknown>;
  };
  // Auth routes are handled by Better Auth / oauth-provider outside the
  // zod-openapi table, so their path entries are merged in statically.
  const merged = {
    ...document,
    paths: { ...STATIC_AUTH_PATHS, ...document.paths },
    components: {
      ...document.components,
      schemas: { ...STATIC_AUTH_SCHEMAS, ...document.components?.schemas },
    },
  };
  return `${JSON.stringify(canonicalize(merged), null, 2)}\n`;
}
