/**
 * Page host for the published web build (`nsh.json` `web.host`).
 *
 * Runs in the page's main world, which is where browser IndexedDB lives: the
 * nsh Web runtime runs the app's JS in its own sandbox realm without
 * `indexedDB`, so the app's local store reaches these functions through
 * `host.call` (`capabilities.host` whitelists the names).
 *
 * `navigate.top` hands a GoMate callback URL to the top-level page when
 * `openUrl` (`window.open`) is blocked, as in an iOS ASWebAuthenticationSession
 * sheet or a first-time Safari consent page. The system browser then
 * intercepts the custom scheme and returns the callback to the app.
 */

const RECORDS_STORE = "records";
const DB_PREFIX = "gomate-local:";
const DB_VERSION = 1;
const TABLES = new Set([
  "meta",
  "conversations",
  "messages",
  "outbox",
  "notices",
  "activities",
  "my_activities",
]);

/** Mirrors `isAllowedCallbackUrl` in packages/app/src/oauth.ts. */
export function isAllowedCallbackUrl(url) {
  if (typeof url !== "string" || url.length === 0) return false;
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  const scheme = parsed.protocol.toLowerCase();
  return (
    (scheme === "gomate-auth:" || scheme === "gomate:") &&
    parsed.hostname === "auth" &&
    parsed.pathname === "/callback" &&
    parsed.username === "" &&
    parsed.password === "" &&
    parsed.port === ""
  );
}

function localStoreError(message) {
  return new Error(message);
}

function databaseName(args) {
  if (typeof args !== "object" || args === null) {
    throw localStoreError("invalid local store arguments");
  }
  const name = args.name;
  if (typeof name !== "string" || !name.startsWith(DB_PREFIX) || name.length === DB_PREFIX.length) {
    throw localStoreError("invalid local store database name");
  }
  return name;
}

function tableName(args) {
  const table = args.table;
  if (typeof table !== "string" || !TABLES.has(table)) {
    throw localStoreError("invalid local store table");
  }
  return table;
}

function keyOf(value) {
  if (typeof value !== "string") throw localStoreError("invalid local store key");
  return value;
}

function optionalString(value, field) {
  if (value === undefined) return undefined;
  if (typeof value !== "string") throw localStoreError(`invalid local store scan ${field}`);
  return value;
}

function isHostObject(value) {
  return (typeof value === "object" || typeof value === "function") && value !== null;
}

function indexedDbFactory() {
  const factory = globalThis.indexedDB;
  if (!isHostObject(factory) || typeof factory.open !== "function") {
    throw localStoreError("IndexedDB is unavailable");
  }
  return factory;
}

function indexedDbKeyRange() {
  const keyRange = globalThis.IDBKeyRange;
  if (!isHostObject(keyRange) || typeof keyRange.bound !== "function") {
    throw localStoreError("IDBKeyRange is unavailable");
  }
  return keyRange;
}

function openDatabase(factory, name) {
  return new Promise((resolve, reject) => {
    let request;
    try {
      request = factory.open(name, DB_VERSION);
    } catch (error) {
      reject(error);
      return;
    }
    let settled = false;
    const fail = (error) => {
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
        try {
          request.result.close();
        } catch {
          // Already closed.
        }
        return;
      }
      settled = true;
      resolve(request.result);
    };
    request.onerror = () => fail(request.error ?? new Error("indexedDB open failed"));
    request.onblocked = () => fail(new Error("indexedDB open blocked"));
  });
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("indexedDB request failed"));
  });
}

function transactionDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("indexedDB transaction failed"));
    tx.onabort = () => reject(tx.error ?? new Error("indexedDB transaction aborted"));
  });
}

function scanBounds(table, options, keyRange) {
  const { prefix, start, end } = options;
  let lowerKey;
  if (prefix !== undefined && (start === undefined || start <= prefix)) lowerKey = prefix;
  else if (start !== undefined) lowerKey = start;
  const prefixUpper = prefix === undefined ? undefined : `${prefix}\uffff`;
  let upperKey;
  if (prefixUpper !== undefined && (end === undefined || end > prefixUpper)) upperKey = prefixUpper;
  else if (end !== undefined) upperKey = end;
  if (lowerKey !== undefined && upperKey !== undefined && lowerKey >= upperKey) return null;
  const lower = lowerKey === undefined ? [table] : [table, lowerKey];
  const upper = upperKey === undefined ? [`${table}\u0000`] : [table, upperKey];
  try {
    return keyRange.bound(lower, upper, false, true);
  } catch {
    return null;
  }
}

