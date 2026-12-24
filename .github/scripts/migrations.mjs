import { execFileSync } from "node:child_process";
// The production schema immediately before the first versioned release.
const baseline = "c17f5a444a2f51d3d7beb823661c177e917060b7";
const directory = "apps/api/migrations/";
const git = (...args) => execFileSync("git", args, { encoding: "utf8" });

function snapshot(ref) {
  const tree = git("ls-tree", "-r", "-z", ref, "--", directory);
  const files = new Map();
  for (const line of tree.split("\0").filter(Boolean)) {
    const [entry, name] = line.split("\t");
    if (!name.endsWith(".sql")) continue;
    if (
      !entry.startsWith("100644 blob ") ||
      !/^\d{4}_[-\w]+\.sql$/.test(name.slice(directory.length))
    ) {
      throw new Error(`Invalid migration file: ${name}`);
    }
    files.set(name, entry.split(" ")[2]);
  }
  if (!files.size) throw new Error("Missing migration history");
  return files;
}

// A conservative expand-only subset. Human review still checks compatibility
// with old clients, defaults, query plans and data-dependent constraints.
export function checkAddition(sql) {
  const statements = sql
    .replace(/--[^\n]*/g, "")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
  if (!statements.length) throw new Error("Empty migration");
  for (const statement of statements) {
    if (
      /^CREATE\s+(?:TABLE|INDEX)\s+(?:IF\s+NOT\s+EXISTS\s+)?\w+\s*(?:ON\s+\w+\s*)?\([\s\S]+\)$/i.test(
        statement,
      )
    )
      continue;
    if (
      /^ALTER\s+TABLE\s+\w+\s+ADD\s+(?:COLUMN\s+)?\w+\s+(?:TEXT|INTEGER|REAL|BLOB|NUMERIC)$/i.test(
        statement,
      )
    )
      continue;
    throw new Error(
      "Expected additive SQL (new table, non-unique index or nullable column). Review compatibility before extending this policy.",
    );
  }
}

export function checkMigrations(previous, sha) {
  const before = snapshot(previous ?? baseline);
  const after = snapshot(sha);
  for (const [name, blob] of before) {
    if (after.get(name) !== blob) throw new Error(`Frozen migration changed or missing: ${name}`);
  }
  let last = [...before.keys()].at(-1).slice(directory.length, directory.length + 4);
  for (const [name, blob] of after) {
    if (before.has(name)) continue;
    const number = name.slice(directory.length, directory.length + 4);
    if (number <= last) throw new Error(`Migration must append a new number: ${name}`);
    checkAddition(git("cat-file", "blob", blob));
    last = number;
  }
}
