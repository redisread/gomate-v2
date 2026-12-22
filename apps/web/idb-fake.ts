/**
 * Small in-memory IndexedDB fake for the `IdbLocalStore` unit tests. It
 * implements only the subset the adapter uses: one object store, array keys,
 * `IDBKeyRange.bound` ranges, asc/desc cursors, read/write transactions and
 * database deletion.
 */

import type {
  IdbCursorLike,
  IdbDatabaseLike,
  IdbFactoryLike,
  IdbKeyRangeLike,
  IdbObjectStoreLike,
  IdbOpenRequestLike,
  IdbRecord,
  IdbRequestLike,
  IdbTransactionLike,
} from "@gomate/app/local-store";

type Key = string | number | Key[];

function comparePrimitive(a: string | number, b: string | number): number {
  if (typeof a === typeof b) {
    if (typeof a === "number" && typeof b === "number") return a - b;
    return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
  }
  return typeof a === "number" ? -1 : 1;
}

function compareKeys(a: unknown, b: unknown): number {
  if (Array.isArray(a) && Array.isArray(b)) {
    const length = Math.min(a.length, b.length);
    for (let index = 0; index < length; index++) {
      const diff = compareKeys(a[index], b[index]);
      if (diff !== 0) return diff;
    }
    return a.length - b.length;
  }
  if (Array.isArray(a)) return 1;
  if (Array.isArray(b)) return -1;
  return comparePrimitive(a as string | number, b as string | number);
}

function recordKey(record: IdbRecord): Key[] {
  return [record.ns, record.k];
}

function cloneRecord(record: IdbRecord): IdbRecord {
  return { ns: record.ns, k: record.k, v: record.v };
}

interface FakeRange {
  lower: Key;
  upper: Key;
  lowerOpen: boolean;
  upperOpen: boolean;
  includes(key: Key): boolean;
}

function isFakeRange(value: unknown): value is FakeRange {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as FakeRange).includes === "function" &&
    "lower" in value &&
    "upper" in value
  );
}

function makeRequest<T = unknown>(): IdbRequestLike<T> {
  return { result: undefined as T, error: null, onsuccess: null, onerror: null };
}

function createKeyRange(): IdbKeyRangeLike {
  return {
    bound(lower: unknown, upper: unknown, lowerOpen = false, upperOpen = false): unknown {
      if (compareKeys(lower, upper) > 0) throw new Error("DataError: lower bound > upper bound");
      const range: FakeRange = {
        lower: lower as Key,
        upper: upper as Key,
        lowerOpen,
        upperOpen,
        includes(key: Key): boolean {
          const low = compareKeys(key, this.lower);
          const high = compareKeys(key, this.upper);
          return (this.lowerOpen ? low > 0 : low >= 0) && (this.upperOpen ? high < 0 : high <= 0);
        },
      };
      return range;
    },
  };
}

interface FakeStore {
  records: Map<string, IdbRecord>;
}

interface FakeDatabase {
  version: number;
  stores: Map<string, FakeStore>;
  connections: Set<IdbDatabaseLike>;
}

interface FakeTransactionState {
  pending: number;
  completed: boolean;
  completionScheduled: boolean;
  objectStores: Map<string, FakeStore>;
  tx: IdbTransactionLike;
}

function finishOp(state: FakeTransactionState): void {
  state.pending -= 1;
  if (state.pending === 0 && !state.completed && !state.completionScheduled) {
    state.completionScheduled = true;
    queueMicrotask(() => {
      state.completionScheduled = false;
      if (state.pending !== 0 || state.completed) return;
      state.completed = true;
      state.tx.oncomplete?.();
    });
  }
}

