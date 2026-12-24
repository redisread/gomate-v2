/** Type declarations for the plain-JS page host (`apps/web/host.js`). */
export interface WebHost {
  call(name: string, args?: unknown): unknown;
}

/** Page globals the host reads; tests may pass a fake one. */
export interface WebHostEnvironment {
  indexedDB?: unknown;
  IDBKeyRange?: unknown;
  document?: {
    querySelector?: (selector: string) => { content: string } | null;
    documentElement?: { dataset?: Record<string, string> };
  };
  __gomateLocalStore?: unknown;
  location?: { href?: string };
}

/** nsh Web calls `createHost(player)`; the host reads `env` (page globals by default). */
export function createHost(player?: unknown, env?: WebHostEnvironment): WebHost;
