/**
 * Promote an existing GoMate account to users.role = 'admin'.
 *
 * Usage (from the repo root):
 *   pnpm --filter @gomate/api run admin:bootstrap -- --email <email> --remote --env preview
 *   pnpm --filter @gomate/api run admin:bootstrap -- --email <email> --local
 *
 * The account must register first through the Web entry (/v1/auth/sign-up/email);
 * this script never creates credentials or handles passwords. It is idempotent:
 * an account that is already an active admin exits 0 without changes.
 *
 * Production is deliberately not the default: `--env production` (remote) also
 * requires `--yes-production`.
 */
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const apiDir = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

interface Options {
  email?: string;
  target?: "local" | "remote";
  env?: string;
  config: string;
  yesProduction: boolean;
}

function usage(): never {
  process.stderr.write(
    [
      "Usage: pnpm --filter @gomate/api run admin:bootstrap -- --email <email> (--local | --remote [--env <name>]) [options]",
      "",
      "  --email <email>     Existing account email to promote to role=admin (required).",
      "  --local             Run against the local D1 state.",
      "  --remote            Run against a remote D1 database (default env: preview).",
      "  --env <name>        Wrangler environment (preview by default for --remote).",
      "  --yes-production    Required together with --remote --env production.",
      "  --config <path>     Wrangler config path relative to apps/api (default: wrangler.jsonc).",
      "",
      "The account must register first via /v1/auth/sign-up/email on the Web entry.",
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
      case "--email":
        options.email = value("--email");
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
  if (!options.email || !options.target) usage();
  return options;
}

function sqlString(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

const options = parseArgs(process.argv.slice(2));
const email = options.email!.trim().toLowerCase();
if (email.length === 0 || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email)) {
  process.stderr.write("Invalid --email address.\n");
  process.exit(2);
}

const remote = options.target === "remote";
const env = remote ? (options.env ?? "preview") : options.env;
if (remote && env === "production" && !options.yesProduction) {
  process.stderr.write("Refusing --remote --env production without --yes-production.\n");
  process.exit(2);
}
const envArgs = env === undefined || (remote && env === "production") ? [] : ["--env", env];

function executeSql(sql: string): Record<string, unknown>[] {
  const args = [
    "exec",
    "wrangler",
    "d1",
    "execute",
    "DB",
    remote ? "--remote" : "--local",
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

const account = executeSql(
  `SELECT id, role, status, deleted_at FROM users WHERE email COLLATE NOCASE = ${sqlString(email)} LIMIT 1`,
)[0] as
  | { id: string; role: string; status: string; deleted_at: number | string | null }
  | undefined;
if (!account) {
  process.stderr.write(
    "No account found for that email. Register through /v1/auth/sign-up/email on the Web entry first, then rerun.\n",
  );
  process.exit(1);
}
if (account.status !== "active" || account.deleted_at != null) {
  process.stderr.write(
    `Account ${account.id} is not active (status=${account.status}); refusing to promote.\n`,
  );
  process.exit(1);
}
if (account.role === "admin") {
  process.stdout.write(`Account ${account.id} is already admin.\n`);
  process.exit(0);
}

executeSql(
  `UPDATE users SET role = 'admin', updated_at = CAST(unixepoch() * 1000 AS INTEGER)
    WHERE id = ${sqlString(account.id)} AND role <> 'admin'`,
);
const verified = executeSql(
  `SELECT role, status FROM users WHERE id = ${sqlString(account.id)} LIMIT 1`,
)[0] as { role: string; status: string } | undefined;
if (!verified || verified.role !== "admin" || verified.status !== "active") {
  process.stderr.write(`Promotion could not be verified for account ${account.id}.\n`);
  process.exit(1);
}
process.stdout.write(`Account ${account.id} promoted to admin (status=${verified.status}).\n`);
