/**
 * Import the legacy GoMate Shenzhen public catalog into a D1 database.
 *
 * Usage (from the repo root):
 *   pnpm --filter @gomate/api run import:shenzhen-legacy -- --local
 *   pnpm --filter @gomate/api run import:shenzhen-legacy -- --remote --env preview
 *   pnpm --filter @gomate/api run import:shenzhen-legacy -- --remote --env production --yes-production
 *
 * Scope (read-only snapshot in shenzhen-legacy-data.ts):
 *   region: verify the seeded Shenzhen city (never re-inserted)
 *   location: 16 legacy Shenzhen rows, with duplicate 梧桐山 merged to 15
 *   tag + location_tag: 14 tags used by Shenzhen, 46 links after merge
 *   activity: 5 legacy teams mapped to activities under a synthetic host
 *
 * No legacy users, sessions, messages, registrations or memberships are
 * imported. The synthetic host has no accounts/password/session credentials.
 * Every insert is INSERT OR IGNORE and every expected row is read back and
 * checked; a conflicting existing row fails the run instead of being
 * overwritten. Production is refused unless `--remote --env production
 * --yes-production` is passed explicitly.
 *
 * If the shell has CLOUDFLARE_API_TOKEN without the needed scope, run with
 * `env -u CLOUDFLARE_API_TOKEN` to use the local wrangler login.
 */
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  IMPORTED_ACTIVITIES,
  IMPORTED_LOCATIONS,
  IMPORTED_LOCATION_TAGS,
  IMPORTED_TAGS,
  LEGACY_IMPORT_HOST,
  LEGACY_LOCATION_MERGE_MAP,
  SHENZHEN_LEGACY_EXPECTED_COUNTS,
  TARGET_SHENZHEN_REGION_ID,
  type ImportedActivity,
  type ImportedLocation,
} from "./shenzhen-legacy-mapping";

const apiDir = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

const REMOVED_LOCATION_IDS = Object.keys(LEGACY_LOCATION_MERGE_MAP);
const IMPORTED_LOCATION_IDS = IMPORTED_LOCATIONS.map((location) => location.id);
const IMPORTED_TAG_IDS = IMPORTED_TAGS.map((tag) => tag.id);
const IMPORTED_ACTIVITY_IDS = IMPORTED_ACTIVITIES.map((activity) => activity.id);

export function sqlString(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

function sqlValue(value: string | number | null): string {
  if (value === null) return "NULL";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error(`Non-finite SQL number: ${value}`);
    return String(value);
  }
  return sqlString(value);
}

function sqlJson(value: unknown): string {
  return sqlString(JSON.stringify(value));
}

function sqlStringList(values: readonly string[]): string {
  return values.map((value) => sqlString(value)).join(", ");
}

