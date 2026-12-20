import { WorkerEntrypoint } from "cloudflare:workers";
import { runCron } from "./cron";
import type { Env } from "./env";
import { createApp } from "./http/app";

const publicApp = createApp("public");
const webApp = createApp("web");

/**
 * Public API entry: bearer opaque tokens only, never browser cookies.
 * Better Auth routes (/v1/auth/*) return 404 here (contract §0.1/§8).
 */
export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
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
 */
export class WebEntry extends WorkerEntrypoint<Env> {
  async fetch(request: Request): Promise<Response> {
    return webApp.fetch(request, this.env, this.ctx as ExecutionContext);
  }
}

// turborepo affected-build measurement (api only)
// sample 2
