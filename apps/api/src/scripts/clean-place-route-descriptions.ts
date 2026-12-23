/**
 * Remove route information from the Shenzhen catalog place descriptions in
 * an existing D1 database.
 *
 * Usage (from the repo root):
 *   pnpm --filter @gomate/api run clean:place-descriptions -- --local
 *   pnpm --filter @gomate/api run clean:place-descriptions -- --remote --env preview
 *   pnpm --filter @gomate/api run clean:place-descriptions -- --remote --env production --yes-production
 *
 * The legacy import is `INSERT OR IGNORE`, so rows imported before the route
 * text was removed from `shenzhen-legacy-data.ts` keep the old descriptions.
 * This script rewrites those rows to the current source descriptions. Each
 * UPDATE targets one known imported location id and is skipped when the
 * description already matches, so running it again changes nothing.
 *
 * Production is refused unless `--remote --env production --yes-production`
 * is passed explicitly. `updated_at` is left untouched so the legacy import
 * verification keeps passing.
 *
 * If the shell has CLOUDFLARE_API_TOKEN without the needed scope, run with
 * `env -u CLOUDFLARE_API_TOKEN` to use the local wrangler login.
 */
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { resolveShenzhenLegacyImportTarget } from "./import-shenzhen-legacy";
import { IMPORTED_LOCATIONS } from "./shenzhen-legacy-mapping";

const apiDir = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

/**
 * Legacy ids whose descriptions lost route details (route paragraphs or
 * inline route names/distances). 梧桐山 uses its merged target id.
 */
export const ROUTE_CLEANED_LOCATION_IDS: readonly string[] = [
  "-4SWWa9JWDhvNeqQU8_0d",
  "4KT7wxG41Lf1KJMcYbf_j",
  "ALARwo1GBuwF-SuRV0mxJ",
  "bbv3epGZWsZvHXCdN22Sx",
  "FKIOkqhS1UAP0tpE7ddW1",
  "location-shenzhen-wutongshan",
  "hgIQruWnKPMJN-kq0YMGF",
  "MCpSM2OFiwnD17em5Oxvg",
  "MMET9RdCtlXHRmfKmzLkM",
  "PLBLsohhxp0ZVnx6rIRpw",
  "TCx0S_SREyl-wARMAlvhr",
  "VG_eTzdrxfy6o9vWQsMtI",
];

export interface PlaceDescriptionUpdate {
  readonly id: string;
  readonly description: string;
}

/** The cleaned descriptions, exactly as the source snapshot imports them. */
export const PLACE_DESCRIPTION_UPDATES: readonly PlaceDescriptionUpdate[] =
  ROUTE_CLEANED_LOCATION_IDS.map((id) => {
    const location = IMPORTED_LOCATIONS.find((item) => item.id === id);
    if (!location) throw new Error(`Unknown imported location id: ${id}`);
    return { id, description: location.description };
  });

function sqlString(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

/** Idempotent UPDATE statements; shared by the CLI and its tests. */
export function buildPlaceDescriptionCleanupStatements(): string[] {
  return PLACE_DESCRIPTION_UPDATES.map(
    ({ id, description }) =>
      `UPDATE location SET description = ${sqlString(description)} WHERE id = ${sqlString(id)} AND description <> ${sqlString(description)}`,
  );
}

interface Options {
  target?: "local" | "remote";
  env?: string;
  config: string;
  yesProduction: boolean;
}

function usage(): never {
  process.stderr.write(
    [
      "Usage: pnpm --filter @gomate/api run clean:place-descriptions -- (--local | --remote [--env preview|production]) [options]",
      "",
      "  --local             Run against the local D1 state.",
      "  --remote            Run against a remote D1 database (default env: preview).",
      "  --env <name>        Wrangler environment for --remote: preview (default) or production.",
      "  --yes-production    Required together with --remote --env production.",
      "  --config <path>     Wrangler config path relative to apps/api (default: wrangler.jsonc).",
      "",
      "Production is refused unless --remote --env production --yes-production is passed.",
      "",
    ].join("\n"),
  );
  process.exit(2);
}

function parseArgs(argv: string[]): Options {
  const options: Options = { config: "wrangler.jsonc", yesProduction: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    const value = (name: string): string => {
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        process.stderr.write(`Missing value for ${name}\n`);
        usage();
      }
      i += 1;
      return next;
    };
    switch (arg) {
      case "--":
        // pnpm forwards the separator literally; ignore it.
        break;
      case "--help":
      case "-h":
        usage();
        break;
      case "--local":
        if (options.target === "remote") usage();
        options.target = "local";
        break;
      case "--remote":
        if (options.target === "local") usage();
        options.target = "remote";
        break;
      case "--env":
        options.env = value("--env");
        break;
      case "--config":
        options.config = value("--config");
        break;
      case "--yes-production":
        options.yesProduction = true;
        break;
      default:
        process.stderr.write(`Unknown argument: ${arg}\n`);
        usage();
    }
  }
  if (!options.target) usage();
  if (options.target === "local" && options.env !== undefined) usage();
  return options;
}

