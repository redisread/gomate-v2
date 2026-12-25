// Node test runner checks for the web build post-processing and assets.
// Run with `node --test scripts/build.test.mjs` from apps/web.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  APP_TITLE,
  HTML_LANG,
  WARM_BACKGROUND,
  WARM_DARK_BACKGROUND,
  finalizeIndexHtml,
  finalizeManifest,
  verifyMapBuild,
  verifyWebBuild,
} from "./build.mjs";

const scriptsDir = dirname(fileURLToPath(import.meta.url));
const webDir = resolve(scriptsDir, "..");

const NSH_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="color-scheme" content="light dark">
<meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#000000" media="(prefers-color-scheme: dark)">
<title>GoMate</title>
<link rel="manifest" href="/manifest.webmanifest">
<link rel="icon" type="image/png" sizes="32x32" href="/icons/32.aaa.png">
<link rel="apple-touch-icon" href="/icons/180.bbb.png">
</head>
<body></body>
</html>
`;

test("release markers are unique, deterministic and safe in HTML", () => {
  const commit = "a".repeat(40);
  const html = finalizeIndexHtml(finalizeIndexHtml(NSH_HTML), "0.1.0-rc.1", commit);
  assert.ok(html.includes('<meta name="gomate-version" content="0.1.0-rc.1">'));
  assert.ok(html.includes(`<meta name="gomate-commit" content="${commit}">`));
  assert.equal(html.match(/name="gomate-version"/g).length, 1);
  assert.equal(finalizeIndexHtml(html, "0.1.0-rc.1", commit), html);
  assert.throws(() => finalizeIndexHtml(NSH_HTML, '"><script>'));
  assert.throws(() => finalizeIndexHtml(NSH_HTML, "0.1.0", "short"));
});

const NSH_MANIFEST = JSON.stringify({
  id: "com.gomate.web",
  name: "GoMate",
  short_name: "GoMate",
  start_url: "./",
  scope: "./",
  display: "standalone",
  background_color: "#ffffff",
  theme_color: "#ffffff",
  icons: [
    { src: "/icons/192.ccc.png", sizes: "192x192", type: "image/png" },
    { src: "/icons/512.ddd.png", sizes: "512x512", type: "image/png" },
  ],
});

function pngHeader(width, height) {
  const bytes = Buffer.alloc(26);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes, 0);
  bytes.writeUInt32BE(13, 8);
  bytes.write("IHDR", 12, "ascii");
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  bytes[24] = 8;
  bytes[25] = 2;
  return bytes;
}

test("apps/web/icon.png is a 1024 square opaque PNG", () => {
  const bytes = readFileSync(join(webDir, "icon.png"));
  assert.deepEqual(
    bytes.subarray(0, 8),
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  );
  assert.equal(bytes.subarray(12, 16).toString("ascii"), "IHDR");
  assert.equal(bytes.readUInt32BE(16), 1024);
  assert.equal(bytes.readUInt32BE(20), 1024);
  assert.equal(bytes[24], 8, "bit depth");
  assert.equal(bytes[25], 2, "RGB colour type without alpha (opaque canvas)");
  assert.ok(bytes.length > 1024, "icon should contain image data");
});

test("finalizeIndexHtml sets zh-CN, light/dark warm theme-colors and iOS standalone meta", () => {
  const html = finalizeIndexHtml(NSH_HTML);
  assert.match(html, new RegExp(`<html lang="${HTML_LANG}">`));
  assert.match(html, /<meta name="color-scheme" content="light dark">/);
  assert.equal(html.match(/<meta name="theme-color"/g)?.length, 2);
  assert.ok(
    html.includes(
      `<meta name="theme-color" content="${WARM_BACKGROUND}" media="(prefers-color-scheme: light)">`,
    ),
  );
  assert.ok(
    html.includes(
      `<meta name="theme-color" content="${WARM_DARK_BACKGROUND}" media="(prefers-color-scheme: dark)">`,
    ),
  );
  assert.ok(!html.includes("#ffffff"));
  assert.ok(!html.includes("#000000"));
  assert.ok(html.includes('<meta name="apple-mobile-web-app-capable" content="yes">'));
  assert.ok(html.includes('<meta name="apple-mobile-web-app-status-bar-style" content="default">'));
  assert.ok(html.includes(`<meta name="apple-mobile-web-app-title" content="${APP_TITLE}">`));
  assert.ok(html.includes('<meta name="mobile-web-app-capable" content="yes">'));
  // Packaged manifest and touch icon survive. Favicon and social metadata are
  // owned by this post-processor and stay stable on repeated runs.
  assert.ok(html.includes('<link rel="manifest" href="/manifest.webmanifest">'));
  assert.ok(html.includes('<link rel="apple-touch-icon" href="/icons/180.bbb.png">'));
  assert.ok(html.includes('<link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48">'));
  assert.ok(html.includes('<link rel="icon" href="/favicon.svg" type="image/svg+xml">'));
  assert.ok(!html.includes('<link rel="icon" type="image/png" sizes="32x32"'));
  assert.ok(html.includes('<meta property="og:image" content="https://gomate.live/og-image.png">'));
  assert.ok(html.includes('<meta name="twitter:card" content="summary_large_image">'));
  assert.equal(finalizeIndexHtml(html), html, "post-processing is idempotent");

  // Input without a color-scheme meta still gets light dark.
  const bare = NSH_HTML.replace(/<meta name="color-scheme"[^>]*>\n/, "");
  assert.match(finalizeIndexHtml(bare), /<meta name="color-scheme" content="light dark">/);
  assert.equal(finalizeIndexHtml(finalizeIndexHtml(bare)), finalizeIndexHtml(bare));
});

test("finalizeManifest keeps icons and sets warm colors", () => {
  const manifest = JSON.parse(finalizeManifest(NSH_MANIFEST));
  assert.equal(manifest.background_color, WARM_BACKGROUND);
  assert.equal(manifest.theme_color, WARM_BACKGROUND);
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.icons.length, 3);
  assert.equal(manifest.icons[0].src, "/icons/192.ccc.png");
  assert.equal(manifest.icons[1].purpose, "any");
  assert.deepEqual(manifest.icons[2], {
    src: "/icons/512.ddd.png",
    sizes: "512x512",
    type: "image/png",
    purpose: "maskable",
  });
  assert.ok(finalizeManifest(NSH_MANIFEST).endsWith("\n"));
});

test("verifyWebBuild accepts a complete site and rejects missing icons", () => {
  const dist = mkdtempSync(join(tmpdir(), "gomate-web-build-"));
  try {
    writeFileSync(join(dist, "index.html"), finalizeIndexHtml(NSH_HTML));
    writeFileSync(join(dist, "manifest.webmanifest"), finalizeManifest(NSH_MANIFEST));
    mkdirSync(join(dist, "icons"), { recursive: true });
    writeFileSync(join(dist, "icons", "32.aaa.png"), pngHeader(32, 32));
    writeFileSync(join(dist, "icons", "180.bbb.png"), pngHeader(180, 180));
    writeFileSync(join(dist, "icons", "192.ccc.png"), pngHeader(192, 192));
    writeFileSync(join(dist, "icons", "512.ddd.png"), pngHeader(512, 512));
    writeFileSync(join(dist, "favicon.svg"), readFileSync(join(webDir, "static", "favicon.svg")));
    writeFileSync(join(dist, "favicon.ico"), readFileSync(join(webDir, "static", "favicon.ico")));
    writeFileSync(join(dist, "og-image.png"), readFileSync(join(webDir, "static", "og-image.png")));

    const summary = verifyWebBuild(dist);
    assert.equal(summary.icons, 3);
    assert.equal(summary.themeColor, WARM_BACKGROUND);

    // A manifest without icons (what missing nsh.json icon produced) fails.
    writeFileSync(
      join(dist, "manifest.webmanifest"),
      JSON.stringify({ ...JSON.parse(finalizeManifest(NSH_MANIFEST)), icons: [] }),
    );
    assert.throws(() => verifyWebBuild(dist), /manifest has no icons/);

    // A wrong-sized icon file fails against its manifest size.
    writeFileSync(
      join(dist, "manifest.webmanifest"),
      finalizeManifest(
        JSON.stringify({
          ...JSON.parse(NSH_MANIFEST),
          icons: [{ src: "/icons/32.aaa.png", sizes: "512x512", type: "image/png" }],
        }),
      ),
    );
    assert.throws(() => verifyWebBuild(dist), /expected 512x512, got 32x32/);
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

test("wrangler.jsonc keeps workers.dev, selective Worker-first routing and strict 404 handling", () => {
  const raw = readFileSync(join(webDir, "wrangler.jsonc"), "utf8").replace(/^\s*\/\/.*$/gm, "");
  const config = JSON.parse(raw);
  assert.equal(config.workers_dev, true);
  assert.equal(config.observability.enabled, true);
  assert.deepEqual(config.routes, [{ pattern: "gomate.live", custom_domain: true }]);
  assert.equal(config.assets.directory, "./dist");
  assert.equal(config.assets.binding, "ASSETS");
  assert.equal(config.assets.not_found_handling, "none");
  assert.deepEqual(config.assets.run_worker_first, ["/v1/*", "/.well-known/*", "/map", "/map/*"]);
  assert.deepEqual(config.services, [
    { binding: "API", service: "gomate-v2-api", entrypoint: "WebEntry" },
  ]);

  const preview = config.env.preview;
  assert.equal(preview.name, "gomate-v2-web-preview");
  assert.equal(preview.workers_dev, true);
  assert.equal(preview.observability.enabled, true);
  assert.deepEqual(preview.routes, [{ pattern: "web-preview.gomate.live", custom_domain: true }]);
  assert.deepEqual(preview.services, [
    { binding: "API", service: "gomate-v2-api-preview", entrypoint: "WebEntry" },
  ]);
});

test("static/_headers keeps manifest revalidated and hashed icons immutable", () => {
  const headers = readFileSync(join(webDir, "static", "_headers"), "utf8");
  assert.match(headers, /\/manifest\.webmanifest\n {2}Cache-Control: no-cache/);
  assert.match(headers, /\/icons\/\*\n {2}Cache-Control: public, max-age=31536000, immutable/);
  assert.match(
    headers,
    /\/map\/map\.\*\.js\n {2}Cache-Control: public, max-age=31536000, immutable/,
  );
  assert.match(
    headers,
    /\/map\/map\.\*\.css\n {2}Cache-Control: public, max-age=31536000, immutable/,
  );
  assert.match(
    headers,
    /\/map\/map-worker\.\*\n {2}Cache-Control: public, max-age=31536000, immutable/,
  );
});

function mapHash(bytes) {
  return createHash("sha256").update(bytes).digest("hex").slice(0, 10);
}

function writeMapDist({
  workerExtension = "cjs",
  worker = "self.onmessage = () => {};",
  scriptBody,
  styleBody = "#map{}",
  htmlTransform,
} = {}) {
  const dist = mkdtempSync(join(tmpdir(), "gomate-map-build-"));
  const mapDir = join(dist, "map");
  mkdirSync(mapDir, { recursive: true });
  const workerName = `map-worker.${mapHash(Buffer.from(worker))}.${workerExtension}`;
  const script = scriptBody ?? `webgl2 localIdeographFontFamily /map/${workerName}`;
  const scriptName = `map.${mapHash(Buffer.from(script))}.js`;
  const styleName = `map.${mapHash(Buffer.from(styleBody))}.css`;
  writeFileSync(join(mapDir, workerName), worker);
  writeFileSync(join(mapDir, scriptName), script);
  writeFileSync(join(mapDir, styleName), styleBody);
  let html =
    "<!doctype html><html><head>" +
    `<link rel="preload" as="script" href="/map/${scriptName}">` +
    `<link rel="preload" as="fetch" crossorigin href="/map/${workerName}">` +
    `<link rel="stylesheet" href="/map/${styleName}">` +
    `</head><body><main id="map"></main><script src="/map/${scriptName}"></script></body></html>`;
  if (htmlTransform) html = htmlTransform({ html, scriptName, styleName, workerName });
  writeFileSync(join(mapDir, "index.html"), html);
  return { dist, mapDir, scriptName, styleName, workerName };
}

test("the self-hosted map artifact uses content-hashed assets, preloads and immutable-safe paths", () => {
  const { dist, mapDir, scriptName, styleName, workerName } = writeMapDist();
  try {
    const mapBuild = verifyMapBuild(dist);
    assert.deepEqual(mapBuild.files, [
      "map/index.html",
      `map/${scriptName}`,
      `map/${styleName}`,
      `map/${workerName}`,
    ]);
    assert.match(scriptName, /^map\.[0-9a-f]{10}\.js$/);
    assert.match(styleName, /^map\.[0-9a-f]{10}\.css$/);
    assert.match(workerName, /^map-worker\.[0-9a-f]{10}\.cjs$/);
    assert.match(mapBuild.csp, /frame-ancestors 'self'/);
    assert.match(mapBuild.csp, /connect-src 'self'/);
    assert.doesNotMatch(mapBuild.csp, /tiles\.openfreemap\.org/);

    // The verifier discovers the worker by its hashed name instead of hardcoding `.cjs`.
    const alternate = writeMapDist({ workerExtension: "mjs" });
    try {
      const alternateBuild = verifyMapBuild(alternate.dist);
      assert.equal(alternateBuild.files[3], `map/${alternate.workerName}`);
      assert.match(alternate.workerName, /^map-worker\.[0-9a-f]{10}\.mjs$/);
    } finally {
      rmSync(alternate.dist, { recursive: true, force: true });
    }

    writeFileSync(join(mapDir, workerName), "");
    assert.throws(() => verifyMapBuild(dist), /map worker is empty/);
    writeFileSync(join(mapDir, workerName), "self.onmessage = () => {};");
    rmSync(join(mapDir, workerName));
    assert.throws(() => verifyMapBuild(dist), /missing hashed map worker/);
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }

  const noScript = writeMapDist();
  try {
    rmSync(join(noScript.mapDir, noScript.scriptName));
    assert.throws(() => verifyMapBuild(noScript.dist), /missing hashed map script/);
  } finally {
    rmSync(noScript.dist, { recursive: true, force: true });
  }

  const stale = writeMapDist();
  try {
    writeFileSync(join(stale.mapDir, "map.js"), "stale");
    assert.throws(() => verifyMapBuild(stale.dist), /unhashed map asset remains: \/map\/map\.js/);
  } finally {
    rmSync(stale.dist, { recursive: true, force: true });
  }

  const missingWorkerUrl = writeMapDist({ scriptBody: "webgl2 localIdeographFontFamily" });
  try {
    assert.throws(
      () => verifyMapBuild(missingWorkerUrl.dist),
      /map bundle is missing its worker URL/,
    );
  } finally {
    rmSync(missingWorkerUrl.dist, { recursive: true, force: true });
  }

  const remoteStyle = writeMapDist({
    scriptBody:
      "webgl2 localIdeographFontFamily https://tiles.openfreemap.org/styles/liberty {worker}",
  });
  try {
    // The placeholder is not the real hashed worker path; the remote style check must still fire.
    assert.throws(() => verifyMapBuild(remoteStyle.dist), /remote OpenFreeMap style/);
  } finally {
    rmSync(remoteStyle.dist, { recursive: true, force: true });
  }

  const missingPreload = writeMapDist({
    htmlTransform: ({ html, scriptName }) =>
      html.replace(`<link rel="preload" as="script" href="/map/${scriptName}">`, ""),
  });
  try {
    assert.throws(() => verifyMapBuild(missingPreload.dist), /script preload/);
  } finally {
    rmSync(missingPreload.dist, { recursive: true, force: true });
  }

  const missingWorkerPreload = writeMapDist({
    htmlTransform: ({ html, workerName }) =>
      html.replace(`<link rel="preload" as="fetch" crossorigin href="/map/${workerName}">`, ""),
  });
  try {
    assert.throws(() => verifyMapBuild(missingWorkerPreload.dist), /crossorigin worker preload/);
  } finally {
    rmSync(missingWorkerPreload.dist, { recursive: true, force: true });
  }

  const mismatched = writeMapDist();
  try {
    writeFileSync(
      join(mismatched.mapDir, mismatched.scriptName),
      "webgl2 localIdeographFontFamily /map/" + mismatched.workerName + " tampered",
    );
    assert.throws(() => verifyMapBuild(mismatched.dist), /does not match its content/);
  } finally {
    rmSync(mismatched.dist, { recursive: true, force: true });
  }
});

test("Web CSP limits remote images and keeps /v1 requests same-origin", () => {
  const headers = readFileSync(join(webDir, "static", "_headers"), "utf8");
  const csp = headers.match(/^  Content-Security-Policy: (.+)$/m)?.[1];
  assert.ok(csp);
  assert.deepEqual(csp.match(/img-src ([^;]+)/)?.[1].split(/\s+/), [
    "'self'",
    "blob:",
    "data:",
    "https://api.gomate.live",
    "https://cos.gomate.live",
    "https://images.unsplash.com",
  ]);
  assert.deepEqual(csp.match(/connect-src [^;]+/g), ["connect-src 'self'"]);
  assert.match(headers, /\/map\n  Content-Security-Policy: .*frame-ancestors 'self'/);
  assert.match(
    headers,
    /\/map\/\*\n  Content-Security-Policy: .*frame-ancestors 'self';.*connect-src 'self';/,
  );
  assert.doesNotMatch(headers, /tiles\.openfreemap\.org/);
  assert.match(headers, /\/map\n(?:.*\n)*  Cache-Control: no-cache/);
  assert.match(headers, /\/map\/index\.html\n  Cache-Control: no-cache/);
});

test("mobile allows only the production Web, API and cover image hosts", () => {
  for (const app of ["mobile"]) {
    const manifest = JSON.parse(readFileSync(join(webDir, "..", app, "nsh.json"), "utf8"));
    assert.deepEqual(manifest.capabilities.network.hosts, [
      "gomate.live",
      "api.gomate.live",
      "cos.gomate.live",
      "images.unsplash.com",
    ]);
    assert.deepEqual(manifest.capabilities.webview.hosts, [
      "gomate.live",
      "web-preview.gomate.live",
      "localhost",
      "127.0.0.1",
    ]);
  }
});
