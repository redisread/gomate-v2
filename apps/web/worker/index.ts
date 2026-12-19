/**
 * gomate-v2-web Worker: static assets + same-origin `/v1` proxy.
 *
 * - `/v1/*` and the two OAuth discovery paths are forwarded unchanged to the
 *   `gomate-v2-api` Service Binding with `redirect: "manual"`, so Better Auth
 *   redirects and `Set-Cookie` headers reach the browser untouched.
 * - Domain association files under `/.well-known/` are served from the static
 *   assets at their exact URLs and never forwarded to the API.
 * - Everything else is served by Workers Static Assets (SPA fallback for
 *   navigation requests), without invoking this Worker.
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

function problem(
  status: number,
  code: string,
  title: string,
  requestId: string,
  extra: Record<string, unknown> = {},
): Response {
  return new Response(
    JSON.stringify({
      type: `urn:gomate:problem:${code}`,
      title,
      status,
      code,
      request_id: requestId,
      ...extra,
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
    const requestId = request.headers.get("x-request-id") ?? `req_${crypto.randomUUID()}`;
    return problem(502, "internal_error", "Upstream unavailable", requestId);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname;

    if (pathname === "/v1" || pathname.startsWith("/v1/")) {
      return forwardToApi(request, env);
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
          // URL, without another pass through this Worker or the SPA fallback.
          const asset = await env.ASSETS.fetch(new Request(url.toString(), { method: request.method }));
          if (pathname === "/.well-known/apple-app-site-association") {
            // The extensionless AASA file has no MIME type by name; Apple
            // expects JSON.
            const headers = new Headers(asset.headers);
            headers.set("content-type", "application/json; charset=utf-8");
            return new Response(asset.body, { status: asset.status, headers });
          }
          return asset;
        } catch {
          const requestId = request.headers.get("x-request-id") ?? `req_${crypto.randomUUID()}`;
          return problem(404, "not_found", "Not found", requestId);
        }
      }
      const requestId = request.headers.get("x-request-id") ?? `req_${crypto.randomUUID()}`;
      return problem(404, "not_found", "Not found", requestId);
    }

    // `run_worker_first` routes only `/v1/*` and `/.well-known/*` here.
    const requestId = request.headers.get("x-request-id") ?? `req_${crypto.randomUUID()}`;
    return problem(404, "not_found", "Not found", requestId);
  },
};
