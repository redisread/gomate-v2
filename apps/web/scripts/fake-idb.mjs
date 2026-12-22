// Small in-memory IndexedDB fake for the page-host tests (`host.test.mjs`).
// Implements the subset `apps/web/host.js` uses: one object store with array
// keys, `IDBKeyRange.bound` ranges, asc/desc cursors, read/write transactions
// and database deletion.

function comparePrimitive(a, b) {
  if (typeof a === typeof b) {
    if (typeof a === "number") return a - b;
    return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
  }
  return typeof a === "number" ? -1 : 1;
}

function compareKeys(a, b) {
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
  return comparePrimitive(a, b);
}

function recordKey(record) {
  return [record.ns, record.k];
}

function cloneRecord(record) {
  return { ns: record.ns, k: record.k, v: record.v };
}

function isFakeRange(value) {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof value.includes === "function" &&
    "lower" in value &&
    "upper" in value
  );
}

function makeRequest() {
  return { result: undefined, error: null, onsuccess: null, onerror: null };
}

function createKeyRange() {
  return {
    bound(lower, upper, lowerOpen = false, upperOpen = false) {
      if (compareKeys(lower, upper) > 0) throw new Error("DataError: lower bound > upper bound");
      return {
        lower,
        upper,
        lowerOpen,
        upperOpen,
        includes(key) {
          const low = compareKeys(key, this.lower);
          const high = compareKeys(key, this.upper);
          return (this.lowerOpen ? low > 0 : low >= 0) && (this.upperOpen ? high < 0 : high <= 0);
        },
      };
    },
  };
}

function finishOp(state) {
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

function createStoreHandle(store, state) {
  const schedule = (run) => {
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
    get(key) {
      const request = makeRequest();
      schedule(() => {
        const found = store.records.get(JSON.stringify(key));
        request.result = found === undefined ? undefined : cloneRecord(found);
        request.onsuccess?.();
      });
      return request;
    },

    put(value) {
      const request = makeRequest();
      schedule(() => {
        const record = value;
        store.records.set(JSON.stringify(recordKey(record)), cloneRecord(record));
        request.result = recordKey(record);
        request.onsuccess?.();
      });
      return request;
    },

    delete(key) {
      const request = makeRequest();
      schedule(() => {
        store.records.delete(JSON.stringify(key));
        request.result = undefined;
        request.onsuccess?.();
      });
      return request;
    },

    clear() {
      const request = makeRequest();
      schedule(() => {
        store.records.clear();
        request.result = undefined;
        request.onsuccess?.();
      });
      return request;
    },

    openCursor(range, direction = "next") {
      const request = makeRequest();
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
        const deliver = () => {
          const record = all[index];
          if (record === undefined) {
            request.result = null;
            request.onsuccess?.();
            finishOp(state);
            return;
          }
          let active = true;
          const cursor = {
            key: recordKey(record),
            value: cloneRecord(record),
            continue() {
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
  };
}

export function createFakeIdb() {
  const databases = new Map();
  const keyRange = createKeyRange();

  const factory = {
    open(name, version = 1) {
      if (fake.throwNextOpen) {
        const error = fake.throwNextOpen;
        fake.throwNextOpen = null;
        throw error;
      }
      const request = {
        result: undefined,
        error: null,
        onsuccess: null,
        onerror: null,
        onupgradeneeded: null,
        onblocked: null,
      };
      queueMicrotask(() => {
        if (fake.blockNextOpen) {
          fake.blockNextOpen = false;
          request.onblocked?.();
          return;
        }
        if (fake.nextOpenError) {
          const error = fake.nextOpenError;
          fake.nextOpenError = null;
          request.error = error;
          request.onerror?.();
          return;
        }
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
        const db = {
          objectStoreNames: {
            contains(storeName) {
              return dbRecord.stores.has(storeName);
            },
          },
          createObjectStore(storeName) {
            dbRecord.stores.set(storeName, { records: new Map() });
            return undefined;
          },
          transaction(names, mode = "readonly") {
            const wanted = Array.isArray(names) ? names : [names];
            const objectStores = new Map();
            for (const storeName of wanted) {
              const found = dbRecord.stores.get(storeName);
              if (found === undefined) throw new Error(`NotFoundError: ${storeName}`);
              objectStores.set(storeName, found);
            }
            const tx = {
              objectStore(storeName) {
                const found = objectStores.get(storeName);
                if (found === undefined) throw new Error(`NotFoundError: ${storeName}`);
                return createStoreHandle(found, state);
              },
              oncomplete: null,
              onerror: null,
              onabort: null,
              error: null,
              abort() {
                state.completed = true;
                tx.onabort?.();
              },
            };
            const state = {
              pending: 0,
              completed: false,
              completionScheduled: false,
              objectStores,
              tx,
              mode,
            };
            return tx;
          },
          close() {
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

    deleteDatabase(name) {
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

  const fake = {
    factory,
    keyRange,
    databaseNames: () => [...databases.keys()],
    databases,
    failNextOpen: false,
    throwNextOpen: null,
    blockNextOpen: false,
    nextOpenError: null,
  };
  return fake;
}
