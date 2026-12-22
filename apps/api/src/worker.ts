import { WorkerEntrypoint } from "cloudflare:workers";
import { runCron } from "./cron";
import type { Env } from "./env";
import { createApp, isPublicCachePath } from "./http/app";

declare global {
  namespace Cloudflare {
    interface GlobalProps {
      mainModule: typeof import("./worker");
    }
  }
}

const publicApp = createApp("public");
const webApp = createApp("web");

/**
 * Only the four viewer-independent public GETs are dispatched to the cached
 * PublicCache entrypoint. Gateway responses differ by request origin (media
 * URLs are expanded to absolute URLs at the response boundary), so the
 * loopback cache key includes the origin to keep each origin's URLs intact.
 */
function cachedPublicReadCacheKey(request: Request): string | null {
  if (request.method !== "GET") return null;
  const url = new URL(request.url);
  if (!isPublicCachePath(url.pathname)) return null;
  return `${url.origin}${url.pathname}${url.search}`;
}

/**
 * Public API entry: bearer opaque tokens only, never browser cookies.
 * Better Auth routes (/v1/auth/*) return 404 here (contract §0.1/§8).
 * Caching is disabled on this gateway entrypoint; only PublicCache consults
 * the Workers Cache.
 */
export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const cacheKey = cachedPublicReadCacheKey(request);
    if (cacheKey) {
      return ctx.exports.PublicCache.fetch(request, { cf: { cacheKey } });
    }
    return publicApp.fetch(request, env, ctx);
  },
  async scheduled(event: ScheduledController, env: Env, _ctx: ExecutionContext): Promise<void> {
    const summary = await runCron(env, event.scheduledTime ?? Date.now());
    if (summary.errors.length > 0) {
      console.error(`cron_summary ${summary.errors.join(",")}`);
    }
  },
} satisfies ExportedHandler<Env>;

/**
 * Internal Web entry: reachable only through the gomate-v2-web Service Binding
 * (entrypoint: "WebEntry"). Accepts the host-only HttpOnly cookie session and
 * proxies /v1/auth/* to Better Auth. Never exposed on the public API domain.
 * Caching is disabled on this gateway entrypoint; only PublicCache consults
 * the Workers Cache.
 */
export class WebEntry extends WorkerEntrypoint<Env> {
  async fetch(request: Request): Promise<Response> {
    const cacheKey = cachedPublicReadCacheKey(request);
    if (cacheKey) {
      return this.ctx.exports.PublicCache.fetch(request, { cf: { cacheKey } });
    }
    return webApp.fetch(request, this.env, this.ctx as ExecutionContext);
  }
}

/**
 * Cached entrypoint: Workers Cache sits in front of only this entrypoint and
 * stores the four public reads when the response carries the edge-only cache
 * headers. Served by the public app for both gateways.
 */
export class PublicCache extends WorkerEntrypoint<Env> {
  async fetch(request: Request): Promise<Response> {
    return publicApp.fetch(request, this.env, this.ctx as ExecutionContext);
  }
}
