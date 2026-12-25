import { signal } from "nsh";
import type { WebSession } from "../app/api";

export interface SessionLoadOptions {
  getSession: () => Promise<WebSession["user"] | null>;
}

export function createSessionStore() {
  const user = signal<WebSession["user"] | null>(null);
  const ready = signal(false);
  let loading: Promise<void> | null = null;

  function load(options: SessionLoadOptions): Promise<void> {
    if (loading !== null) return loading;
    loading = (async () => {
      try {
        user.set(await options.getSession());
      } catch {
        // A failed session check leaves the app in its guest state.
      } finally {
        loading = null;
        ready.set(true);
      }
    })();
    return loading;
  }

  return {
    user,
    ready,
    load,
    reset(): void {
      user.set(null);
      ready.set(false);
    },
  };
}
