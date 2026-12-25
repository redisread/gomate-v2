/**
 * In-memory stand-in for the page host's `idb.*` functions in app tests
 * (`nsh/test` `host.handlers`) or as a `WebLocalStoreBridge`. It reuses the
 * real page host (`host.js`) and fake IndexedDB (`scripts/fake-idb.mjs`) with
 * call/marker recording, so tests exercise the app-side bridge and host
 * protocol rather than a second copy of either.
 */

import { createHost } from "../host.js";
import { createFakeIdb } from "../scripts/fake-idb.mjs";

export interface FakeLocalStoreMark {
  state: string;
  reason: string;
  message?: string;
}

export interface FakeIdbHost {
  handlers: Record<string, (args: unknown) => unknown>;
  calls: { name: string; args: unknown }[];
  marks: FakeLocalStoreMark[];
  databaseNames(): string[];
  storedKeys(name: string, table: string): string[];
}

export interface FakeIdbHostOptions {
  /**
   * Makes `idb.open` fail: `true` fails like an unexpected open error, a
   * string fails with that exact message (a `gomate-local-store:<code>: …`
   * message mirrors the page host's coded errors).
   */
  failOpen?: boolean | string;
  /** Makes `idb.open` answer with this value instead of `{ opened: true }`. */
  openResult?: unknown;
}

const HANDLERS = [
  "idb.open",
  "idb.get",
  "idb.put",
  "idb.delete",
  "idb.scan",
  "idb.batch",
  "idb.clear",
  "idb.destroy",
  "localStore.mark",
] as const;

export function createFakeIdbHost(options: FakeIdbHostOptions = {}): FakeIdbHost {
  const fake = createFakeIdb();
  const pageHost = createHost(undefined, {
    indexedDB: fake.factory,
    IDBKeyRange: fake.keyRange,
    document: { documentElement: { dataset: {} } },
  });
  const calls: { name: string; args: unknown }[] = [];
  const marks: FakeLocalStoreMark[] = [];
  const handlers: FakeIdbHost["handlers"] = {};

  for (const name of HANDLERS) {
    handlers[name] = async (args) => {
      calls.push({ name, args });
      if (name === "idb.open") {
        if (typeof options.failOpen === "string") throw new Error(options.failOpen);
        if (options.failOpen === true) {
          throw new Error("gomate-local-store:open-failed: indexedDB open failed (fake)");
        }
        if (options.openResult !== undefined) return options.openResult;
      }
      const result = await pageHost.call(name, args);
      if (name === "localStore.mark") {
        const info = args as Record<string, unknown>;
        marks.push({
          state: String(info.state),
          reason: String(info.reason),
          ...(typeof info.message === "string" ? { message: info.message } : {}),
        });
      }
      return result;
    };
  }

  return {
    handlers,
    calls,
    marks,
    databaseNames: () => fake.databaseNames(),
    storedKeys(name: string, table: string): string[] {
      const store = fake.databases.get(name)?.stores.get("records");
      if (store === undefined) return [];
      return [...store.records.values()]
        .filter((record) => record.ns === table)
        .map((record) => record.k)
        .sort();
    },
  };
}
