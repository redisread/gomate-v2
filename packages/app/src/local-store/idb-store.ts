/**
 * `LocalStore` backed by the browser's IndexedDB (task #76, PR 3).
 *
 * One database per signed-in user (`gomate-local:<userId>`) holds a single
 * object store `records` keyed by `[ns, k]`. Values are stored as JSON text so
 * the data shape matches the memory and native backends and never depends on
 * structured-cloning app objects. `scan` uses an `IDBKeyRange` bound over the
 * array keys and a cursor for prefix/start/end/reverse/limit semantics;
 * `batch` runs every write in one read/write transaction.
 *
 * The IndexedDB types are declared structurally here so this package stays
 * free of DOM lib dependencies and the adapter can be tested with a fake.
 */

import { createMemoryStore } from "./memory-store";
import type { LocalRecord, LocalScanOptions, LocalStore, LocalTable, LocalWriteOp } from "./store";
import type { LocalStoreHandle, LocalStoreHost } from "./client";

const RECORDS_STORE = "records";
const DB_PREFIX = "gomate-local:";
const DB_VERSION = 1;

export interface IdbRecord {
  ns: string;
  k: string;
  v: string;
}

export interface IdbRequestLike<T = unknown> {
  result: T;
  error: unknown;
  onsuccess: (() => void) | null;
  onerror: (() => void) | null;
}

export interface IdbCursorLike {
  key: unknown;
  value: unknown;
  continue(): void;
}

export interface IdbObjectStoreLike {
  get(key: unknown): IdbRequestLike;
  put(value: unknown, key?: unknown): IdbRequestLike;
  delete(key: unknown): IdbRequestLike;
  clear(): IdbRequestLike;
  openCursor(range?: unknown, direction?: "next" | "prev"): IdbRequestLike<IdbCursorLike | null>;
}

export interface IdbTransactionLike {
  objectStore(name: string): IdbObjectStoreLike;
  oncomplete: (() => void) | null;
  onerror: (() => void) | null;
  onabort: (() => void) | null;
  error: unknown;
  abort(): void;
}

export interface IdbDatabaseLike {
  readonly objectStoreNames: { contains(name: string): boolean };
  readonly version: number;
  createObjectStore(name: string, options?: { keyPath?: string | string[] }): unknown;
  transaction(names: string | string[], mode?: "readonly" | "readwrite"): IdbTransactionLike;
  close(): void;
  onversionchange: (() => void) | null;
}

export interface IdbOpenRequestLike extends IdbRequestLike<IdbDatabaseLike> {
  onupgradeneeded: (() => void) | null;
  onblocked: (() => void) | null;
}

export interface IdbFactoryLike {
  open(name: string, version?: number): IdbOpenRequestLike;
  deleteDatabase(name: string): IdbRequestLike;
}

export interface IdbKeyRangeLike {
  bound(lower: unknown, upper: unknown, lowerOpen?: boolean, upperOpen?: boolean): unknown;
}

export interface IdbLocalStore extends LocalStore {
  /** Closes the connection and deletes this user's database. */
  destroy(): Promise<void>;
}

export interface IdbLocalStoreOptions {
  userId: string;
  factory: IdbFactoryLike;
  keyRange: IdbKeyRangeLike;
}

export function webLocalStoreDatabaseName(userId: string): string {
  return `${DB_PREFIX}${userId}`;
}

function encodeValue(value: unknown): string {
  const raw = JSON.stringify(value);
  if (raw === undefined) throw new Error("idb-store: value is not JSON-serializable");
  return raw;
}

function requestResult<T>(request: IdbRequestLike<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("indexedDB request failed"));
  });
}

function transactionDone(tx: IdbTransactionLike): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("indexedDB transaction failed"));
    tx.onabort = () => reject(tx.error ?? new Error("indexedDB transaction aborted"));
  });
}

