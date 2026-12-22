/** Type declarations for the plain-JS page host (`apps/web/host.js`). */
export interface WebHost {
  call(name: string, args?: unknown): unknown;
}

/** Page globals the host reads; tests may pass a fake one. */
export interface WebHostEnvironment {
  indexedDB?: unknown;
  IDBKeyRange?: unknown;
  document?: { documentElement?: { dataset?: Record<string, string> } };
  __gomateLocalStore?: unknown;
  location?: { href?: string };
}

export function createHost(env?: WebHostEnvironment): WebHost;
