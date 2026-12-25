// Packages the NSH Web app with `nsh package --target web`, applies the
// deterministic iOS/PWA head + manifest adjustments NSH does not emit itself,
// verifies the packaged icons/manifest, and lays the output plus static host
// files (_headers, /.well-known) into apps/web/dist.
import { spawnSync } from "node:child_process";
import {
  cpSync,
  copyFileSync,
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
import { buildSync } from "esbuild";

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
  out = out.replace(/\n?<link rel="icon"[^>]*>/g, "");
  out = out.replace(
    /\n?<meta (?:property="(?:og:[^"]+|twitter:[^"]+)"|name="twitter:[^"]+")[^>]*>/g,
    "",
  );
  out = out.replace(
    /<\/head>/,
    `<meta name="gomate-version" content="${version}">\n` +
      `<meta name="gomate-commit" content="${commit}">\n` +
      `<meta name="color-scheme" content="light dark">\n` +
      `<meta name="theme-color" content="${WARM_BACKGROUND}" media="(prefers-color-scheme: light)">\n` +
      `<meta name="theme-color" content="${WARM_DARK_BACKGROUND}" media="(prefers-color-scheme: dark)">\n` +
      `<link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48">\n` +
      `<link rel="icon" href="/favicon.svg" type="image/svg+xml">\n` +
      `<meta property="og:type" content="website">\n` +
      `<meta property="og:site_name" content="${APP_TITLE}">\n` +
      `<meta property="og:title" content="GoMate">\n` +
      `<meta property="og:description" content="发现同城地点，和有趣的人一起出发。">\n` +
      `<meta property="og:image" content="https://gomate.live/og-image.png">\n` +
      `<meta property="og:image:width" content="1200">\n` +
      `<meta property="og:image:height" content="630">\n` +
      `<meta name="twitter:card" content="summary_large_image">\n` +
      `<meta name="twitter:title" content="GoMate">\n` +
      `<meta name="twitter:description" content="发现同城地点，和有趣的人一起出发。">\n` +
      `<meta name="twitter:image" content="https://gomate.live/og-image.png">\n` +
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
  const icons = Array.isArray(manifest.icons) ? manifest.icons : [];
  const standard512 = icons.find(
    (icon) => icon?.sizes === "512x512" && icon?.purpose !== "maskable",
  );
  if (standard512) {
    standard512.purpose = "any";
    if (!icons.some((icon) => icon?.sizes === "512x512" && icon?.purpose === "maskable")) {
      icons.push({ ...standard512, purpose: "maskable" });
    }
  }
  manifest.icons = icons;
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

function resolveDistPath(distDir, webPath) {
  const clean = webPath.replace(/^\.\//, "").replace(/^\//, "");
  return join(distDir, clean);
}

const MAP_CSP =
  "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'; " +
  "script-src 'self'; style-src 'self' 'unsafe-inline'; " +
  "img-src 'self' data: blob: https://tiles.openfreemap.org; " +
  "connect-src 'self' https://tiles.openfreemap.org; worker-src 'self' blob:; font-src 'self' data:";

export function verifyMapBuild(distDir) {
  const required = ["map/index.html", "map/map.css", "map/map.js", "map/map-worker.cjs"];
  const problems = required
    .filter((path) => !existsSync(resolveDistPath(distDir, path)))
    .map((path) => `missing /${path}`);
  if (problems.length > 0) {
    throw new Error(`Map build verification failed:\n- ${problems.join("\n- ")}`);
  }
  const html = readFileSync(resolveDistPath(distDir, "map/index.html"), "utf8");
  const bundle = readFileSync(resolveDistPath(distDir, "map/map.js"), "utf8");
  if (statSync(resolveDistPath(distDir, "map/map-worker.cjs")).size === 0) {
    problems.push("map worker is empty");
  }
  if (!bundle.includes("tiles.openfreemap.org/styles/liberty")) {
    problems.push("map bundle is missing the light OpenFreeMap style");
  }
  if (!bundle.includes("tiles.openfreemap.org/styles/dark")) {
    problems.push("map bundle is missing the dark OpenFreeMap style");
  }
  if (!bundle.includes("webgl2")) problems.push("map bundle is missing WebGL2 fallback detection");
  if (!bundle.includes("/map/map-worker.cjs"))
    problems.push("map bundle is missing its worker URL");
  if (!html.includes('src="/map/map.js"')) problems.push("map page is missing its bundled script");
  if (!html.includes('href="/map/map.css"')) problems.push("map page is missing its stylesheet");
  if (problems.length > 0) {
    throw new Error(`Map build verification failed:\n- ${problems.join("\n- ")}`);
  }
  return { files: required, csp: MAP_CSP };
}

function buildMapAssets(webDir, distDir) {
  const mapDistDir = join(distDir, "map");
  mkdirSync(mapDistDir, { recursive: true });
  try {
    buildSync({
      entryPoints: [join(webDir, "map/map.js")],
      bundle: true,
      minify: true,
      outfile: join(mapDistDir, "map.js"),
      logLevel: "info",
    });
  } catch (error) {
    throw new Error(
      `Could not bundle /map with esbuild: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const maplibreWorker = join(
    webDir,
    "node_modules",
    "maplibre-gl",
    "dist",
    "maplibre-gl-worker.mjs",
  );
  if (!existsSync(maplibreWorker)) {
    throw new Error("MapLibre worker is missing from the installed package");
  }
  try {
    buildSync({
      entryPoints: [maplibreWorker],
      bundle: true,
      minify: true,
      format: "iife",
      outfile: join(mapDistDir, "map-worker.cjs"),
      logLevel: "info",
    });
  } catch (error) {
    throw new Error(
      `Could not bundle /map worker with esbuild: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const maplibreCss = join(webDir, "node_modules", "maplibre-gl", "dist", "maplibre-gl.css");
  if (!existsSync(maplibreCss))
    throw new Error("MapLibre CSS is missing from the installed package");
  copyFileSync(maplibreCss, join(mapDistDir, "maplibre-gl.css"));
  const css = readFileSync(resolveDistPath(distDir, "map/map.css"), "utf8");
  const maplibre = readFileSync(join(mapDistDir, "maplibre-gl.css"), "utf8");
  writeFileSync(resolveDistPath(distDir, "map/map.css"), `${maplibre}\n${css}`);
  rmSync(join(mapDistDir, "maplibre-gl.css"), { force: true });
  return verifyMapBuild(distDir);
}

function readPngInfo(filePath) {
  const bytes = readFileSync(filePath);
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (bytes.length < 26 || !bytes.subarray(0, 8).equals(signature)) {
    throw new Error(`${filePath}: not a PNG file`);
  }
  if (bytes.subarray(12, 16).toString("ascii") !== "IHDR") {
    throw new Error(`${filePath}: PNG does not start with IHDR`);
  }
  return {
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
    colorType: bytes[25],
  };
}

function readPngSize(filePath) {
  const { width, height } = readPngInfo(filePath);
  return { width, height };
}

function readIcoSizes(filePath) {
  const bytes = readFileSync(filePath);
  if (bytes.length < 6 || bytes.readUInt16LE(0) !== 0 || bytes.readUInt16LE(2) !== 1) {
    throw new Error(`${filePath}: invalid ICO header`);
  }
  const count = bytes.readUInt16LE(4);
  if (count === 0 || bytes.length < 6 + count * 16) {
    throw new Error(`${filePath}: invalid ICO directory`);
  }
  const sizes = [];
  for (let index = 0; index < count; index++) {
    const offset = 6 + index * 16;
    sizes.push([bytes[offset] || 256, bytes[offset + 1] || 256]);
  }
  return sizes;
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
  if (!html.includes('<link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48">')) {
    problems.push("missing multi-size favicon.ico link");
  }
  if (!html.includes('<link rel="icon" href="/favicon.svg" type="image/svg+xml">')) {
    problems.push("missing SVG favicon link");
  }
  if (/<link rel="icon" type="image\/png" sizes="32x32"/.test(html)) {
    problems.push("old NSH 32x32 PNG favicon link remains");
  }
  const faviconSvgPath = join(distDir, "favicon.svg");
  const faviconIcoPath = join(distDir, "favicon.ico");
  const ogImagePath = join(distDir, "og-image.png");
  if (!existsSync(faviconSvgPath)) problems.push("missing favicon.svg");
  else if (/<text\b/i.test(readFileSync(faviconSvgPath, "utf8"))) {
    problems.push("favicon.svg contains live text");
  }
  try {
    const sizes = readIcoSizes(faviconIcoPath);
    if (!sizes.some(([width, height]) => width === 16 && height === 16)) {
      problems.push("favicon.ico missing 16x16 entry");
    }
    if (!sizes.some(([width, height]) => width === 32 && height === 32)) {
      problems.push("favicon.ico missing 32x32 entry");
    }
  } catch (error) {
    problems.push(error instanceof Error ? error.message : String(error));
  }
  try {
    const { width, height, colorType } = readPngInfo(ogImagePath);
    if (width !== 1200 || height !== 630) problems.push("og-image.png is not 1200x630");
    if (colorType !== 2) problems.push("og-image.png must be an opaque RGB PNG");
  } catch (error) {
    problems.push(error instanceof Error ? error.message : String(error));
  }
  for (const tag of [
    '<meta property="og:type" content="website">',
    '<meta property="og:site_name" content="GoMate">',
    '<meta property="og:image" content="https://gomate.live/og-image.png">',
    '<meta property="og:image:width" content="1200">',
    '<meta property="og:image:height" content="630">',
    '<meta name="twitter:card" content="summary_large_image">',
    '<meta name="twitter:image" content="https://gomate.live/og-image.png">',
  ]) {
    if (!html.includes(tag)) problems.push(`missing social metadata: ${tag}`);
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
    const maskable512 = icons.find(
      (icon) => icon?.sizes === "512x512" && icon?.purpose === "maskable",
    );
    if (!maskable512) problems.push("manifest missing 512x512 maskable icon");
    const standard512 = icons.find((icon) => icon?.sizes === "512x512" && icon?.purpose === "any");
    if (!standard512) problems.push("manifest missing standard 512x512 icon");
    if (maskable512 && standard512 && maskable512.src !== standard512.src) {
      problems.push("maskable 512x512 icon does not reuse the standard icon");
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
  const mapSummary = buildMapAssets(webDir, distDir);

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
    `✓ apps/web/dist ready (${readdirSync(distDir).length} entries, ${summary.icons} manifest icons, /map ${mapSummary.files.length} files, theme ${summary.themeColor})`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  run();
}
