// Packages the NSH Web app with `nsh package --target web` and lays the
// output plus static host files (_headers, /.well-known) into apps/web/dist.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const webDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outRoot = join(webDir, ".nsh", "web");
const distDir = join(webDir, "dist");

rmSync(outRoot, { recursive: true, force: true });
rmSync(distDir, { recursive: true, force: true });

const result = spawnSync(
  "nsh",
  ["package", "App.tsx", "--target", "web", "--out", outRoot],
  { cwd: webDir, stdio: "inherit" },
);

if (result.error) {
  console.error(
    `Could not run the nsh CLI (install NSH v0.10.1 first): ${result.error.message}`,
  );
  process.exit(1);
}
if (result.status !== 0) process.exit(result.status ?? 1);

const packages = readdirSync(outRoot)
  .map((name) => join(outRoot, name))
  .filter((path) => statSync(path).isDirectory());
if (packages.length !== 1 || !existsSync(join(packages[0], "index.html"))) {
  console.error(`Expected one packaged site with index.html under ${outRoot}`);
  process.exit(1);
}

mkdirSync(distDir, { recursive: true });
cpSync(packages[0], distDir, { recursive: true });
cpSync(join(webDir, "static"), distDir, { recursive: true });

console.log(`✓ apps/web/dist ready (${readdirSync(distDir).length} entries)`);
