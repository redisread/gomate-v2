import { createApp, OPENAPI_CONFIG } from "../http/app";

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
  });
  return `${JSON.stringify(canonicalize(document), null, 2)}\n`;
}
