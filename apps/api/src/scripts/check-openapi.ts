import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildOpenApiDocument } from "./openapi-document";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const target = resolve(repoRoot, "packages/api-client/contract/openapi.json");
const generated = buildOpenApiDocument();
let committed = "";
try {
  committed = readFileSync(target, "utf8");
} catch {
  process.stderr.write(
    `OpenAPI snapshot missing at ${target}. Run: pnpm --filter @gomate/api openapi:export\n`,
  );
  process.exit(1);
}
if (committed !== generated) {
  process.stderr.write(
    "OpenAPI snapshot drifted from apps/api routes. Run: pnpm --filter @gomate/api openapi:export\n",
  );
  process.exit(1);
}
process.stdout.write("OpenAPI snapshot matches apps/api routes.\n");
