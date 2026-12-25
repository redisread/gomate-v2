/**
 * gomate-v2-web Worker: static assets + same-origin `/v1` proxy + strict SPA
 * fallback.
 *
 * - `/v1`, `/v1/*` and the two OAuth discovery paths are forwarded unchanged
 *   to the `gomate-v2-api` Service Binding with `redirect: "manual"`, so
 *   Better Auth redirects and `Set-Cookie` headers reach the browser
 *   untouched.
 * - Domain association files under `/.well-known/` are served from the static
 *   assets at their exact URLs and never forwarded to the API.
 * - Every other request first asks the static assets. Only an unmatched
 *   `GET`/`HEAD` whose last path segment has no extension and whose `Accept`
 *   contains `text/html` falls back to `/index.html` (no-cache); everything
 *   else gets a real Problem Details response.
 */

interface Fetcher {
  fetch(input: Request): Promise<Response>;
}

interface Env {
  API: Fetcher;
  ASSETS: Fetcher;
}

const OAUTH_DISCOVERY_PATHS = new Set([
  "/.well-known/oauth-authorization-server",
  "/.well-known/oauth-authorization-server/v1/auth",
]);

const DOMAIN_ASSOCIATION_PATHS = new Set([
  "/.well-known/apple-app-site-association",
  "/.well-known/assetlinks.json",
]);

const PROBLEM_JSON = "application/problem+json";
const MAP_CSP =
  "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'; " +
  "script-src 'self'; style-src 'self' 'unsafe-inline'; " +
  "img-src 'self' data: blob:; connect-src 'self'; worker-src 'self' blob:; font-src 'self' data:";

const MAP_IMMUTABLE_CACHE = "public, max-age=31536000, immutable";
const MAP_TILE_CACHE = "public, max-age=604800, stale-while-revalidate=86400";
const MAP_TILE_MISS_CACHE = "public, max-age=3600";
const MAP_FONT_CACHE = "public, max-age=2592000, immutable";
const MAP_FONT_MISS_CACHE = "public, max-age=3600";
const MAP_PLANET_CACHE = "public, max-age=3600";
const MAP_PLANET_URL = "https://tiles.openfreemap.org/planet";
const MAP_TILE_TEMPLATE_PREFIX = "https://tiles.openfreemap.org/planet/";
const MAP_FONT_URL_PREFIX = "https://tiles.openfreemap.org/fonts/";
const MAP_ALLOWED_FONTSTACKS = new Set(["Noto Sans Regular", "Noto Sans Bold"]);

const MAP_HASHED_SCRIPT = /^\/map\/map\.[0-9a-f]{10}\.js$/;
const MAP_HASHED_STYLE = /^\/map\/map\.[0-9a-f]{10}\.css$/;
const MAP_HASHED_WORKER = /^\/map\/map-worker\.[0-9a-f]{10}\.[a-z0-9]+$/;
const MAP_TILE_PATH = /^\/map\/tiles\/(\d+)\/(\d+)\/(\d+)\.pbf$/;
const MAP_FONT_PATH = /^\/map\/fonts\/([^/]+)\/(\d+-\d+)\.pbf$/;

interface EdgeCache {
  match(request: Request): Promise<Response | undefined>;
  put(request: Request, response: Response): Promise<void>;
}

function edgeCache(): EdgeCache | null {
  const store = (globalThis as { caches?: { default?: EdgeCache } }).caches;
  return store?.default ?? null;
}

function mapProxyHeaders(extra: Record<string, string> = {}): Headers {
  const headers = new Headers();
  headers.set("access-control-allow-origin", "*");
  headers.set("content-security-policy", MAP_CSP);
  headers.set("x-content-type-options", "nosniff");
  for (const [name, value] of Object.entries(extra)) headers.set(name, value);
  return headers;
}

function methodNotAllowed(): Response {
  return new Response(null, { status: 405, headers: { allow: "GET, HEAD" } });
}

async function cacheMatch(cache: EdgeCache | null, key: Request): Promise<Response | undefined> {
  if (!cache) return undefined;
  try {
    return await cache.match(key);
  } catch {
    return undefined;
  }
}

