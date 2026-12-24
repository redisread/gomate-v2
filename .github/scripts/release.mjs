import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { checkMigrations } from "./migrations.mjs";

const env = process.env;
const run = (cmd, ...args) =>
  execFileSync(cmd, args, { encoding: "utf8", maxBuffer: 32 << 20 }).trim();
const git = (...args) => run("git", ...args);
const gh = (...args) => run("gh", ...args);
const endpoint = `repos/${env.GITHUB_REPOSITORY}`;
const output = (name, value) =>
  appendFileSync(env.GITHUB_OUTPUT, `${name}=${JSON.stringify(value)}\n`);

export function affected(files) {
  const paths = files.filter((p) => !p.endsWith(".md") && !p.startsWith("docs/"));
  const shared = paths.some((p) =>
    ["package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", "tsconfig.base.json"].includes(p),
  );
  return {
    api: shared || paths.some((p) => /^(apps\/api|packages\/api-client\/contract)\//.test(p)),
    web: shared || paths.some((p) => /^(apps\/web|packages\/(app|api-client))\//.test(p)),
  };
}

export function parseTag(component, tag) {
  const match = /^(api|web)-v(\d+\.\d+\.\d+)$/.exec(tag);
  if (!match || match[1] !== component)
    throw new Error(`Expected a published ${component}-vX.Y.Z tag`);
  return match[2];
}

// Only the PR merged into main at this exact SHA can select the increment.
// An API error must fail the run rather than silently releasing a patch.
export function mergedBump(pulls, sha) {
  const labels = pulls
    .filter((pr) => pr.merged_at && pr.base.ref === "main" && pr.merge_commit_sha === sha)
    .flatMap((pr) => pr.labels.map((label) => label.name));
  const bumps = ["major", "minor"].filter((name) => labels.includes(`release:${name}`));
  if (bumps.length > 1) throw new Error("Conflicting release:minor and release:major labels");
  return bumps[0] ?? "patch";
}

export function increment(version, bump) {
  if (!["major", "minor", "patch"].includes(bump)) throw new Error("Unknown version increment");
  if (!version) return "0.1.0";
  const [major, minor, patch] = version.split(".").map(Number);
  if (bump === "major") return `${major + 1}.0.0`;
  if (bump === "minor") return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

function assertMain(sha) {
  if (!/^[a-f0-9]{40}$/.test(sha)) throw new Error("Expected a commit SHA");
  git("merge-base", "--is-ancestor", sha, "refs/remotes/origin/main");
}

// Never build a rollback from a bare tag. Require a release, the recorded
// commit, and reachability from main, including when tag creation is open.
export function published(component, rows, tag) {
  const row = rows
    .filter(
      (r) =>
        !r.draft &&
        !r.prerelease &&
        r.published_at &&
        (tag
          ? r.tag_name === tag
          : new RegExp(`^${component}-v\\d+\\.\\d+\\.\\d+$`).test(r.tag_name)),
    )
    .sort((a, b) => b.published_at.localeCompare(a.published_at))[0];
  if (!row) {
    if (tag) throw new Error(`No published release for ${tag}`);
    return null;
  }
  const version = parseTag(component, row.tag_name);
  const sha = git("rev-parse", "--verify", `refs/tags/${row.tag_name}^{commit}`);
  assertMain(sha);
  if (row.target_commitish !== sha && !row.body?.includes(`<!-- commit:${sha} -->`))
    throw new Error("Release SHA does not match tag");
  return { sha, version, tag: row.tag_name };
}

export function plan({ component, ref, bump, sha, before }, rows) {
  assertMain(sha);
  const result = {};
  const lines = ["api", "web"];
  if (!bump) {
    const tags = ref.split(",");
    const parts = component === "both" ? lines : [component];
    if (tags.length !== parts.length) throw new Error("Expected one published tag per Worker");
    parts.forEach((part, i) => {
      parseTag(part, tags[i]);
      result[part] = published(part, rows, tags[i]);
    });
    return result;
  }
  if (ref !== sha) throw new Error("Only the verified commit may be released");
  const changes =
    component === "auto"
      ? affected(git("diff", "--no-renames", "--name-only", "-z", before, sha).split("\0"))
      : null;
  for (const part of lines) {
    if (changes ? !changes[part] : component !== "both" && component !== part) continue;
    const previous = published(part, rows);
    if (previous) {
      if (previous.sha === sha && component === "auto") continue; // Idempotent rerun after a successful publish.
      git("merge-base", "--is-ancestor", previous.sha, sha);
    }
    const version = increment(previous?.version, bump);
    const tag = `${part}-v${version}`;
    if (git("tag", "--list", tag) || rows.some((r) => r.tag_name === tag))
      throw new Error(`${tag} already exists; reconcile before deploying`);
    if (part === "api") checkMigrations(previous?.sha, sha);
    result[part] = { tag, sha, version, previous };
  }
  return result;
}

function publish(part, release) {
  const { tag, sha, previous } = release;
  parseTag(part, tag);
  if (sha !== env.GITHUB_SHA) throw new Error("Unexpected publication SHA");
  const api = part === "api";
  if (api && !env.BOOKMARK) throw new Error("Missing D1 bookmark");
  const notes = api
    ? `兼容旧 Web 和旧客户端。如涉及破坏性变更，须列明最低 Web 及客户端版本和兼容截止日。\n\nD1 bookmark: \`${env.BOOKMARK}\``
    : "兼容 API 版本范围：当前生产 API 及向后兼容版本。";
  gh(
    "api",
    "--method",
    "POST",
    `${endpoint}/git/refs`,
    "-f",
    `ref=refs/tags/${tag}`,
    "-f",
    `sha=${sha}`,
    "--silent",
  );
  console.log(
    gh(
      "release",
      "create",
      tag,
      "--target",
      sha,
      "--verify-tag",
      "--title",
      tag,
      `--latest=${api}`,
      "--generate-notes",
      "--notes",
      `${notes}\n\n<!-- commit:${sha} -->`,
      ...(previous ? ["--notes-start-tag", previous.tag] : []),
    ),
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (env.GITHUB_REF !== "refs/heads/main") throw new Error("Run from main only");
  if (process.argv[2] === "plan") {
    const rows = JSON.parse(
      gh("api", "--paginate", "--slurp", `${endpoint}/releases?per_page=100`),
    ).flat();
    let bump = env.BUMP;
    if (env.COMPONENT === "auto") {
      const pulls = JSON.parse(
        gh(
          "api",
          "--paginate",
          "--slurp",
          `${endpoint}/commits/${env.GITHUB_SHA}/pulls?per_page=100`,
        ),
      ).flat();
      bump = mergedBump(pulls, env.GITHUB_SHA);
      console.log(`Merged PR version increment: ${bump}`);
    }
    const result = plan(
      {
        component: env.COMPONENT,
        ref: env.REF,
        bump,
        sha: env.GITHUB_SHA,
        before: env.BEFORE,
      },
      rows,
    );
    for (const [part, release] of Object.entries(result)) output(part, release);
    console.log("Workers selected:", Object.keys(result).join(", ") || "none");
  } else if (process.argv[2] === "publish") {
    if (env.API) publish("api", JSON.parse(env.API));
    if (env.WEB) publish("web", JSON.parse(env.WEB));
  } else throw new Error("Expected plan or publish");
}