function openDatabase(factory: IdbFactoryLike, name: string): Promise<IdbDatabaseLike> {
  return new Promise<IdbDatabaseLike>((resolve, reject) => {
    let request: IdbOpenRequestLike;
    try {
      request = factory.open(name, DB_VERSION);
    } catch (error) {
      reject(error);
      return;
    }
    let settled = false;
    const fail = (error: unknown): void => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(RECORDS_STORE)) {
        db.createObjectStore(RECORDS_STORE, { keyPath: ["ns", "k"] });
      }
    };
    request.onsuccess = () => {
      if (settled) {
        request.result.close();
        return;
      }
      settled = true;
      const db = request.result;
      // Another tab deleting the database (logout there) must not stay blocked
      // by this connection.
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => fail(request.error ?? new Error("indexedDB open failed"));
    request.onblocked = () => fail(new Error("indexedDB open blocked"));
  });
}

interface ScanBounds {
  lower: unknown;
}

function scanBounds(
  table: LocalTable,
  options: LocalScanOptions,
  keyRange: IdbKeyRangeLike,
): ScanBounds | null {
  const { prefix, start, end } = options;
  let lowerKey: string | undefined;
  if (prefix !== undefined && (start === undefined || start <= prefix)) lowerKey = prefix;
  else if (start !== undefined) lowerKey = start;
  const prefixUpper = prefix === undefined ? undefined : `${prefix}\uffff`;
  let upperKey: string | undefined;
  if (prefixUpper !== undefined && (end === undefined || end > prefixUpper)) upperKey = prefixUpper;
  else if (end !== undefined) upperKey = end;
  if (lowerKey !== undefined && upperKey !== undefined && lowerKey >= upperKey) return null;
  const lower = lowerKey === undefined ? [table] : [table, lowerKey];
  const upper = upperKey === undefined ? [`${table}\u0000`] : [table, upperKey];
  try {
    return { lower: keyRange.bound(lower, upper, false, true) };
  } catch {
    return null;
  }
}

async function openIdbDatabase(options: IdbLocalStoreOptions): Promise<IdbDatabaseLike> {
  return openDatabase(options.factory, webLocalStoreDatabaseName(options.userId));
}

/**
 * Opens the signed-in user's IndexedDB database. Caller must close/destroy via
 * `destroy()` when the session ends.
 */
