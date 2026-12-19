import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildOpenApiDocument } from "./openapi-document";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const target = resolve(repoRoot, "packages/api-client/contract/openapi.json");
mkdirSync(dirname(target), { recursive: true });
writeFileSync(target, buildOpenApiDocument(), "utf8");
process.stdout.write(`Wrote ${target}\n`);
