// Packages the NSH Web app with `nsh package --target web`, applies the
// deterministic iOS/PWA head + manifest adjustments NSH does not emit itself,
// verifies the packaged icons/manifest, and lays the output plus static host
// files (_headers, /.well-known) into apps/web/dist.
import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { brotliCompressSync, gzipSync } from "node:zlib";

export const WARM_BACKGROUND = "#FBF4E5";
export const WARM_DARK_BACKGROUND = "#1A1612";
export const HTML_LANG = "zh-CN";
export const APP_TITLE = "GoMate";

const IOS_HEAD_META = [
  `<meta name="mobile-web-app-capable" content="yes">`,
  `<meta name="apple-mobile-web-app-capable" content="yes">`,
  `<meta name="apple-mobile-web-app-status-bar-style" content="default">`,
  `<meta name="apple-mobile-web-app-title" content="${APP_TITLE}">`,
].join("\n");

/**
 * Deterministic post-processing of NSH's `index.html`: NSH 0.11.0 has no
 * `nsh.json` key for the document language or the iOS standalone meta tags, and
 * its `theme-color` follows the default light `#ffffff` rather than the warm
 * app background. Everything else (manifest/favicon/apple-touch-icon links,
 * script and stylesheet digests) stays exactly as packaged.
 */
export function finalizeIndexHtml(html, version = "dev", commit = "unknown") {
  if (
    !/^(?:dev|\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/.test(version) ||
    !/^(?:unknown|[a-f0-9]{40})$/.test(commit)
  ) {
    throw new Error("Invalid Web release metadata");
  }
  if (!/<html\b[^>]*\blang="[^"]*"/.test(html)) {
    throw new Error("index.html: missing <html lang> attribute");
  }
  let out = html.replace(/<html\b([^>]*)\blang="[^"]*"/, `<html$1lang="${HTML_LANG}"`);

  // Two warm theme colors keyed by the system appearance (the app follows the
  // system by default and applies the user's own palette after hydration);
  // replace NSH's default light/dark pair (or any earlier value) with a
  // deterministic pair. The iOS standalone metas are re-inserted so running
  // this twice stays stable.
  // The app supports light and dark appearances; advertise both so the
  // browser's own controls and canvas follow the system appearance. All head
  // metas this script owns are stripped and re-inserted as one block so
  // running it twice is stable.
  out = out.replace(/\n?<meta name="gomate-(?:version|commit)"[^>]*>/g, "");
  out = out.replace(/\n?<meta name="color-scheme"[^>]*>/g, "");
  out = out.replace(/\n?<meta name="theme-color"[^>]*>/g, "");
  out = out.replace(
    /\n?<meta name="(?:mobile-web-app-capable|apple-mobile-web-app-capable|apple-mobile-web-app-status-bar-style|apple-mobile-web-app-title)"[^>]*>/g,
    "",
  );
  out = out.replace(
    /<\/head>/,
    `<meta name="gomate-version" content="${version}">\n` +
      `<meta name="gomate-commit" content="${commit}">\n` +
      `<meta name="color-scheme" content="light dark">\n` +
      `<meta name="theme-color" content="${WARM_BACKGROUND}" media="(prefers-color-scheme: light)">\n` +
      `<meta name="theme-color" content="${WARM_DARK_BACKGROUND}" media="(prefers-color-scheme: dark)">\n` +
      `${IOS_HEAD_META}\n</head>`,
  );
  return out;
}

/**
 * Normalizes the fields NSH emits without the app's palette: the install
 * manifest's `background_color` and `theme_color` are always warm paper.
 */
