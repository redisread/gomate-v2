/**
 * `LocalStore` backed by the browser's IndexedDB (task #76, PR 3).
 *
 * The nsh Web runtime runs the app's JS in a sandbox realm without
 * `indexedDB`; IndexedDB lives in the page's main world, behind
 * `apps/web/host.js` (`capabilities.host`). This module is the app-side
 * bridge: one database per signed-in user (`gomate-local:<userId>`), one
 * object store `records` keyed by `[ns, k]`, values encoded as JSON text.
 * The page host owns the IndexedDB connection and transactions; every call
 * crosses `host.call` and returns plain JSON.
 *
 * When the host bridge or IndexedDB is unavailable (private mode, old
 * browser, tests without a host), the Web host falls back to an in-memory
 * store so the session keeps working without persistence.
 */

import { host } from "nsh";
import { createMemoryStore } from "./memory-store";
import type { LocalRecord, LocalScanOptions, LocalStore, LocalTable, LocalWriteOp } from "./store";
import type { LocalStoreHandle, LocalStoreHost } from "./client";

const DB_PREFIX = "gomate-local:";

export interface WebLocalStoreBridge {
  call(name: string, args?: unknown): Promise<unknown>;
}

export interface IdbLocalStore extends LocalStore {
  /** Closes the connection and deletes this user's database. */
  destroy(): Promise<void>;
}

export interface IdbLocalStoreOptions {
  userId: string;
  bridge: WebLocalStoreBridge;
}

export interface WebLocalStoreHostOptions {
  /** Defaults to the nsh `host.call` bridge; tests may inject a fake. */
  bridge?: WebLocalStoreBridge | null;
}

export function webLocalStoreDatabaseName(userId: string): string {
  return `${DB_PREFIX}${userId}`;
}

function encodeValue(value: unknown): string {
  const raw = JSON.stringify(value);
  if (raw === undefined) throw new Error("idb-store: value is not JSON-serializable");
  return raw;
}

function decodeRecord<T>(item: unknown): LocalRecord<T> {
  if (typeof item !== "object" || item === null) {
    throw new Error("idb-store: invalid record from host");
  }
  const record = item as { key?: unknown; v?: unknown };
  if (typeof record.key !== "string" || typeof record.v !== "string") {
    throw new Error("idb-store: invalid record from host");
  }
  return { key: record.key, value: JSON.parse(record.v) as T };
}

/**
 * Opens the signed-in user's IndexedDB database through the page host.
 * Caller must close/destroy via `destroy()` when the session ends.
 */
export async function openIdbLocalStore(options: IdbLocalStoreOptions): Promise<IdbLocalStore> {
  const { userId, bridge } = options;
  const name = webLocalStoreDatabaseName(userId);
  const call = (op: string, args: Record<string, unknown>): Promise<unknown> =>
    bridge.call(op, args);

  await call("idb.open", { name });

  const store: IdbLocalStore = {
    async get<T>(table: LocalTable, key: string): Promise<T | null> {
      const result = (await call("idb.get", { name, table, key })) as { v?: unknown } | null;
      const raw = result !== null && typeof result === "object" ? result.v : null;
      if (typeof raw !== "string") return null;
      return JSON.parse(raw) as T;
    },

    async put(table: LocalTable, key: string, value: unknown): Promise<void> {
      const v = encodeValue(value);
      await call("idb.put", { name, table, key, v });
    },

    async delete(table: LocalTable, key: string): Promise<void> {
      await call("idb.delete", { name, table, key });
    },

    async scan<T>(
      table: LocalTable,
      scanOptions: LocalScanOptions = {},
    ): Promise<LocalRecord<T>[]> {
      if (scanOptions.limit !== undefined && scanOptions.limit <= 0) return [];
      const result = (await call("idb.scan", {
        name,
        table,
        options: scanOptions,
      })) as { items?: unknown } | null;
      const items =
        result !== null && typeof result === "object" && Array.isArray(result.items)
          ? result.items
          : [];
      return items.map((item) => decodeRecord<T>(item));
    },

    async batch(ops: LocalWriteOp[]): Promise<void> {
      if (ops.length === 0) return;
      const encoded = ops.map((op) =>
        op.type === "put"
          ? { type: "put", table: op.table, key: op.key, v: encodeValue(op.value) }
          : { type: "delete", table: op.table, key: op.key },
      );
      await call("idb.batch", { name, ops: encoded });
    },

    async clear(): Promise<void> {
      await call("idb.clear", { name });
    },

    async destroy(): Promise<void> {
      await call("idb.destroy", { name });
    },
  };
  return store;
}

const defaultBridge: WebLocalStoreBridge = {
  call(name, args) {
    return host.call(name, args);
  },
};

/**
 * Web host for `GoMateApp`: opens IndexedDB through the page host per user,
 * or a fresh in-memory store when the bridge/IndexedDB is unavailable
 * (private mode, unsupported browser) so the app keeps working for the
 * session.
 */
export function createWebLocalStoreHost(options: WebLocalStoreHostOptions = {}): LocalStoreHost {
  const bridge = options.bridge === undefined ? defaultBridge : options.bridge;
  return {
    async open(userId: string): Promise<LocalStoreHandle> {
      if (bridge !== null) {
        try {
          const store = await openIdbLocalStore({ userId, bridge });
          return {
            store,
            async destroy(): Promise<void> {
              await store.destroy();
            },
          };
        } catch {
          // Fall back to memory below.
        }
      }
      const memory = createMemoryStore();
      let destroyed = false;
      return {
        store: memory,
        async destroy(): Promise<void> {
          if (destroyed) return;
          destroyed = true;
          await memory.clear();
        },
      };
    },
  };
}