function createStoreHandle(store: FakeStore, state: FakeTransactionState): IdbObjectStoreLike {
  const schedule = (run: () => void): void => {
    state.pending += 1;
    queueMicrotask(() => {
      try {
        run();
      } catch (error) {
        state.tx.error = error;
        state.tx.onerror?.();
        return;
      } finally {
        finishOp(state);
      }
    });
  };

  return {
    get(key: unknown): IdbRequestLike {
      const request = makeRequest<IdbRecord | undefined>();
      schedule(() => {
        const found = store.records.get(JSON.stringify(key));
        request.result = found === undefined ? undefined : cloneRecord(found);
        request.onsuccess?.();
      });
      return request;
    },

    put(value: unknown, _key?: unknown): IdbRequestLike {
      const request = makeRequest();
      schedule(() => {
        const record = value as IdbRecord;
        store.records.set(JSON.stringify(recordKey(record)), cloneRecord(record));
        request.result = recordKey(record);
        request.onsuccess?.();
      });
      return request;
    },

    delete(key: unknown): IdbRequestLike {
      const request = makeRequest();
      schedule(() => {
        store.records.delete(JSON.stringify(key));
        request.result = undefined;
        request.onsuccess?.();
      });
      return request;
    },

    clear(): IdbRequestLike {
      const request = makeRequest();
      schedule(() => {
        store.records.clear();
        request.result = undefined;
        request.onsuccess?.();
      });
      return request;
    },

    openCursor(
      range?: unknown,
      direction: "next" | "prev" = "next",
    ): IdbRequestLike<IdbCursorLike | null> {
      const request = makeRequest<IdbCursorLike | null>();
      state.pending += 1;
      queueMicrotask(() => {
        const all = [...store.records.values()]
          .filter((record) => {
            const key = recordKey(record);
            return range === undefined || !isFakeRange(range) || range.includes(key);
          })
          .sort((a, b) => compareKeys(recordKey(a), recordKey(b)));
        if (direction === "prev") all.reverse();
        let index = 0;
        const deliver = (): void => {
          const record = all[index];
          if (record === undefined) {
            request.result = null;
            request.onsuccess?.();
            finishOp(state);
            return;
          }
          let active = true;
          const cursor: IdbCursorLike = {
            key: recordKey(record),
            value: cloneRecord(record),
            continue(): void {
              if (!active) return;
              active = false;
              index += 1;
              queueMicrotask(deliver);
            },
          };
          request.result = cursor;
          request.onsuccess?.();
          if (active) {
            // The caller stopped the cursor without calling continue().
            active = false;
            queueMicrotask(() => finishOp(state));
          }
        };
        deliver();
      });
      return request;
    },
  } as IdbObjectStoreLike;
}

export interface FakeIdb {
  factory: IdbFactoryLike;
  keyRange: IdbKeyRangeLike;
  databaseNames(): string[];
  databases: Map<string, FakeDatabase>;
  failNextOpen: boolean;
}

export function createFakeIdb(): FakeIdb {
  const databases = new Map<string, FakeDatabase>();
  const keyRange = createKeyRange();

  const factory: IdbFactoryLike = {
    open(name: string, version = 1): IdbOpenRequestLike {
      const request = {
        result: undefined as unknown as IdbDatabaseLike,
        error: null as unknown,
        onsuccess: null as (() => void) | null,
        onerror: null as (() => void) | null,
        onupgradeneeded: null as (() => void) | null,
        onblocked: null as (() => void) | null,
      } as IdbOpenRequestLike;
      queueMicrotask(() => {
        if (fake.failNextOpen) {
          fake.failNextOpen = false;
          request.error = new Error("indexedDB unavailable");
          request.onerror?.();
          return;
        }
        let record = databases.get(name);
        const isNew = record === undefined;
        if (record === undefined) {
          record = { version: 0, stores: new Map(), connections: new Set() };
          databases.set(name, record);
        }
        const dbRecord = record;
        const db: IdbDatabaseLike = {
          objectStoreNames: {
            contains(storeName: string): boolean {
              return dbRecord.stores.has(storeName);
            },
          },
          createObjectStore(storeName: string): unknown {
            dbRecord.stores.set(storeName, { records: new Map() });
            return undefined;
          },
          transaction(names: string | string[]): IdbTransactionLike {
            const wanted = Array.isArray(names) ? names : [names];
            const objectStores = new Map<string, FakeStore>();
            for (const storeName of wanted) {
              const found = dbRecord.stores.get(storeName);
              if (found === undefined) throw new Error(`NotFoundError: ${storeName}`);
              objectStores.set(storeName, found);
            }
            const tx: IdbTransactionLike = {
              objectStore(storeName: string): IdbObjectStoreLike {
                const found = objectStores.get(storeName);
                if (found === undefined) throw new Error(`NotFoundError: ${storeName}`);
                return createStoreHandle(found, state);
              },
              oncomplete: null,
              onerror: null,
              onabort: null,
              error: null,
              abort(): void {
                state.completed = true;
                tx.onabort?.();
              },
            };
            const state: FakeTransactionState = {
              pending: 0,
              completed: false,
              completionScheduled: false,
              objectStores,
              tx,
            };
            return tx;
          },
          close(): void {
            dbRecord.connections.delete(db);
          },
          onversionchange: null,
          version: Math.max(dbRecord.version, version),
        };
        dbRecord.connections.add(db);
        request.result = db;
        if (isNew || version > dbRecord.version) {
          dbRecord.version = version;
          request.onupgradeneeded?.();
        }
        request.onsuccess?.();
      });
      return request;
    },

    deleteDatabase(name: string): IdbRequestLike {
      const request = makeRequest();
      queueMicrotask(() => {
        const record = databases.get(name);
        if (record !== undefined) {
          for (const connection of [...record.connections]) connection.onversionchange?.();
          record.connections.clear();
          databases.delete(name);
        }
        request.result = undefined;
        request.onsuccess?.();
      });
      return request;
    },
  };

  const fake: FakeIdb = {
    factory,
    keyRange,
    databaseNames: () => [...databases.keys()],
    databases,
    failNextOpen: false,
  };
  return fake;
}
