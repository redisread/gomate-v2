/**
 * `LocalStore` backed by the browser's IndexedDB (task #76, PR 3; robustness
 * in #78).
 *
 * The nsh Web runtime runs the app's JS in a sandbox realm without
 * `indexedDB`; IndexedDB lives in the page's main world, behind
 * `apps/web/host.js` (`capabilities.host`). This module is the app-side
 * bridge: one database per signed-in user (`gomate-local:<userId>`), one
 * object store `records` keyed by `[ns, k]`, values encoded as JSON text.
 * The page host owns the IndexedDB connection and transactions; every call
 * crosses `host.call` and returns plain JSON.
 *
 * When the host bridge or IndexedDB is unavailable, the Web host falls back
 * to an in-memory store so the session keeps working without persistence.
 * Fallbacks are never silent: each mode change is logged once
 * (`console.warn` for expected fallbacks, `console.error` for failures) and
 * marked in the page through `host.call("localStore.mark", …)`
 * (`data-gomate-local-store` / `data-gomate-local-store-reason` on the root
 * element and `globalThis.__gomateLocalStore`), including the normal `idb`
 * mode.
 */

import { host } from "nsh";
import { createMemoryStore } from "./memory-store";
import type { LocalRecord, LocalScanOptions, LocalStore, LocalTable, LocalWriteOp } from "./store";
import type { LocalStoreHandle, LocalStoreHost } from "./client";

const DB_PREFIX = "gomate-local:";
const HOST_MARK_CALL = "localStore.mark";
/** Must match the page host's limit for `localStore.mark` messages. */
const MAX_DIAGNOSTIC_MESSAGE = 500;
/** Prefix and code of errors `apps/web/host.js` rejects with. */
const HOST_ERROR_PATTERN = /^gomate-local-store:([a-z-]+):\s*/;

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

/** How the Web local store is backed for this page. */
export type WebLocalStoreState = "idb" | "memory-expected" | "memory-error";

/**
 * Why the Web local store has its state. `idb` is the normal path;
 * `memory-expected` covers embedding without a host bridge, browsers without
 * IndexedDB and storage blocked by policy (private mode); the other reasons
 * are unexpected failures that still fall back for availability.
 */
export type WebLocalStoreReason =
  | "idb"
  | "no-bridge"
  | "unsupported"
  | "privacy-mode"
  | "open-failed"
  | "blocked"
  | "protocol-error";

export interface WebLocalStoreDiagnostics {
  state: WebLocalStoreState;
  reason: WebLocalStoreReason;
  /** Human-readable detail (the underlying error message), when there is one. */
  message?: string;
}

export interface WebLocalStoreLogger {
  warn(message: string): void;
  error(message: string): void;
}

export interface WebLocalStoreHostOptions {
  /** Defaults to the nsh `host.call` bridge; tests may inject a fake. */
  bridge?: WebLocalStoreBridge | null;
  /** Where mode changes are logged; defaults to `console`. */
  logger?: WebLocalStoreLogger;
  /**
   * Sink for the page-readable marker; defaults to
   * `bridge.call("localStore.mark", diagnostics)`. `null` disables it.
   */
  mark?: ((diagnostics: WebLocalStoreDiagnostics) => unknown | Promise<unknown>) | null;
}

export function webLocalStoreDatabaseName(userId: string): string {
  return `${DB_PREFIX}${userId}`;
}

function encodeValue(value: unknown): string {
  const raw = JSON.stringify(value);
  if (raw === undefined) throw new Error("idb-store: value is not JSON-serializable");
  return raw;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function protocolError(detail: string): Error {
  return new Error(`gomate-local-store:protocol-error: ${detail}`);
}

function decodeValue<T>(raw: string): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw protocolError("stored value is not valid JSON");
  }
}