function wranglerSql(sql: string, options: Options, envArgs: string[]): Record<string, unknown>[] {
  const args = [
    "exec",
    "wrangler",
    "d1",
    "execute",
    "DB",
    options.target === "remote" ? "--remote" : "--local",
    ...envArgs,
    "--config",
    options.config,
    "--json",
    "--command",
    sql,
  ];
  const result = spawnSync("pnpm", args, {
    cwd: apiDir,
    encoding: "utf8",
    env: process.env,
  });
  if (result.error) {
    process.stderr.write(`Failed to run wrangler: ${result.error.message}\n`);
    process.exit(1);
  }
  if (result.status !== 0) {
    process.stderr.write(result.stderr || result.stdout || "wrangler d1 execute failed\n");
    process.exit(1);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(result.stdout);
  } catch {
    process.stderr.write(`Unexpected wrangler output:\n${result.stdout}\n`);
    process.exit(1);
  }
  const sets = Array.isArray(parsed) ? parsed : [parsed];
  const first = sets[0] as { results?: Record<string, unknown>[] } | undefined;
  if (!first || !Array.isArray(first.results)) {
    process.stderr.write(`Unexpected wrangler result:\n${result.stdout}\n`);
    process.exit(1);
  }
  return first.results;
}

function pendingUpdateIds(options: Options, envArgs: string[]): string[] {
  const ids = PLACE_DESCRIPTION_UPDATES.map((update) => sqlString(update.id)).join(", ");
  const rows = wranglerSql(
    `SELECT id, description FROM location WHERE id IN (${ids})`,
    options,
    envArgs,
  );
  const byId = new Map(rows.map((row) => [String(row["id"]), String(row["description"])]));
  return PLACE_DESCRIPTION_UPDATES.filter(
    (update) => byId.get(update.id) !== update.description,
  ).map((update) => update.id);
}

function main(): void {
  const options = parseArgs(process.argv.slice(2));
  const plan = resolveShenzhenLegacyImportTarget(options);
  if (plan.kind === "refused") {
    process.stderr.write(`${plan.message}\n`);
    process.exit(2);
  }
  const envArgs = plan.envArgs;
  const label = plan.label;

  const before = pendingUpdateIds(options, envArgs);
  if (before.length > 0) {
    for (const statement of buildPlaceDescriptionCleanupStatements()) {
      wranglerSql(statement, options, envArgs);
    }
  }
  const after = pendingUpdateIds(options, envArgs);
  if (after.length > 0) {
    process.stderr.write(
      `Place description cleanup failed in ${label}; still outdated: ${after.join(", ")}\n`,
    );
    process.exit(1);
  }
  process.stdout.write(
    `Place descriptions cleaned in ${label}: ${before.length} updated, ` +
      `${PLACE_DESCRIPTION_UPDATES.length - before.length} already clean ` +
      `(${PLACE_DESCRIPTION_UPDATES.length} checked).\n`,
  );
}

const invokedPath = process.argv[1];
if (invokedPath && resolve(invokedPath) === fileURLToPath(import.meta.url)) {
  main();
}