async function cachePut(cache: EdgeCache | null, key: Request, response: Response): Promise<void> {
  if (!cache) return;
  try {
    await cache.put(key, response);
  } catch {
    // A cache write failure must not fail the map response.
  }
}

async function resolvePlanetTemplate(cache: EdgeCache | null, origin: string): Promise<string> {
  const cacheKey = new Request(new URL("/map/.planet-tilejson", origin).toString(), {
    method: "GET",
  });
  const cached = await cacheMatch(cache, cacheKey);
  let text = cached ? await cached.text() : null;
  if (text === null) {
    let upstream: Response;
    try {
      upstream = await fetch(MAP_PLANET_URL, { headers: { accept: "application/json" } });
    } catch {
      throw new Error("planet unavailable");
    }
    if (!upstream.ok) throw new Error("planet unavailable");
    text = await upstream.text();
    await cachePut(
      cache,
      cacheKey,
      new Response(text, {
        status: 200,
        headers: { "content-type": "application/json", "cache-control": MAP_PLANET_CACHE },
      }),
    );
  }
  let template: unknown;
  try {
    const planet = JSON.parse(text) as { tiles?: unknown };
    template = Array.isArray(planet.tiles) ? planet.tiles[0] : undefined;
  } catch {
    throw new Error("invalid planet");
  }
  if (
    typeof template !== "string" ||
    !template.startsWith(MAP_TILE_TEMPLATE_PREFIX) ||
    !template.includes("{z}/{x}/{y}.pbf")
  ) {
    throw new Error("invalid planet template");
  }
  const parsed = new URL(template);
  if (parsed.protocol !== "https:" || parsed.hostname !== "tiles.openfreemap.org") {
    throw new Error("invalid planet template");
  }
  return template;
}

async function serveMapTile(
  request: Request,
  url: URL,
  match: RegExpExecArray,
  requestId: string,
): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") return methodNotAllowed();
  const z = Number(match[1]);
  const x = Number(match[2]);
  const y = Number(match[3]);
  if (z > 16 || x >= 2 ** z || y >= 2 ** z) {
    return problem(404, "not_found", "Not found", requestId);
  }
  const pathname = `/map/tiles/${z}/${x}/${y}.pbf`;
  const cache = edgeCache();
  const cacheKey = new Request(new URL(pathname, url.origin).toString(), { method: "GET" });
  const cached = await cacheMatch(cache, cacheKey);
  if (cached) {
    return request.method === "HEAD"
      ? new Response(null, { status: cached.status, headers: cached.headers })
      : cached;
  }
  let template: string;
  try {
    template = await resolvePlanetTemplate(cache, url.origin);
  } catch {
    return problem(502, "internal_error", "Map unavailable", requestId);
  }
  const upstreamUrl = template
    .replace("{z}", String(z))
    .replace("{x}", String(x))
    .replace("{y}", String(y));
  let upstream: Response;
  try {
    upstream = await fetch(upstreamUrl, { headers: { accept: "application/x-protobuf" } });
  } catch {
    return problem(502, "internal_error", "Map unavailable", requestId);
  }
  if (upstream.status === 204 || upstream.status === 404) {
    const headers = mapProxyHeaders({ "cache-control": MAP_TILE_MISS_CACHE });
    const miss = new Response(null, { status: 204, headers });
    await cachePut(cache, cacheKey, miss.clone());
    return miss;
  }
  if (!upstream.ok) {
    return problem(502, "internal_error", "Map unavailable", requestId);
  }
  const body = await upstream.arrayBuffer();
  const headers = mapProxyHeaders({
    "content-type": "application/x-protobuf",
    "cache-control": MAP_TILE_CACHE,
  });
  const response = new Response(body, { status: 200, headers });
  await cachePut(cache, cacheKey, response.clone());
  return request.method === "HEAD" ? new Response(null, { status: 200, headers }) : response;
}