function decodeRecord<T>(item: unknown): LocalRecord<T> {
  if (!isRecord(item) || typeof item.key !== "string" || typeof item.v !== "string") {
    throw protocolError("invalid record from host");
  }
  return { key: item.key, value: decodeValue<T>(item.v) };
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

  const opened = await call("idb.open", { name });
  if (!isRecord(opened) || opened.opened !== true) {
    throw protocolError("idb.open returned an invalid response");
  }

  const store: IdbLocalStore = {
    async get<T>(table: LocalTable, key: string): Promise<T | null> {
      const result = await call("idb.get", { name, table, key });
      if (!isRecord(result) || !("v" in result)) {
        throw protocolError("idb.get returned an invalid response");
      }
      if (result.v === null) return null;
      if (typeof result.v !== "string") throw protocolError("idb.get returned an invalid record");
      return decodeValue<T>(result.v);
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
      const result = await call("idb.scan", {
        name,
        table,
        options: scanOptions,
      });
      if (!isRecord(result) || !Array.isArray(result.items)) {
        throw protocolError("idb.scan returned an invalid response");
      }
      return result.items.map((item) => decodeRecord<T>(item));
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

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  try {
    return JSON.stringify(error) ?? String(error);
  } catch {
    return String(error);
  }
}

function withDetail(
  state: WebLocalStoreState,
  reason: WebLocalStoreReason,
  message: string,
): WebLocalStoreDiagnostics {
  if (message.length === 0) return { state, reason };
  return {
    state,
    reason,
    message:
      message.length > MAX_DIAGNOSTIC_MESSAGE ? message.slice(0, MAX_DIAGNOSTIC_MESSAGE) : message,
  };
}

/**
 * Turns an `openIdbLocalStore` failure into the mode the host reports. The
 * page host tags its errors with a code; an embedding without a host bridge
 * or an older host without codes is recognised by its message instead.
 */
function classifyLocalStoreFailure(error: unknown): WebLocalStoreDiagnostics {
  const text = errorText(error);
  const match = HOST_ERROR_PATTERN.exec(text);
  const code = match?.[1];
  const detail = match === null ? text : text.slice(match[0].length);
  switch (code) {
    case "unsupported":
      return withDetail("memory-expected", "unsupported", detail);
    case "privacy-mode":
      return withDetail("memory-expected", "privacy-mode", detail);
    case "blocked":
      return withDetail("memory-error", "blocked", detail);
    case "open-failed":
    case "not-open":
    case "idb-error":
      return withDetail("memory-error", "open-failed", detail);
    case "protocol-error":
    case "invalid-args":
      return withDetail("memory-error", "protocol-error", detail);
    default:
      break;
  }
  if (/no host|has no host|no handler|unknown host/i.test(text)) {
    return withDetail("memory-expected", "no-bridge", text);
  }
  if (/IndexedDB is unavailable|IDBKeyRange is unavailable/i.test(text)) {
    return withDetail("memory-expected", "unsupported", text);
  }
  if (/blocked/i.test(text)) return withDetail("memory-error", "blocked", text);
  if (/SecurityError|InvalidStateError|NotAllowedError/.test(text)) {
    return withDetail("memory-expected", "privacy-mode", text);
  }
  if (/protocol-error|invalid record from host|invalid local store/i.test(text)) {
    return withDetail("memory-error", "protocol-error", text);
  }
  return withDetail("memory-error", "open-failed", text);
}

function formatLocalStoreDiagnostics(info: WebLocalStoreDiagnostics): string {
  const detail = info.message === undefined || info.message.length === 0 ? "" : `: ${info.message}`;
  return `[gomate-local-store] ${info.state} (${info.reason})${detail}`;
}

/**
 * Web host for `GoMateApp`: opens IndexedDB through the page host per user,
 * or a fresh in-memory store when the bridge/IndexedDB is unavailable
 * (private mode, unsupported browser, broken host) so the app keeps working
 * for the session. Each mode change is logged and marked once, so the normal
 * path and every fallback are visible without spamming per operation.
 */
export function createWebLocalStoreHost(options: WebLocalStoreHostOptions = {}): LocalStoreHost {
  const bridge = options.bridge === undefined ? defaultBridge : options.bridge;
  const logger: WebLocalStoreLogger = options.logger ?? console;
  const mark =
    options.mark === undefined
      ? async (info: WebLocalStoreDiagnostics): Promise<void> => {
          if (bridge !== null) await bridge.call(HOST_MARK_CALL, info);
        }
      : options.mark;
  let lastReported: string | null = null;

  async function report(info: WebLocalStoreDiagnostics): Promise<void> {
    const key = `${info.state}:${info.reason}`;
    if (lastReported === key) return;
    lastReported = key;
    if (info.state === "memory-expected") logger.warn(formatLocalStoreDiagnostics(info));
    else if (info.state === "memory-error") logger.error(formatLocalStoreDiagnostics(info));
    if (mark !== null) {
      try {
        await mark(info);
      } catch {
        // The marker is best-effort diagnostics; the store keeps working.
      }
    }
  }

  return {
    async open(userId: string): Promise<LocalStoreHandle> {
      if (bridge !== null) {
        try {
          const store = await openIdbLocalStore({ userId, bridge });
          await report({ state: "idb", reason: "idb" });
          return {
            store,
            async destroy(): Promise<void> {
              await store.destroy();
            },
          };
        } catch (error) {
          await report(classifyLocalStoreFailure(error));
        }
      } else {
        await report({
          state: "memory-expected",
          reason: "no-bridge",
          message: "no host bridge",
        });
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
