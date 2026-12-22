/**
 * In-memory stand-in for the page host's `idb.*` functions in app tests
 * (`nsh/test` `host.handlers`), or as a `WebLocalStoreBridge`. It mirrors the
 * JSON protocol of `apps/web/host.js` so tests exercise the app-side bridge
 * rather than the memory fallback. The real IndexedDB implementation is
 * covered by `scripts/host.test.mjs` and the browser check in the summary.
 */

const DB_PREFIX = "gomate-local:";

export interface FakeLocalStoreMark {
  state: string;
  reason: string;
  message?: string;
}

type FakeRecord = { ns: string; k: string; v: string };
type FakeWrite =
  | { type: "put"; table: string; key: string; v: string }
  | { type: "delete"; table: string; key: string };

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

function objectOf(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("invalid local store arguments");
  }
  return value as Record<string, unknown>;
}

function databaseName(args: Record<string, unknown>): string {
  const name = args.name;
  if (typeof name !== "string" || !name.startsWith(DB_PREFIX) || name.length === DB_PREFIX.length) {
    throw new Error("invalid local store database name");
  }
  return name;
}

function tableOf(args: Record<string, unknown>): string {
  const table = args.table;
  if (typeof table !== "string" || table.length === 0) {
    throw new Error("invalid local store table");
  }
  return table;
}

function keyOf(args: Record<string, unknown>): string {
  const key = args.key;
  if (typeof key !== "string") throw new Error("invalid local store key");
  return key;
}

function recordKey(record: FakeRecord): string {
  return JSON.stringify([record.ns, record.k]);
}

export function createFakeIdbHost(options: FakeIdbHostOptions = {}): FakeIdbHost {
  const databases = new Map<string, Map<string, FakeRecord>>();
  const opened = new Set<string>();
  const calls: { name: string; args: unknown }[] = [];
  const marks: FakeLocalStoreMark[] = [];

  function openDatabase(name: string): Map<string, FakeRecord> {
    const database = databases.get(name);
    if (database === undefined || !opened.has(name)) {
      throw new Error("local store database is not open");
    }
    return database;
  }

  function scanRows(
    database: Map<string, FakeRecord>,
    table: string,
    args: Record<string, unknown>,
  ) {
    const raw = args.options === undefined || args.options === null ? {} : args.options;
    const options = objectOf(raw);
    const prefix = typeof options.prefix === "string" ? options.prefix : undefined;
    const start = typeof options.start === "string" ? options.start : undefined;
    const end = typeof options.end === "string" ? options.end : undefined;
    const reverse = options.reverse === true;
    const limit = typeof options.limit === "number" ? options.limit : undefined;
    if (limit !== undefined && limit <= 0) return [];
    let lowerKey: string | undefined;
    if (prefix !== undefined && (start === undefined || start <= prefix)) lowerKey = prefix;
    else if (start !== undefined) lowerKey = start;
    const prefixUpper = prefix === undefined ? undefined : `${prefix}\uffff`;
    let upperKey: string | undefined;
    if (prefixUpper !== undefined && (end === undefined || end > prefixUpper)) {
      upperKey = prefixUpper;
    } else if (end !== undefined) upperKey = end;
    if (lowerKey !== undefined && upperKey !== undefined && lowerKey >= upperKey) return [];
    const rows = [...database.values()]
      .filter((record) => record.ns === table)
      .filter((record) => lowerKey === undefined || record.k >= lowerKey)
      .filter((record) => upperKey === undefined || record.k < upperKey);
    rows.sort((a, b) => (a.k < b.k ? -1 : a.k > b.k ? 1 : 0));
    if (reverse) rows.reverse();
    return (limit === undefined ? rows : rows.slice(0, limit)).map((record) => ({
      key: record.k,
      v: record.v,
    }));
  }

  const handlers: Record<string, (args: unknown) => unknown> = {};
  const handle = (name: string, run: (args: Record<string, unknown>) => unknown): void => {
    handlers[name] = (rawArgs) => {
      calls.push({ name, args: rawArgs });
      return run(objectOf(rawArgs));
    };
  };

  handle("idb.open", (args) => {
    const name = databaseName(args);
    if (typeof options.failOpen === "string") throw new Error(options.failOpen);
    if (options.failOpen === true) {
      throw new Error("gomate-local-store:open-failed: indexedDB open failed (fake)");
    }
    if (options.openResult !== undefined) return options.openResult;
    if (!databases.has(name)) databases.set(name, new Map());
    opened.add(name);
    return { opened: true };
  });

  handle("localStore.mark", (args) => {
    const info = objectOf(args);
    if (typeof info.state !== "string" || typeof info.reason !== "string") {
      throw new Error("invalid local store mark");
    }
    marks.push({
      state: info.state,
      reason: info.reason,
      ...(typeof info.message === "string" ? { message: info.message } : {}),
    });
    return { marked: false };
  });

  handle("idb.get", (args) => {
    const name = databaseName(args);
    const table = tableOf(args);
    const key = keyOf(args);
    const found = openDatabase(name).get(recordKey({ ns: table, k: key, v: "" }));
    return { v: found === undefined ? null : found.v };
  });

  handle("idb.put", (args) => {
    const name = databaseName(args);
    const table = tableOf(args);
    const key = keyOf(args);
    const v = args.v;
    if (typeof v !== "string") throw new Error("invalid local store value");
    openDatabase(name).set(recordKey({ ns: table, k: key, v }), { ns: table, k: key, v });
    return null;
  });

  handle("idb.delete", (args) => {
    const name = databaseName(args);
    const table = tableOf(args);
    const key = keyOf(args);
    openDatabase(name).delete(recordKey({ ns: table, k: key, v: "" }));
    return null;
  });

  handle("idb.scan", (args) => {
    const name = databaseName(args);
    const table = tableOf(args);
    return { items: scanRows(openDatabase(name), table, args) };
  });

  handle("idb.batch", (args) => {
    const name = databaseName(args);
    const database = openDatabase(name);
    const rawOps = args.ops;
    if (!Array.isArray(rawOps)) throw new Error("invalid local store batch");
    const writes: FakeWrite[] = rawOps.map((rawOp) => {
      const op = objectOf(rawOp);
      const table = tableOf(op);
      const key = keyOf(op);
      if (op.type === "put") {
        const v = op.v;
        if (typeof v !== "string") throw new Error("invalid local store value");
        return { type: "put", table, key, v };
      }
      if (op.type === "delete") return { type: "delete", table, key };
      throw new Error("invalid local store batch op");
    });
    for (const write of writes) {
      const id = recordKey({ ns: write.table, k: write.key, v: "" });
      if (write.type === "put") {
        database.set(id, { ns: write.table, k: write.key, v: write.v });
      } else {
        database.delete(id);
      }
    }
    return null;
  });

  handle("idb.clear", (args) => {
    openDatabase(databaseName(args)).clear();
    return null;
  });

  handle("idb.destroy", (args) => {
    const name = databaseName(args);
    opened.delete(name);
    databases.delete(name);
    return null;
  });

  return {
    handlers,
    calls,
    marks,
    databaseNames: () => [...databases.keys()],
    storedKeys(name: string, table: string): string[] {
      const database = databases.get(name);
      if (database === undefined) return [];
      return [...database.values()]
        .filter((record) => record.ns === table)
        .map((record) => record.k)
        .sort();
    },
  };
}