async function serveMapFont(
  request: Request,
  url: URL,
  match: RegExpExecArray,
  requestId: string,
): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") return methodNotAllowed();
  let fontstack: string;
  try {
    fontstack = decodeURIComponent(match[1]);
  } catch {
    return problem(404, "not_found", "Not found", requestId);
  }
  const range = match[2];
  if (!MAP_ALLOWED_FONTSTACKS.has(fontstack) || !/^\d+-\d+$/.test(range)) {
    return problem(404, "not_found", "Not found", requestId);
  }
  const pathname = `/map/fonts/${encodeURIComponent(fontstack)}/${range}.pbf`;
  const cache = edgeCache();
  const cacheKey = new Request(new URL(pathname, url.origin).toString(), { method: "GET" });
  const cached = await cacheMatch(cache, cacheKey);
  if (cached) {
    return request.method === "HEAD"
      ? new Response(null, { status: cached.status, headers: cached.headers })
      : cached;
  }
  const upstreamUrl = `${MAP_FONT_URL_PREFIX}${encodeURIComponent(fontstack)}/${range}.pbf`;
  let upstream: Response;
  try {
    upstream = await fetch(upstreamUrl, { headers: { accept: "application/x-protobuf" } });
  } catch {
    return problem(502, "internal_error", "Map unavailable", requestId);
  }
  if (upstream.status === 204 || upstream.status === 404) {
    const headers = mapProxyHeaders({ "cache-control": MAP_FONT_MISS_CACHE });
    const miss = new Response(null, { status: 204, headers });
    await cachePut(cache, cacheKey, miss.clone());
    return miss;
  }
  if (!upstream.ok) {
    return problem(502, "internal_error", "Map unavailable", requestId);
  }
  const body = await upstream.arrayBuffer();
  const headers = mapProxyHeaders({
    "content-type": "application/x-protobuf",
    "cache-control": MAP_FONT_CACHE,
  });
  const response = new Response(body, { status: 200, headers });
  await cachePut(cache, cacheKey, response.clone());
  return request.method === "HEAD" ? new Response(null, { status: 200, headers }) : response;
}

function requestIdFor(request: Request): string {
  return request.headers.get("x-request-id") ?? `req_${crypto.randomUUID()}`;
}

function problem(status: number, code: string, title: string, requestId: string): Response {
  return new Response(
    JSON.stringify({
      type: `urn:gomate:problem:${code}`,
      title,
      status,
      code,
      request_id: requestId,
    }),
    {
      status,
      headers: {
        "content-type": PROBLEM_JSON,
        "cache-control": "no-store",
        "x-request-id": requestId,
      },
    },
  );
}

/**
 * Forwards the original Request — method, headers (Cookie, Origin,
 * Authorization, X-Request-Id) and body — and keeps redirects manual so
 * `Set-Cookie` and `Location` from the API's internal Web entry survive.
 */
async function forwardToApi(request: Request, env: Env): Promise<Response> {
  try {
    const forwarded = new Request(request, { redirect: "manual" });
    return await env.API.fetch(forwarded);
  } catch {
    return problem(502, "internal_error", "Upstream unavailable", requestIdFor(request));
  }
}

function lastSegmentHasExtension(pathname: string): boolean {
  const last = pathname.slice(pathname.lastIndexOf("/") + 1);
  return last.includes(".");
}

function acceptsHtml(request: Request): boolean {
  const accept = request.headers.get("accept");
  if (!accept) return false;
  return accept.split(",").some((part) => {
    const [type] = part.split(";");
    return type.trim().toLowerCase() === "text/html";
  });
}

function isSpaNavigation(request: Request, pathname: string): boolean {
  if (request.method !== "GET" && request.method !== "HEAD") return false;
  if (lastSegmentHasExtension(pathname)) return false;
  return acceptsHtml(request);
}

async function serveSpaShell(
  request: Request,
  url: URL,
  env: Env,
  requestId: string,
): Promise<Response> {
  const shell = await env.ASSETS.fetch(
    new Request(new URL("/index.html", url).toString(), { method: request.method }),
  );
  if (!shell.ok) {
    return problem(404, "not_found", "Not found", requestId);
  }
  const headers = new Headers(shell.headers);
  // `/index.html` is `no-cache` in `_headers`; set it explicitly as well so
  // the SPA shell is never cached as immutable.
  headers.set("cache-control", "no-cache");
  headers.set("x-request-id", headers.get("x-request-id") ?? requestId);
  return new Response(shell.body, { status: 200, headers });
}

