/**
 * Correct the 18 imported Shenzhen location coordinates in a D1 database.
 *
 * Usage:
 *   pnpm --filter @gomate/api run locations:sync-coordinates -- --local --dry-run
 *   pnpm --filter @gomate/api run locations:sync-coordinates -- --remote --env preview
 *   pnpm --filter @gomate/api run locations:sync-coordinates -- --remote --env production --yes-production
 *
 * The production target is intentionally explicit and is never written by this
 * task. Run the production form only after a separately authorized handoff.
 */
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildCoordinateBatchUpdateSql,
  buildCoordinateSelectSql,
  coordinateDistanceMeters,
  planCoordinateUpdates,
  SHENZHEN_LOCATION_COORDINATES,
  TEXT_ONLY_LOCATION_NAME,
  type CoordinateRow,
} from "./shenzhen-location-coordinates";

const apiDir = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

interface Options {
  target?: "local" | "remote";
  env?: string;
  config: string;
  dryRun: boolean;
  yesProduction: boolean;
}

export type CoordinateSyncTarget =
  | { kind: "ok"; remote: boolean; env: string | undefined; envArgs: string[]; label: string }
  | { kind: "refused"; message: string };

export function resolveCoordinateSyncTarget(input: {
  target?: "local" | "remote";
  env?: string;
  yesProduction?: boolean;
}): CoordinateSyncTarget {
  if (input.target === undefined) {
    return { kind: "refused", message: "Choose exactly one target: --local or --remote." };
  }
  if (input.target === "local") {
    if (input.env !== undefined) {
      return {
        kind: "refused",
        message: `Refusing --env ${input.env} with --local: only --remote accepts --env.`,
      };
    }
    return { kind: "ok", remote: false, env: undefined, envArgs: [], label: "local D1" };
  }
  const env = input.env ?? "preview";
  if (env === "preview") {
    return {
      kind: "ok",
      remote: true,
      env,
      envArgs: ["--env", env],
      label: "preview D1 (gomate-v2-db-preview)",
    };
  }
  if (env === "production") {
    if (!input.yesProduction) {
      return {
        kind: "refused",
        message: "Refusing --remote --env production without --yes-production.",
      };
    }
    return {
      kind: "ok",
      remote: true,
      env,
      envArgs: [],
      label: "production D1 (gomate-v2-db)",
    };
  }
  return {
    kind: "refused",
    message: `Refusing --env ${env}: only preview and production are allowed.`,
  };
}

function usage(): never {
  process.stderr.write(
    [
      "Usage: pnpm --filter @gomate/api run locations:sync-coordinates -- (--local | --remote [--env preview|production]) [options]",
      "",
      "  --local             Run against the local D1 state.",
      "  --remote            Run against a remote D1 database (default env: preview).",
      "  --env <name>        Wrangler environment for --remote: preview or production.",
      "  --dry-run           Read and print the plan without executing UPDATE statements.",
      "  --yes-production    Required together with --remote --env production.",
      "  --config <path>     Wrangler config path relative to apps/api (default: wrangler.jsonc).",
      "",
      "The script updates only the 18 fixed IDs in shenzhen-location-coordinates.ts.",
      "",
    ].join("\n"),
  );
  process.exit(2);
}

function parseArgs(argv: string[]): Options {
  const options: Options = { config: "wrangler.jsonc", dryRun: false, yesProduction: false };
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
      case "--dry-run":
        options.dryRun = true;
        break;
      case "--yes-production":
        options.yesProduction = true;
        break;
      default:
        process.stderr.write(`Unknown argument: ${arg}\n`);
        usage();
    }
  }
  return options;
}

function executeSql(
  sql: string,
  options: Options,
  target: Extract<CoordinateSyncTarget, { kind: "ok" }>,
): Record<string, unknown>[] {
  const args = [
    "exec",
    "wrangler",
    "d1",
    "execute",
    "DB",
    target.remote ? "--remote" : "--local",
    ...target.envArgs,
    "--config",
    options.config,
    "--json",
    "--command",
    sql,
  ];
  const result = spawnSync("pnpm", args, { cwd: apiDir, encoding: "utf8", env: process.env });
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
  const first = Array.isArray(parsed) ? parsed[0] : parsed;
  if (
    !first ||
    typeof first !== "object" ||
    !Array.isArray((first as { results?: unknown }).results)
  ) {
    process.stderr.write(`Unexpected wrangler result:\n${result.stdout}\n`);
    process.exit(1);
  }
  return (first as { results: Record<string, unknown>[] }).results;
}

export function runCoordinateSync(argv = process.argv.slice(2)): void {
  const options = parseArgs(argv);
  const target = resolveCoordinateSyncTarget(options);
  if (target.kind === "refused") {
    process.stderr.write(`${target.message}\n`);
    usage();
  }

  const rows = executeSql(
    buildCoordinateSelectSql(),
    options,
    target,
  ) as unknown as CoordinateRow[];
  const plans = planCoordinateUpdates(rows);
  const updates = plans.filter((plan) => plan.action === "update");
  process.stdout.write(`Target: ${target.label}\n`);
  process.stdout.write(
    `Verified ${plans.length} fixed locations; ${updates.length} need correction.\n`,
  );
  for (const plan of plans) {
    const { fix } = plan;
    process.stdout.write(
      `${plan.action === "update" ? "UPDATE" : "UNCHANGED"} ${fix.name}: ` +
        `${fix.previousLatitude},${fix.previousLongitude} -> ${fix.latitude},${fix.longitude} ` +
        `Δ${Math.round(coordinateDistanceMeters(fix, fix))}m ` +
        `(${fix.sourceUrl})${fix.sourceNote ? ` — ${fix.sourceNote}` : ""}\n`,
    );
  }
  process.stdout.write(
    `Excluded by design: ${TEXT_ONLY_LOCATION_NAME} (coordinates remain NULL).\n`,
  );

  if (options.dryRun || updates.length === 0) {
    process.stdout.write(
      options.dryRun
        ? "Dry run: no UPDATE statements executed.\n"
        : "Already synchronized; no UPDATE statements executed.\n",
    );
    return;
  }

  executeSql(buildCoordinateBatchUpdateSql(updates.map(({ fix }) => fix)), options, target);
  const verified = executeSql(
    buildCoordinateSelectSql(),
    options,
    target,
  ) as unknown as CoordinateRow[];
  const after = planCoordinateUpdates(verified);
  if (after.some((plan) => plan.action !== "unchanged")) {
    process.stderr.write(
      "Coordinate update verification failed: corrected values were not persisted.\n",
    );
    process.exit(1);
  }
  process.stdout.write(
    `Verified ${SHENZHEN_LOCATION_COORDINATES.length} corrected coordinates after UPDATE.\n`,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) runCoordinateSync();