export async function openIdbLocalStore(options: IdbLocalStoreOptions): Promise<IdbLocalStore> {
  const db = await openIdbDatabase(options);
  const { keyRange } = options;
  let closed = false;
  const close = (): void => {
    if (closed) return;
    closed = true;
    try {
      db.close();
    } catch {
      // Closing an already-closed connection is harmless.
    }
  };

  const store: IdbLocalStore = {
    async get<T>(table: LocalTable, key: string): Promise<T | null> {
      const tx = db.transaction(RECORDS_STORE, "readonly");
      const request = tx.objectStore(RECORDS_STORE).get([table, key]) as IdbRequestLike<
        IdbRecord | undefined
      >;
      const result = await requestResult(request);
      if (result === undefined || result === null) return null;
      return JSON.parse(result.v) as T;
    },

    async put(table: LocalTable, key: string, value: unknown): Promise<void> {
      const encoded = encodeValue(value);
      const tx = db.transaction(RECORDS_STORE, "readwrite");
      const done = transactionDone(tx);
      const record: IdbRecord = { ns: table, k: key, v: encoded };
      tx.objectStore(RECORDS_STORE).put(record);
      await done;
    },

    async delete(table: LocalTable, key: string): Promise<void> {
      const tx = db.transaction(RECORDS_STORE, "readwrite");
      const done = transactionDone(tx);
      tx.objectStore(RECORDS_STORE).delete([table, key]);
      await done;
    },

    async scan<T>(table: LocalTable, options: LocalScanOptions = {}): Promise<LocalRecord<T>[]> {
      if (options.limit !== undefined && options.limit <= 0) return [];
      const bounds = scanBounds(table, options, keyRange);
      if (bounds === null) return [];
      const tx = db.transaction(RECORDS_STORE, "readonly");
      const done = transactionDone(tx);
      const objectStore = tx.objectStore(RECORDS_STORE);
      const direction = options.reverse === true ? "prev" : "next";
      const limit = options.limit;
      const cursorResult = new Promise<LocalRecord<T>[]>((resolve, reject) => {
        const request = objectStore.openCursor(bounds.lower, direction);
        const collected: LocalRecord<T>[] = [];
        request.onerror = () => reject(request.error ?? new Error("indexedDB cursor failed"));
        request.onsuccess = () => {
          const cursor = request.result;
          if (cursor === null || (limit !== undefined && collected.length >= limit)) {
            resolve(collected);
            return;
          }
          const record = cursor.value as IdbRecord;
          collected.push({ key: record.k, value: JSON.parse(record.v) as T });
          if (limit !== undefined && collected.length >= limit) {
            resolve(collected);
            return;
          }
          cursor.continue();
        };
      });
      const [rows] = await Promise.all([cursorResult, done]);
      return rows;
    },

    async batch(ops: LocalWriteOp[]): Promise<void> {
      if (ops.length === 0) return;
      const writes = ops.map((op) =>
        op.type === "put"
          ? { ns: op.table, k: op.key, v: encodeValue(op.value) }
          : { ns: op.table, k: op.key, v: null },
      );
      const tx = db.transaction(RECORDS_STORE, "readwrite");
      const done = transactionDone(tx);
      const objectStore = tx.objectStore(RECORDS_STORE);
      try {
        for (let index = 0; index < ops.length; index++) {
          const op = ops[index]!;
          const write = writes[index]!;
          if (op.type === "put") {
            objectStore.put({ ns: write.ns, k: write.k, v: write.v });
          } else {
            objectStore.delete([write.ns, write.k]);
          }
        }
      } catch (error) {
        try {
          tx.abort();
        } catch {
          // Already failed/aborted.
        }
        throw error;
      }
      await done;
    },

    async clear(): Promise<void> {
      const tx = db.transaction(RECORDS_STORE, "readwrite");
      const done = transactionDone(tx);
      tx.objectStore(RECORDS_STORE).clear();
      await done;
    },

    async destroy(): Promise<void> {
      close();
      await new Promise<void>((resolve, reject) => {
        let request: IdbRequestLike;
        try {
          request = options.factory.deleteDatabase(webLocalStoreDatabaseName(options.userId));
        } catch (error) {
          reject(error);
          return;
        }
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error ?? new Error("indexedDB delete failed"));
      });
    },
  };
  return store;
}

export function globalIdbFactory(): IdbFactoryLike | null {
  const g = globalThis as unknown as { indexedDB?: IdbFactoryLike };
  return typeof g.indexedDB === "object" && g.indexedDB !== null ? g.indexedDB : null;
}

export function globalIdbKeyRange(): IdbKeyRangeLike | null {
  const g = globalThis as unknown as { IDBKeyRange?: IdbKeyRangeLike };
  return typeof g.IDBKeyRange === "object" && g.IDBKeyRange !== null ? g.IDBKeyRange : null;
}

/**
 * Web host for `GoMateApp`: opens IndexedDB per user when available, or a
 * fresh in-memory store when IndexedDB is missing/blocked (private mode,
 * unsupported browser) so the app keeps working for the session.
 */
export function createWebLocalStoreHost(
  options: { factory?: IdbFactoryLike | null; keyRange?: IdbKeyRangeLike | null } = {},
): LocalStoreHost {
  return {
    async open(userId: string): Promise<LocalStoreHandle> {
      const factory = options.factory === undefined ? globalIdbFactory() : options.factory;
      const keyRange = options.keyRange === undefined ? globalIdbKeyRange() : options.keyRange;
      if (factory !== null && keyRange !== null) {
        try {
          const store = await openIdbLocalStore({ userId, factory, keyRange });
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
