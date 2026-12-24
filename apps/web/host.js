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
const LOCAL_STORE_STATES = new Set(["idb", "memory-expected", "memory-error"]);
const LOCAL_STORE_REASON = /^[a-z0-9-]{1,40}$/;
const MAX_DIAGNOSTIC_MESSAGE = 500;
// `indexedDB.open` failures browsers raise when storage is blocked by policy
// (Safari private browsing, third-party storage restrictions). The app treats
// them as an expected fallback; every other open error is unexpected.
const PRIVACY_ERROR_NAMES = new Set(["SecurityError", "InvalidStateError", "NotAllowedError"]);
// Errors cross the app's `host.call` as their message only, so the class the
// app needs to tell expected fallbacks from failures is a code in the message.
const ERROR_PREFIX = "gomate-local-store";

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

function localStoreError(code, message) {
  return new Error(`${ERROR_PREFIX}:${code}: ${message}`);
}

function databaseName(args) {
  if (typeof args !== "object" || args === null) {
    throw localStoreError("invalid-args", "invalid local store arguments");
  }
  const name = args.name;
  if (typeof name !== "string" || !name.startsWith(DB_PREFIX) || name.length === DB_PREFIX.length) {
    throw localStoreError("invalid-args", "invalid local store database name");
  }
  return name;
}

function tableName(args) {
  const table = args.table;
  if (typeof table !== "string" || !TABLES.has(table)) {
    throw localStoreError("invalid-args", "invalid local store table");
  }
  return table;
}

function keyOf(value) {
  if (typeof value !== "string") throw localStoreError("invalid-args", "invalid local store key");
  return value;
}

function optionalString(value, field) {
  if (value === undefined) return undefined;
  if (typeof value !== "string") {
    throw localStoreError("invalid-args", `invalid local store scan ${field}`);
  }
  return value;
}

function isHostObject(value) {
  return (typeof value === "object" || typeof value === "function") && value !== null;
}

function indexedDbFactory(env) {
  const factory = env.indexedDB;
  if (!isHostObject(factory) || typeof factory.open !== "function") {
    throw localStoreError("unsupported", "IndexedDB is unavailable");
  }
  return factory;
}

function indexedDbKeyRange(env) {
  const keyRange = env.IDBKeyRange;
  if (!isHostObject(keyRange) || typeof keyRange.bound !== "function") {
    throw localStoreError("unsupported", "IDBKeyRange is unavailable");
  }
  return keyRange;
}

function openFailure(error) {
  const name = isHostObject(error) && typeof error.name === "string" ? error.name : "";
  const detail =
    isHostObject(error) && typeof error.message === "string" && error.message.length > 0
      ? error.message
      : String(error ?? "unknown error");
  if (PRIVACY_ERROR_NAMES.has(name)) {
    return localStoreError("privacy-mode", `indexedDB unavailable (${name}: ${detail})`);
  }
  return localStoreError(
    "open-failed",
    `indexedDB open failed (${name ? `${name}: ` : ""}${detail})`,
  );
}

function openDatabase(factory, name) {
  return new Promise((resolve, reject) => {
    let request;
    try {
      request = factory.open(name, DB_VERSION);
    } catch (error) {
      reject(openFailure(error));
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
    request.onerror = () => fail(openFailure(request.error));
    request.onblocked = () => fail(localStoreError("blocked", "indexedDB open blocked"));
  });
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(localStoreError("idb-error", request.error?.message ?? "indexedDB request failed"));
  });
}

function transactionDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () =>
      reject(localStoreError("idb-error", tx.error?.message ?? "indexedDB transaction failed"));
    tx.onabort = () =>
      reject(localStoreError("idb-error", tx.error?.message ?? "indexedDB transaction aborted"));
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

