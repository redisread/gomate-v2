/** Generates `src/generated.ts` from the committed OpenAPI snapshot, or checks it for drift. */

import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import openapiTS, { astToString } from "openapi-typescript";

const packageRoot = new URL("../", import.meta.url);
const schemaPath = fileURLToPath(new URL("contract/openapi.json", packageRoot));
export const generatedPath = fileURLToPath(new URL("src/generated.ts", packageRoot));

const HEADER = [
  "/**",
  " * Generated from `contract/openapi.json` by `scripts/generated-types.mjs`.",
  " * Do not edit by hand; run `pnpm --filter @gomate/api-client generate:types`.",
  " */",
  "",
  "",
].join("\n");

/** Renders the generated types file deterministically (LF, one trailing newline). */
export async function renderGeneratedTypes() {
  const schema = JSON.parse(await readFile(schemaPath, "utf8"));
  const ast = await openapiTS(schema);
  const body = astToString(ast).replace(/\r\n/g, "\n").trimEnd();
  return `${HEADER}${body}\n`;
}

const isMain = process.argv[1] === fileURLToPath(import.meta.url);

if (isMain && process.argv.includes("--check")) {
  const expected = await renderGeneratedTypes();
  const actual = await readFile(generatedPath, "utf8");
  if (actual !== expected) {
    console.error(
      "src/generated.ts is out of date with contract/openapi.json; run `pnpm --filter @gomate/api-client generate:types` and commit the result.",
    );
    process.exit(1);
  }
  console.log("src/generated.ts matches contract/openapi.json");
} else if (isMain) {
  const output = await renderGeneratedTypes();
  await writeFile(generatedPath, output, "utf8");
  console.log(`Wrote ${generatedPath}`);
}