/** Idempotent INSERT statements; shared by the CLI and its tests. */
export function buildShenzhenLegacyImportStatements(): string[] {
  const statements: string[] = [];

  statements.push(
    `INSERT OR IGNORE INTO users (id, name, nickname, email, email_verified, role, status, extra, created_at, updated_at) VALUES (${sqlValue(LEGACY_IMPORT_HOST.id)}, ${sqlValue(LEGACY_IMPORT_HOST.name)}, ${sqlValue(LEGACY_IMPORT_HOST.nickname)}, ${sqlValue(LEGACY_IMPORT_HOST.email)}, 0, 'user', 'active', '{}', CAST(unixepoch() * 1000 AS INTEGER), CAST(unixepoch() * 1000 AS INTEGER))`,
  );

  for (const location of IMPORTED_LOCATIONS) {
    statements.push(
      `INSERT OR IGNORE INTO location (id, region_id, name, description, address, latitude, longitude, suitable_activity_types, images, status, first_published_at, created_by, created_at, updated_at) VALUES (${sqlValue(location.id)}, ${sqlValue(location.regionId)}, ${sqlValue(location.name)}, ${sqlValue(location.description)}, ${sqlValue(location.address)}, ${sqlValue(location.latitude)}, ${sqlValue(location.longitude)}, ${sqlJson(location.suitableActivityTypes)}, ${sqlJson(location.images)}, ${sqlValue(location.status)}, ${sqlValue(location.firstPublishedAt)}, NULL, ${sqlValue(location.createdAt)}, ${sqlValue(location.updatedAt)})`,
    );
  }

  for (const tag of IMPORTED_TAGS) {
    statements.push(
      `INSERT OR IGNORE INTO tag (id, name) VALUES (${sqlValue(tag.id)}, ${sqlValue(tag.name)})`,
    );
  }

  for (const link of IMPORTED_LOCATION_TAGS) {
    statements.push(
      `INSERT OR IGNORE INTO location_tag (location_id, tag_id) VALUES (${sqlValue(link.locationId)}, ${sqlValue(link.tagId)})`,
    );
  }

  for (const activity of IMPORTED_ACTIVITIES) {
    statements.push(
      `INSERT OR IGNORE INTO activity (id, host_user_id, primary_location_id, is_multi_stop, type, title, description, starts_at, ends_at, timezone, capacity, recruitment_open, confirmed_at, cancelled_at, plan_revision, created_at, updated_at) VALUES (${sqlValue(activity.id)}, ${sqlValue(activity.hostUserId)}, ${sqlValue(activity.primaryLocationId)}, ${sqlValue(activity.isMultiStop)}, ${sqlValue(activity.type)}, ${sqlValue(activity.title)}, ${sqlValue(activity.description)}, ${sqlValue(activity.startsAt)}, ${sqlValue(activity.endsAt)}, ${sqlValue(activity.timezone)}, ${sqlValue(activity.capacity)}, ${sqlValue(activity.recruitmentOpen)}, ${sqlValue(activity.confirmedAt)}, ${sqlValue(activity.cancelledAt)}, ${sqlValue(activity.planRevision)}, ${sqlValue(activity.createdAt)}, ${sqlValue(activity.updatedAt)})`,
    );
  }

  return statements;
}

export const SHENZHEN_LEGACY_IMPORT_STATEMENTS = buildShenzhenLegacyImportStatements();

/** Keep each D1 HTTP request small; large multi-statement payloads can reset the fetch. */
function chunkImportStatements(statements: readonly string[]): string[] {
  const chunks: string[] = [];
  let current: string[] = [];
  let currentLength = 0;
  for (const statement of statements) {
    const nextLength = currentLength + statement.length + 2;
    if (current.length > 0 && (current.length >= 8 || nextLength > 4000)) {
      chunks.push(`${current.join(";\n")};`);
      current = [];
      currentLength = 0;
    }
    current.push(statement);
    currentLength += statement.length + 2;
  }
  if (current.length > 0) chunks.push(`${current.join(";\n")};`);
  return chunks;
}

export interface ShenzhenLegacyImportSnapshot {
  region: Record<string, unknown> | undefined;
  host: Record<string, unknown> | undefined;
  hostCredentialCount: number;
  removedDuplicateCount: number;
  locations: Record<string, unknown>[];
  tags: Record<string, unknown>[];
  locationTags: Record<string, unknown>[];
  activities: Record<string, unknown>[];
  activityTagCount: number;
  activityMemberCount: number;
}

function sameJson(actual: unknown, expected: unknown): boolean {
  try {
    return JSON.stringify(JSON.parse(String(actual))) === JSON.stringify(expected);
  } catch {
    return false;
  }
}