function createIdbHost(env) {
  const connections = new Map();

  async function open(name) {
    indexedDbFactory(env);
    indexedDbKeyRange(env);
    let pending = connections.get(name);
    if (pending === undefined) {
      pending = openDatabase(indexedDbFactory(env), name);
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
    if (pending === undefined)
      throw localStoreError("not-open", "local store database is not open");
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
      if (typeof args.v !== "string")
        throw localStoreError("invalid-args", "invalid local store value");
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
        throw localStoreError("invalid-args", "invalid local store scan options");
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
        throw localStoreError("invalid-args", "invalid local store scan limit");
      }
      if (options.limit !== undefined && options.limit <= 0) return { items: [] };
      const bounds = scanBounds(table, options, indexedDbKeyRange(env));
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
      if (!Array.isArray(args.ops))
        throw localStoreError("invalid-args", "invalid local store batch");
      const writes = args.ops.map((op) => {
        if (typeof op !== "object" || op === null) {
          throw localStoreError("invalid-args", "invalid local store batch op");
        }
        const table = tableName(op);
        const key = keyOf(op.key);
        if (op.type === "put") {
          if (typeof op.v !== "string")
            throw localStoreError("invalid-args", "invalid local store value");
          return { type: "put", table, key, v: op.v };
        }
        if (op.type === "delete") return { type: "delete", table, key };
        throw localStoreError("invalid-args", "invalid local store batch op");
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
          request = indexedDbFactory(env).deleteDatabase(name);
        } catch (error) {
          reject(error);
          return;
        }
        request.onsuccess = () => resolve();
        request.onerror = () =>
          reject(localStoreError("idb-error", request.error?.message ?? "indexedDB delete failed"));
      });
      return null;
    },
  };
}

/**
 * Records how the app's local store is backed, once per mode change, where
 * acceptance scripts and troubleshooting can read it: the root element's
 * `data-gomate-local-store` / `data-gomate-local-store-reason` attributes and
 * `globalThis.__gomateLocalStore`. The app has no DOM, so it reaches the page
 * through `host.call("localStore.mark", …)`.
 */
function markLocalStore(args, env = globalThis) {
  if (!isHostObject(args) || Array.isArray(args)) {
    throw localStoreError("invalid-args", "invalid local store mark");
  }
  const { state, reason, message } = args;
  if (typeof state !== "string" || !LOCAL_STORE_STATES.has(state)) {
    throw localStoreError("invalid-args", "invalid local store state");
  }
  if (typeof reason !== "string" || !LOCAL_STORE_REASON.test(reason)) {
    throw localStoreError("invalid-args", "invalid local store reason");
  }
  if (
    message !== undefined &&
    (typeof message !== "string" || message.length > MAX_DIAGNOSTIC_MESSAGE)
  ) {
    throw localStoreError("invalid-args", "invalid local store message");
  }
  const info = message === undefined ? { state, reason } : { state, reason, message };
  const root = env.document?.documentElement;
  let marked = false;
  if (root && root.dataset) {
    root.dataset.gomateLocalStore = state;
    root.dataset.gomateLocalStoreReason = reason;
    if (message === undefined) delete root.dataset.gomateLocalStoreMessage;
    else root.dataset.gomateLocalStoreMessage = message;
    marked = true;
  }
  env.__gomateLocalStore = info;
  return { marked };
}

export function createHost(_player, env = globalThis) {
  const idb = createIdbHost(env);
  return {
    call(name, args) {
      switch (name) {
        case "web.build": {
          const meta = (key) =>
            env.document?.querySelector?.(`meta[name="gomate-${key}"]`)?.content;
          const version = meta("version");
          const commit = meta("commit");
          return version
            ? `Web ${version}${commit && commit !== "unknown" ? ` · ${commit.slice(0, 8)}` : ""}`
            : "";
        }
        case "navigate.top": {
          const url = typeof args === "object" && args !== null ? args.url : null;
          if (!isAllowedCallbackUrl(url)) throw new Error("disallowed callback URL");
          const location = env.location;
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
        case "localStore.mark":
          return markLocalStore(args, env);
        default:
          throw new Error(`no host function ${name}`);
      }
    },
  };
}
