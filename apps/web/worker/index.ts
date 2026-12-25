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
  "img-src 'self' data: blob: https://tiles.openfreemap.org; " +
  "connect-src 'self' https://tiles.openfreemap.org; worker-src 'self' blob:; font-src 'self' data:";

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
  if (pathname === "/map/map-worker.cjs") {
    // MapLibre loads a `.cjs` worker classically; inside NSH's sandboxed
    // WebView iframe (opaque origin) it fetches the script and wraps it in a
    // Blob worker, so it needs a JS content type and CORS for that one file.
    headers.set("content-type", "text/javascript; charset=utf-8");
    headers.set("access-control-allow-origin", "*");
  }
  if (pathname === "/map" || pathname === "/map/" || pathname === "/map/index.html") {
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
