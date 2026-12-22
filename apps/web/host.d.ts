/** Type declarations for the plain-JS page host (`apps/web/host.js`). */
export interface WebHost {
  call(name: string, args?: unknown): unknown;
}

export function createHost(): WebHost;