function checkField(
  problems: string[],
  label: string,
  field: string,
  actual: unknown,
  expected: unknown,
): void {
  if (actual !== expected) {
    problems.push(
      `${label}.${field}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
  }
}

function checkLocation(
  problems: string[],
  row: Record<string, unknown>,
  expected: ImportedLocation,
): void {
  const label = `location ${expected.id}`;
  checkField(problems, label, "region_id", row["region_id"], expected.regionId);
  checkField(problems, label, "name", row["name"], expected.name);
  checkField(problems, label, "description", row["description"], expected.description);
  checkField(problems, label, "address", row["address"], expected.address);
  checkField(problems, label, "latitude", row["latitude"], expected.latitude);
  checkField(problems, label, "longitude", row["longitude"], expected.longitude);
  if (!sameJson(row["suitable_activity_types"], expected.suitableActivityTypes)) {
    problems.push(
      `${label}.suitable_activity_types: expected ${JSON.stringify(expected.suitableActivityTypes)}, got ${String(row["suitable_activity_types"])}`,
    );
  }
  if (!sameJson(row["images"], expected.images)) {
    problems.push(
      `${label}.images: expected ${JSON.stringify(expected.images)}, got ${String(row["images"])}`,
    );
  }
  checkField(problems, label, "status", row["status"], expected.status);
  checkField(
    problems,
    label,
    "first_published_at",
    row["first_published_at"],
    expected.firstPublishedAt,
  );
  checkField(problems, label, "created_by", row["created_by"], null);
  checkField(problems, label, "created_at", row["created_at"], expected.createdAt);
  checkField(problems, label, "updated_at", row["updated_at"], expected.updatedAt);
}

function checkActivity(
  problems: string[],
  row: Record<string, unknown>,
  expected: ImportedActivity,
): void {
  const label = `activity ${expected.id}`;
  checkField(problems, label, "host_user_id", row["host_user_id"], expected.hostUserId);
  checkField(
    problems,
    label,
    "primary_location_id",
    row["primary_location_id"],
    expected.primaryLocationId,
  );
  checkField(problems, label, "is_multi_stop", row["is_multi_stop"], expected.isMultiStop);
  checkField(problems, label, "type", row["type"], expected.type);
  checkField(problems, label, "title", row["title"], expected.title);
  checkField(problems, label, "description", row["description"], expected.description);
  checkField(problems, label, "starts_at", row["starts_at"], expected.startsAt);
  checkField(problems, label, "ends_at", row["ends_at"], expected.endsAt);
  checkField(problems, label, "timezone", row["timezone"], expected.timezone);
  checkField(problems, label, "capacity", row["capacity"], expected.capacity);
  checkField(
    problems,
    label,
    "recruitment_open",
    row["recruitment_open"],
    expected.recruitmentOpen,
  );
  checkField(problems, label, "confirmed_at", row["confirmed_at"], expected.confirmedAt);
  checkField(problems, label, "cancelled_at", row["cancelled_at"], expected.cancelledAt);
  checkField(problems, label, "plan_revision", row["plan_revision"], expected.planRevision);
  checkField(problems, label, "created_at", row["created_at"], expected.createdAt);
  checkField(problems, label, "updated_at", row["updated_at"], expected.updatedAt);
}

/**
 * Compares rows read back from D1 with the exact expected import. Returns an
 * empty list when the schema, seed region, placeholder host and imported rows
 * all match; any returned string means the import must not be treated as done.
 */
export function shenzhenLegacyImportProblems(snapshot: ShenzhenLegacyImportSnapshot): string[] {
  const problems: string[] = [];
  const region = snapshot.region;
  if (!region) {
    problems.push(`region ${TARGET_SHENZHEN_REGION_ID} is missing`);
  } else {
    checkField(problems, "region", "id", region["id"], TARGET_SHENZHEN_REGION_ID);
    checkField(problems, "region", "name", region["name"], "深圳市");
    checkField(problems, "region", "level", region["level"], "city");
    checkField(problems, "region", "service_enabled", region["service_enabled"], 1);
  }

  const host = snapshot.host;
  if (!host) {
    problems.push(`synthetic host ${LEGACY_IMPORT_HOST.id} is missing`);
  } else {
    checkField(problems, "host", "id", host["id"], LEGACY_IMPORT_HOST.id);
    checkField(problems, "host", "name", host["name"], LEGACY_IMPORT_HOST.name);
    checkField(problems, "host", "nickname", host["nickname"], LEGACY_IMPORT_HOST.nickname);
    checkField(problems, "host", "email", host["email"], LEGACY_IMPORT_HOST.email);
    checkField(problems, "host", "email_verified", host["email_verified"], 0);
    checkField(problems, "host", "role", host["role"], "user");
    checkField(problems, "host", "status", host["status"], "active");
    if (!sameJson(host["extra"], {})) {
      problems.push(`host.extra: expected {}, got ${String(host["extra"])}`);
    }
  }
  if (snapshot.hostCredentialCount !== 0) {
    problems.push(
      `synthetic host has ${snapshot.hostCredentialCount} account/session rows; it must have no credentials`,
    );
  }
  if (snapshot.removedDuplicateCount !== 0) {
    problems.push(
      `merged duplicate location ${REMOVED_LOCATION_IDS.join(", ")} must not be inserted (got ${snapshot.removedDuplicateCount} rows)`,
    );
  }

  const locationsById = new Map(snapshot.locations.map((row) => [String(row["id"]), row]));
  if (locationsById.size !== IMPORTED_LOCATIONS.length) {
    problems.push(
      `imported locations: expected ${IMPORTED_LOCATIONS.length}, got ${locationsById.size}`,
    );
  }
  for (const expected of IMPORTED_LOCATIONS) {
    const row = locationsById.get(expected.id);
    if (!row) problems.push(`location ${expected.id} is missing`);
    else checkLocation(problems, row, expected);
  }

  const tagsById = new Map(snapshot.tags.map((row) => [String(row["id"]), row]));
  if (tagsById.size !== IMPORTED_TAGS.length) {
    problems.push(`imported tags: expected ${IMPORTED_TAGS.length}, got ${tagsById.size}`);
  }
  for (const expected of IMPORTED_TAGS) {
    const row = tagsById.get(expected.id);
    if (!row) problems.push(`tag ${expected.id} is missing`);
    else checkField(problems, `tag ${expected.id}`, "name", row["name"], expected.name);
  }

  const expectedLinks = new Set(
    IMPORTED_LOCATION_TAGS.map((link) => `${link.locationId}\u0000${link.tagId}`),
  );
  const actualLinks = new Set(
    snapshot.locationTags.map(
      (row) => `${String(row["location_id"])}\u0000${String(row["tag_id"])}`,
    ),
  );
  if (actualLinks.size !== expectedLinks.size) {
    problems.push(
      `imported location_tag links: expected ${expectedLinks.size}, got ${actualLinks.size}`,
    );
  }
  for (const key of expectedLinks) {
    if (!actualLinks.has(key)) {
      const [locationId, tagId] = key.split("\u0000");
      problems.push(`location_tag ${locationId} -> ${tagId} is missing`);
    }
  }
  for (const key of actualLinks) {
    if (!expectedLinks.has(key)) {
      const [locationId, tagId] = key.split("\u0000");
      problems.push(`unexpected location_tag ${locationId} -> ${tagId}`);
    }
  }

  const activitiesById = new Map(snapshot.activities.map((row) => [String(row["id"]), row]));
  if (activitiesById.size !== IMPORTED_ACTIVITIES.length) {
    problems.push(
      `imported activities: expected ${IMPORTED_ACTIVITIES.length}, got ${activitiesById.size}`,
    );
  }
  for (const expected of IMPORTED_ACTIVITIES) {
    const row = activitiesById.get(expected.id);
    if (!row) problems.push(`activity ${expected.id} is missing`);
    else checkActivity(problems, row, expected);
  }

  if (snapshot.activityTagCount !== SHENZHEN_LEGACY_EXPECTED_COUNTS.activityTags) {
    problems.push(
      `imported activity_tag rows: expected ${SHENZHEN_LEGACY_EXPECTED_COUNTS.activityTags}, got ${snapshot.activityTagCount}`,
    );
  }
  if (snapshot.activityMemberCount !== SHENZHEN_LEGACY_EXPECTED_COUNTS.activityMembers) {
    problems.push(
      `imported activity_member rows: expected ${SHENZHEN_LEGACY_EXPECTED_COUNTS.activityMembers}, got ${snapshot.activityMemberCount}`,
    );
  }
  return problems;
}

interface Options {
  target?: "local" | "remote";
  env?: string;
  config: string;
  yesProduction: boolean;
}

export type ShenzhenLegacyImportTarget =
  | { kind: "ok"; env: "local" | "preview" | "production"; envArgs: string[]; label: string }
  | { kind: "refused"; message: string };

/**
 * Resolves which D1 database the CLI writes to. Production is never the
 * default and is only allowed with `--remote --env production --yes-production`.
 */
export function resolveShenzhenLegacyImportTarget(input: {
  target?: "local" | "remote";
  env?: string;
  yesProduction?: boolean;
}): ShenzhenLegacyImportTarget {
  if (input.target !== "remote") {
    if (input.env !== undefined) {
      return {
        kind: "refused",
        message: `Refusing --env ${input.env} with --local: only --remote accepts --env.`,
      };
    }
    return { kind: "ok", env: "local", envArgs: [], label: "local D1" };
  }
  const env = input.env ?? "preview";
  if (env === "preview") {
    return {
      kind: "ok",
      env: "preview",
      envArgs: ["--env", "preview"],
      label: "preview D1 (gomate-v2-db-preview)",
    };
  }
  if (env === "production") {
    if (!input.yesProduction) {
      return {
        kind: "refused",
        message:
          "Refusing --remote --env production without --yes-production: this Shenzhen catalog command needs explicit production confirmation.",
      };
    }
    return {
      kind: "ok",
      env: "production",
      envArgs: [],
      label: "production D1 (gomate-v2-db)",
    };
  }
  return {
    kind: "refused",
    message: `Refusing --env ${env}: only preview and production (with --yes-production) are allowed for this script.`,
  };
}

function usage(command: string): never {
  process.stderr.write(
    [
      `Usage: pnpm --filter @gomate/api run ${command} -- (--local | --remote [--env preview|production]) [options]`,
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

export function shenzhenCommand(command: string, argv = process.argv.slice(2)) {
  const options: Options = { config: "wrangler.jsonc", yesProduction: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    const value = (name: string): string => {
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        process.stderr.write(`Missing value for ${name}\n`);
        usage(command);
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
        usage(command);
        break;
      case "--local":
        if (options.target === "remote") usage(command);
        options.target = "local";
        break;
      case "--remote":
        if (options.target === "local") usage(command);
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
        usage(command);
    }
  }
  if (!options.target) usage(command);
  if (options.target === "local" && options.env !== undefined) usage(command);
  const plan = resolveShenzhenLegacyImportTarget(options);
  if (plan.kind === "refused") {
    process.stderr.write(`${plan.message}\n`);
    process.exit(2);
  }
  return { options, envArgs: plan.envArgs, label: plan.label };
}

interface WranglerResultSet {
  results?: Record<string, unknown>[];
}

function executeSql(sql: string, options: Options, envArgs: string[]): WranglerResultSet[] {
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
  if (
    sets.length === 0 ||
    sets.some(
      (set) =>
        !set || typeof set !== "object" || !Array.isArray((set as WranglerResultSet).results),
    )
  ) {
    process.stderr.write(`Unexpected wrangler result:\n${result.stdout}\n`);
    process.exit(1);
  }
  return sets as WranglerResultSet[];
}

export function queryRows(
  sql: string,
  options: Options,
  envArgs: string[],
): Record<string, unknown>[] {
  return executeSql(sql, options, envArgs)[0]?.results ?? [];
}

function countSql(): string {
  return `SELECT (SELECT COUNT(*) FROM region) AS region, (SELECT COUNT(*) FROM location) AS location, (SELECT COUNT(*) FROM tag) AS tag, (SELECT COUNT(*) FROM location_tag) AS location_tag, (SELECT COUNT(*) FROM activity) AS activity, (SELECT COUNT(*) FROM activity_tag) AS activity_tag, (SELECT COUNT(*) FROM activity_member) AS activity_member, (SELECT COUNT(*) FROM users) AS users`;
}

function formatCounts(row: Record<string, unknown> | undefined): string {
  return JSON.stringify(row ?? {});
}

function readSnapshot(options: Options, envArgs: string[]): ShenzhenLegacyImportSnapshot {
  const region = queryRows(
    `SELECT id, name, level, service_enabled FROM region WHERE id = ${sqlString(TARGET_SHENZHEN_REGION_ID)} LIMIT 1`,
    options,
    envArgs,
  )[0];
  const host = queryRows(
    `SELECT id, name, nickname, email, email_verified, role, status, extra FROM users WHERE id = ${sqlString(LEGACY_IMPORT_HOST.id)} LIMIT 1`,
    options,
    envArgs,
  )[0];
  const hostCredentials = queryRows(
    `SELECT (SELECT COUNT(*) FROM accounts WHERE user_id = ${sqlString(LEGACY_IMPORT_HOST.id)}) + (SELECT COUNT(*) FROM sessions WHERE user_id = ${sqlString(LEGACY_IMPORT_HOST.id)}) AS n`,
    options,
    envArgs,
  )[0];
  const removedDuplicate = queryRows(
    `SELECT COUNT(*) AS n FROM location WHERE id IN (${sqlStringList(REMOVED_LOCATION_IDS)})`,
    options,
    envArgs,
  )[0];
  const locations = queryRows(
    `SELECT id, region_id, name, description, address, latitude, longitude, suitable_activity_types, images, status, first_published_at, created_by, created_at, updated_at FROM location WHERE id IN (${sqlStringList(IMPORTED_LOCATION_IDS)})`,
    options,
    envArgs,
  );
  const tags = queryRows(
    `SELECT id, name FROM tag WHERE id IN (${sqlStringList(IMPORTED_TAG_IDS)})`,
    options,
    envArgs,
  );
  const locationTags = queryRows(
    `SELECT location_id, tag_id FROM location_tag WHERE location_id IN (${sqlStringList(IMPORTED_LOCATION_IDS)})`,
    options,
    envArgs,
  );
  const activities = queryRows(
    `SELECT id, host_user_id, primary_location_id, is_multi_stop, type, title, description, starts_at, ends_at, timezone, capacity, recruitment_open, confirmed_at, cancelled_at, plan_revision, created_at, updated_at FROM activity WHERE id IN (${sqlStringList(IMPORTED_ACTIVITY_IDS)})`,
    options,
    envArgs,
  );
  const activityTag = queryRows(
    `SELECT COUNT(*) AS n FROM activity_tag WHERE activity_id IN (${sqlStringList(IMPORTED_ACTIVITY_IDS)})`,
    options,
    envArgs,
  )[0];
  const activityMember = queryRows(
    `SELECT COUNT(*) AS n FROM activity_member WHERE activity_id IN (${sqlStringList(IMPORTED_ACTIVITY_IDS)})`,
    options,
    envArgs,
  )[0];
  return {
    region,
    host,
    hostCredentialCount: Number(hostCredentials?.["n"] ?? 0),
    removedDuplicateCount: Number(removedDuplicate?.["n"] ?? 0),
    locations,
    tags,
    locationTags,
    activities,
    activityTagCount: Number(activityTag?.["n"] ?? 0),
    activityMemberCount: Number(activityMember?.["n"] ?? 0),
  };
}

function main(): void {
  const { options, envArgs, label } = shenzhenCommand("import:shenzhen-legacy");

  const before = queryRows(countSql(), options, envArgs)[0];
  const region = queryRows(
    `SELECT id, name, level, service_enabled FROM region WHERE id = ${sqlString(TARGET_SHENZHEN_REGION_ID)} LIMIT 1`,
    options,
    envArgs,
  )[0];
  if (
    !region ||
    region["name"] !== "深圳市" ||
    region["level"] !== "city" ||
    region["service_enabled"] !== 1
  ) {
    process.stderr.write(
      `Seed region ${TARGET_SHENZHEN_REGION_ID} (深圳市, city, service_enabled=1) is missing or unexpected; apply migrations before importing.\n`,
    );
    process.exit(1);
  }

  for (const chunk of chunkImportStatements(SHENZHEN_LEGACY_IMPORT_STATEMENTS)) {
    executeSql(chunk, options, envArgs);
  }
  const after = queryRows(countSql(), options, envArgs)[0];
  const problems = shenzhenLegacyImportProblems(readSnapshot(options, envArgs));
  process.stdout.write(
    `before=${formatCounts(before)}\nafter=${formatCounts(after)}\n` +
      `expected=${JSON.stringify(SHENZHEN_LEGACY_EXPECTED_COUNTS)}\n` +
      `merged=${JSON.stringify(LEGACY_LOCATION_MERGE_MAP)}\n`,
  );
  if (problems.length > 0) {
    process.stderr.write(
      `Legacy Shenzhen import verification failed in ${label}:\n` +
        problems.map((problem) => `  - ${problem}\n`).join("") +
        "Conflicting rows were left unchanged; fix them explicitly before rerunning.\n",
    );
    process.exit(1);
  }
  process.stdout.write(
    `Legacy Shenzhen catalog imported and verified in ${label}: ` +
      `${SHENZHEN_LEGACY_EXPECTED_COUNTS.locations} locations, ` +
      `${SHENZHEN_LEGACY_EXPECTED_COUNTS.tags} tags, ` +
      `${SHENZHEN_LEGACY_EXPECTED_COUNTS.locationTags} location tags, ` +
      `${SHENZHEN_LEGACY_EXPECTED_COUNTS.activities} activities, ` +
      `${SHENZHEN_LEGACY_EXPECTED_COUNTS.hosts} placeholder host.\n`,
  );
}

const invokedPath = process.argv[1];
if (invokedPath && resolve(invokedPath) === fileURLToPath(import.meta.url)) {
  main();
}