function createIdbHost() {
  const connections = new Map();

  async function open(name) {
    indexedDbFactory();
    indexedDbKeyRange();
    let pending = connections.get(name);
    if (pending === undefined) {
      pending = openDatabase(indexedDbFactory(), name);
      connections.set(name, pending);
      pending.then(
        (db) => {
          if (connections.get(name) !== pending) {
            try {
              db.close();
            } catch {
              // Already closed.
            }
            return;
          }
          // Another tab deleting the database (logout there) must not stay
          // blocked by this connection.
          db.onversionchange = () => {
            try {
              db.close();
            } catch {
              // Already closed.
            }
            if (connections.get(name) === pending) connections.delete(name);
          };
        },
        () => {
          if (connections.get(name) === pending) connections.delete(name);
        },
      );
    }
    await pending;
    return { opened: true };
  }

  async function database(name) {
    const pending = connections.get(name);
    if (pending === undefined) throw localStoreError("local store database is not open");
    return pending;
  }

  async function writeTransaction(name, run) {
    const db = await database(name);
    const tx = db.transaction(RECORDS_STORE, "readwrite");
    try {
      run(tx.objectStore(RECORDS_STORE));
    } catch (error) {
      try {
        tx.abort();
      } catch {
        // Already aborted.
      }
      throw error;
    }
    await transactionDone(tx);
    return null;
  }

  return {
    async open(args) {
      return open(databaseName(args));
    },

    async get(args) {
      const name = databaseName(args);
      const table = tableName(args);
      const key = keyOf(args.key);
      const db = await database(name);
      const tx = db.transaction(RECORDS_STORE, "readonly");
      const request = tx.objectStore(RECORDS_STORE).get([table, key]);
      const record = await requestResult(request);
      return { v: record && typeof record.v === "string" ? record.v : null };
    },

    async put(args) {
      const name = databaseName(args);
      const table = tableName(args);
      const key = keyOf(args.key);
      if (typeof args.v !== "string") throw localStoreError("invalid local store value");
      return writeTransaction(name, (store) => {
        store.put({ ns: table, k: key, v: args.v });
      });
    },

    async delete(args) {
      const name = databaseName(args);
      const table = tableName(args);
      const key = keyOf(args.key);
      return writeTransaction(name, (store) => {
        store.delete([table, key]);
      });
    },

    async scan(args) {
      const name = databaseName(args);
      const table = tableName(args);
      const raw = args.options === undefined || args.options === null ? {} : args.options;
      if (typeof raw !== "object" || Array.isArray(raw)) {
        throw localStoreError("invalid local store scan options");
      }
      const options = {
        prefix: optionalString(raw.prefix, "prefix"),
        start: optionalString(raw.start, "start"),
        end: optionalString(raw.end, "end"),
        reverse: raw.reverse === true,
        limit: raw.limit,
      };
      if (
        options.limit !== undefined &&
        (typeof options.limit !== "number" || !Number.isInteger(options.limit))
      ) {
        throw localStoreError("invalid local store scan limit");
      }
      if (options.limit !== undefined && options.limit <= 0) return { items: [] };
      const bounds = scanBounds(table, options, indexedDbKeyRange());
      if (bounds === null) return { items: [] };
      const db = await database(name);
      const tx = db.transaction(RECORDS_STORE, "readonly");
      const done = transactionDone(tx);
      const store = tx.objectStore(RECORDS_STORE);
      const direction = options.reverse ? "prev" : "next";
      const limit = options.limit;
      const cursorResult = new Promise((resolve, reject) => {
        const request = store.openCursor(bounds, direction);
        const collected = [];
        request.onerror = () => reject(request.error ?? new Error("indexedDB cursor failed"));
        request.onsuccess = () => {
          const cursor = request.result;
          if (
            cursor === null ||
            cursor === undefined ||
            (limit !== undefined && collected.length >= limit)
          ) {
            resolve(collected);
            return;
          }
          const record = cursor.value;
          collected.push({ key: record.k, v: record.v });
          if (limit !== undefined && collected.length >= limit) {
            resolve(collected);
            return;
          }
          cursor.continue();
        };
      });
      const [items] = await Promise.all([cursorResult, done]);
      return { items };
    },

    async batch(args) {
      const name = databaseName(args);
      if (!Array.isArray(args.ops)) throw localStoreError("invalid local store batch");
      const writes = args.ops.map((op) => {
        if (typeof op !== "object" || op === null) {
          throw localStoreError("invalid local store batch op");
        }
        const table = tableName(op);
        const key = keyOf(op.key);
        if (op.type === "put") {
          if (typeof op.v !== "string") throw localStoreError("invalid local store value");
          return { type: "put", table, key, v: op.v };
        }
        if (op.type === "delete") return { type: "delete", table, key };
        throw localStoreError("invalid local store batch op");
      });
      if (writes.length === 0) return null;
      return writeTransaction(name, (store) => {
        for (const write of writes) {
          if (write.type === "put") {
            store.put({ ns: write.table, k: write.key, v: write.v });
          } else {
            store.delete([write.table, write.key]);
          }
        }
      });
    },

    async clear(args) {
      const name = databaseName(args);
      return writeTransaction(name, (store) => {
        store.clear();
      });
    },

    async destroy(args) {
      const name = databaseName(args);
      const pending = connections.get(name);
      connections.delete(name);
      if (pending !== undefined) {
        try {
          const db = await pending;
          try {
            db.close();
          } catch {
            // Already closed.
          }
        } catch {
          // Opening failed; there is no connection to close.
        }
      }
      await new Promise((resolve, reject) => {
        let request;
        try {
          request = indexedDbFactory().deleteDatabase(name);
        } catch (error) {
          reject(error);
          return;
        }
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error ?? new Error("indexedDB delete failed"));
      });
      return null;
    },
  };
}

export function createHost() {
  const idb = createIdbHost();
  return {
    call(name, args) {
      switch (name) {
        case "navigate.top": {
          const url = typeof args === "object" && args !== null ? args.url : null;
          if (!isAllowedCallbackUrl(url)) throw new Error("disallowed callback URL");
          const location = globalThis.location;
          if (!location) throw new Error("top-level navigation is unavailable");
          location.href = url;
          return { navigated: true };
        }
        case "idb.open":
          return idb.open(args);
        case "idb.get":
          return idb.get(args);
        case "idb.put":
          return idb.put(args);
        case "idb.delete":
          return idb.delete(args);
        case "idb.scan":
          return idb.scan(args);
        case "idb.batch":
          return idb.batch(args);
        case "idb.clear":
          return idb.clear(args);
        case "idb.destroy":
          return idb.destroy(args);
        default:
          throw new Error(`no host function ${name}`);
      }
    },
  };
}