export function finalizeManifest(text) {
  const manifest = JSON.parse(text);
  manifest.background_color = WARM_BACKGROUND;
  manifest.theme_color = WARM_BACKGROUND;
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

function resolveDistPath(distDir, webPath) {
  const clean = webPath.replace(/^\.\//, "").replace(/^\//, "");
  return join(distDir, clean);
}

function readPngSize(filePath) {
  const bytes = readFileSync(filePath);
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (bytes.length < 24 || !bytes.subarray(0, 8).equals(signature)) {
    throw new Error(`${filePath}: not a PNG file`);
  }
  if (bytes.subarray(12, 16).toString("ascii") !== "IHDR") {
    throw new Error(`${filePath}: PNG does not start with IHDR`);
  }
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

function assertPngAt(distDir, webPath, expectedSize) {
  if (!webPath) throw new Error("missing icon path");
  const filePath = resolveDistPath(distDir, webPath);
  if (!existsSync(filePath)) {
    throw new Error(`${webPath}: referenced icon does not exist in dist`);
  }
  const { width, height } = readPngSize(filePath);
  if (width !== expectedSize || height !== expectedSize) {
    throw new Error(`${webPath}: expected ${expectedSize}x${expectedSize}, got ${width}x${height}`);
  }
}

/**
 * Fails the build if the packaged site would install without an icon or with
 * non-warm colors: checks index.html head tags and the manifest's icon files
 * against the actual PNG dimensions on disk.
 */
export function verifyWebBuild(distDir) {
  const indexPath = join(distDir, "index.html");
  const manifestPath = join(distDir, "manifest.webmanifest");
  const html = readFileSync(indexPath, "utf8");
  const manifestText = readFileSync(manifestPath, "utf8");

  const problems = [];
  if (!html.includes(`<html lang="${HTML_LANG}"`)) problems.push(`html lang is not ${HTML_LANG}`);
  if (!html.includes('<link rel="manifest" href=')) problems.push("missing manifest link");
  if (!html.includes('<meta name="color-scheme" content="light dark">')) {
    problems.push("color-scheme is not light dark");
  }
  const lightMeta = `<meta name="theme-color" content="${WARM_BACKGROUND}" media="(prefers-color-scheme: light)">`;
  const darkMeta = `<meta name="theme-color" content="${WARM_DARK_BACKGROUND}" media="(prefers-color-scheme: dark)">`;
  if (!html.includes(lightMeta)) {
    problems.push("light theme-color is not the warm background");
  }
  if (!html.includes(darkMeta)) {
    problems.push("dark theme-color is not the warm dark background");
  }
  if ((html.match(/<meta name="theme-color"/g) ?? []).length !== 2) {
    problems.push("expected exactly two theme-color metas");
  }
  if (/<meta name="theme-color"[^>]*content="#(?:fff|ffffff|000|000000)"/i.test(html)) {
    problems.push("theme-color still uses default white/black");
  }
  for (const name of [
    "apple-mobile-web-app-capable",
    "apple-mobile-web-app-status-bar-style",
    "apple-mobile-web-app-title",
    "mobile-web-app-capable",
  ]) {
    if (!html.includes(`<meta name="${name}"`)) problems.push(`missing iOS meta ${name}`);
  }

  const touchIcon = html.match(/<link rel="apple-touch-icon" href="([^"]+)"/);
  if (!touchIcon) problems.push("missing apple-touch-icon link");
  else {
    try {
      assertPngAt(distDir, touchIcon[1], 180);
    } catch (error) {
      problems.push(error instanceof Error ? error.message : String(error));
    }
  }
  const favicon = html.match(/<link rel="icon" type="image\/png" sizes="32x32" href="([^"]+)"/);
  if (!favicon) problems.push("missing 32x32 favicon link");
  else {
    try {
      assertPngAt(distDir, favicon[1], 32);
    } catch (error) {
      problems.push(error instanceof Error ? error.message : String(error));
    }
  }

  let manifest;
  try {
    manifest = JSON.parse(manifestText);
  } catch {
    problems.push("manifest.webmanifest is not valid JSON");
  }
  if (manifest) {
    for (const key of ["name", "short_name", "start_url", "scope", "display"]) {
      if (!manifest[key]) problems.push(`manifest missing ${key}`);
    }
    if (manifest.display !== "standalone") problems.push("manifest display is not standalone");
    if (manifest.background_color !== WARM_BACKGROUND) {
      problems.push("manifest background_color is not the warm background");
    }
    if (manifest.theme_color !== WARM_BACKGROUND) {
      problems.push("manifest theme_color is not the warm background");
    }
    const icons = Array.isArray(manifest.icons) ? manifest.icons : [];
    if (icons.length === 0) problems.push("manifest has no icons");
    const sizes = new Set();
    for (const icon of icons) {
      const match = typeof icon.sizes === "string" ? /^(\d+)x(\d+)$/.exec(icon.sizes) : null;
      if (!match || match[1] !== match[2]) {
        problems.push(`manifest icon has invalid sizes: ${JSON.stringify(icon.sizes)}`);
        continue;
      }
      const size = Number(match[1]);
      sizes.add(size);
      try {
        assertPngAt(distDir, icon.src, size);
      } catch (error) {
        problems.push(error instanceof Error ? error.message : String(error));
      }
    }
    for (const required of [192, 512]) {
      if (!sizes.has(required)) problems.push(`manifest missing ${required}x${required} icon`);
    }
  }

  if (problems.length > 0) {
    throw new Error(`Web build verification failed:\n- ${problems.join("\n- ")}`);
  }
  return {
    icons: Array.isArray(manifest?.icons) ? manifest.icons.length : 0,
    themeColor: manifest?.theme_color,
    background: manifest?.background_color,
  };
}

function run() {
  const webDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const outRoot = join(webDir, ".nsh", "web");
  const distDir = join(webDir, "dist");

  rmSync(outRoot, { recursive: true, force: true });
  rmSync(distDir, { recursive: true, force: true });

  const result = spawnSync("nsh", ["package", "App.tsx", "--target", "web", "--out", outRoot], {
    cwd: webDir,
    stdio: "inherit",
  });

  if (result.error) {
    console.error(`Could not run the nsh CLI (install NSH v0.11.0 first): ${result.error.message}`);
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

  const indexPath = join(distDir, "index.html");
  const manifestPath = join(distDir, "manifest.webmanifest");
  const html = finalizeIndexHtml(
    readFileSync(indexPath, "utf8"),
    process.env.RELEASE_VERSION,
    process.env.RELEASE_COMMIT,
  );
  writeFileSync(indexPath, html);
  // NSH precompresses the original shell before we add the release markers.
  writeFileSync(`${indexPath}.br`, brotliCompressSync(html));
  writeFileSync(`${indexPath}.gz`, gzipSync(html));
  writeFileSync(manifestPath, finalizeManifest(readFileSync(manifestPath, "utf8")));
  const summary = verifyWebBuild(distDir);

  console.log(
    `✓ apps/web/dist ready (${readdirSync(distDir).length} entries, ${summary.icons} manifest icons, theme ${summary.themeColor})`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  run();
}