function isMapRequest(pathname: string): boolean {
  return pathname === "/map" || pathname === "/map/" || pathname.startsWith("/map/");
}

async function serveMapAsset(
  request: Request,
  url: URL,
  env: Env,
  requestId: string,
): Promise<Response> {
  const pathname =
    url.pathname === "/map" || url.pathname === "/map/" ? "/map/index.html" : url.pathname;
  const asset = await env.ASSETS.fetch(
    new Request(new URL(pathname, url).toString(), { method: request.method }),
  );
  if (!asset.ok) return problem(404, "not_found", "Not found", requestId);
  const headers = new Headers(asset.headers);
  headers.set("content-security-policy", MAP_CSP);
  if (MAP_HASHED_WORKER.test(pathname)) {
    // MapLibre loads a `.cjs` worker classically; inside NSH's sandboxed
    // WebView iframe (opaque origin) it fetches the script and wraps it in a
    // Blob worker, so it needs a JS content type and CORS for that one file.
    headers.set("content-type", "text/javascript; charset=utf-8");
    headers.set("access-control-allow-origin", "*");
  }
  if (
    MAP_HASHED_SCRIPT.test(pathname) ||
    MAP_HASHED_STYLE.test(pathname) ||
    MAP_HASHED_WORKER.test(pathname)
  ) {
    headers.set("cache-control", MAP_IMMUTABLE_CACHE);
  } else if (pathname === "/map/index.html") {
    headers.set("cache-control", "no-cache");
  }
  headers.set("x-content-type-options", "nosniff");
  headers.set("x-request-id", headers.get("x-request-id") ?? requestId);
  return new Response(asset.body, { status: asset.status, headers });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname;
    const requestId = requestIdFor(request);

    if (pathname === "/v1" || pathname.startsWith("/v1/")) {
      return forwardToApi(request, env);
    }

    if (pathname.startsWith("/map/tiles/")) {
      const match = MAP_TILE_PATH.exec(pathname);
      if (!match) return problem(404, "not_found", "Not found", requestId);
      return serveMapTile(request, url, match, requestId);
    }

    if (pathname.startsWith("/map/fonts/")) {
      const match = MAP_FONT_PATH.exec(pathname);
      if (!match) return problem(404, "not_found", "Not found", requestId);
      return serveMapFont(request, url, match, requestId);
    }

    if (isMapRequest(pathname)) {
      return serveMapAsset(request, url, env, requestId);
    }

    if (pathname.startsWith("/.well-known/")) {
      if (OAUTH_DISCOVERY_PATHS.has(pathname)) {
        return forwardToApi(request, env);
      }
      if (DOMAIN_ASSOCIATION_PATHS.has(pathname)) {
        if (request.method !== "GET" && request.method !== "HEAD") {
          return new Response(null, { status: 405, headers: { allow: "GET, HEAD" } });
        }
        try {
          // The ASSETS binding reads the static asset directly, at the exact
          // URL, without the SPA fallback.
          const asset = await env.ASSETS.fetch(
            new Request(url.toString(), { method: request.method }),
          );
          if (!asset.ok) {
            return problem(404, "not_found", "Not found", requestId);
          }
          if (pathname === "/.well-known/apple-app-site-association") {
            // The extensionless AASA file has no MIME type by name; Apple
            // expects JSON.
            const headers = new Headers(asset.headers);
            headers.set("content-type", "application/json; charset=utf-8");
            return new Response(asset.body, { status: asset.status, headers });
          }
          return asset;
        } catch {
          return problem(404, "not_found", "Not found", requestId);
        }
      }
      return problem(404, "not_found", "Not found", requestId);
    }

    const asset = await env.ASSETS.fetch(request);
    if (asset.status !== 404) {
      return asset;
    }

    if (isSpaNavigation(request, pathname)) {
      return serveSpaShell(request, url, env, requestId);
    }

    return problem(404, "not_found", "Not found", requestId);
  },
};
