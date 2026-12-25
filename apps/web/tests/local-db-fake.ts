/**
 * In-memory stand-in for the Rust `LocalDb` module's exact protocol
 * (`ext/gomate-native/src/local_db.rs`), used by the native adapter tests and
 * the shared LocalStore contract suite. The real SQLite implementation is
 * covered by `cargo test` in `ext/gomate-native`.
 */

import type { LocalDbModule, LocalDbScanOptions } from "@gomate/app/local-store";

export interface FakeLocalDb {
  db: LocalDbModule;
  calls: {
    open: Array<[string, string]>;
    close: number;
    destroy: number;
    clear: number;
    batch: string[];
    scan: Array<{ namespace: string; options: LocalDbScanOptions }>;
  };
  tables: Map<string, Map<string, string>>;
}

export function createFakeLocalDb(): FakeLocalDb {
  const tables = new Map<string, Map<string, string>>();
  const calls: FakeLocalDb["calls"] = {
    open: [],
    close: 0,
    destroy: 0,
    clear: 0,
    batch: [],
    scan: [],
  };
  const table = (ns: string): Map<string, string> => {
    let records = tables.get(ns);
    if (records === undefined) {
      records = new Map();
      tables.set(ns, records);
    }
    return records;
  };
  const db: LocalDbModule = {
    async open(dir, userId) {
      calls.open.push([dir, userId]);
      tables.clear();
    },
    async close() {
      calls.close++;
    },
    async get(ns, key) {
      return tables.get(ns)?.get(key) ?? null;
    },
    async put(ns, key, value) {
      if (typeof value !== "string") throw new Error("fake LocalDb: value must be a string");
      table(ns).set(key, value);
    },
    async delete(ns, key) {
      tables.get(ns)?.delete(key);
    },
    async scan(ns, options) {
      calls.scan.push({ namespace: ns, options });
      const records = tables.get(ns);
      if (records === undefined) return [];
      let keys = [...records.keys()].filter((key) => {
        if (options.prefix !== undefined && !key.startsWith(options.prefix)) return false;
        if (options.start !== undefined && key < options.start) return false;
        if (options.end !== undefined && key >= options.end) return false;
        return true;
      });
      keys.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      if (options.reverse === true) keys.reverse();
      if (options.limit !== undefined) keys = keys.slice(0, options.limit);
      return keys.map((key) => ({ key, value: records.get(key) ?? "" }));
    },
    async batch(opsJson) {
      calls.batch.push(opsJson);
      const ops = JSON.parse(opsJson) as Array<{
        op: string;
        table: string;
        key: string;
        value?: unknown;
      }>;
      const staged = ops.map((op) => ({
        ...op,
        text: op.op === "put" ? JSON.stringify(op.value) : null,
      }));
      for (const op of staged) {
        if (op.op === "put" && op.text !== null) table(op.table).set(op.key, op.text);
        if (op.op === "del") tables.get(op.table)?.delete(op.key);
      }
    },
    async clear() {
      calls.clear++;
      tables.clear();
    },
    async destroy() {
      calls.destroy++;
      tables.clear();
    },
  };
  return { db, calls, tables };
}
