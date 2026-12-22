import type { LocalRecord, LocalScanOptions, LocalStore, LocalTable, LocalWriteOp } from "./store";

function compareKeys(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * In-memory `LocalStore`: the reference implementation for unit tests and the
 * fallback when a platform has no persistent backend. Values go through JSON
 * like the persisted backends so tests see the same data shape.
 */
export function createMemoryStore(): LocalStore {
  const tables = new Map<LocalTable, Map<string, string>>();
  const table = (name: LocalTable): Map<string, string> => {
    let records = tables.get(name);
    if (records === undefined) {
      records = new Map();
      tables.set(name, records);
    }
    return records;
  };

  return {
    async get<T>(name: LocalTable, key: string): Promise<T | null> {
      const raw = tables.get(name)?.get(key);
      return raw === undefined ? null : (JSON.parse(raw) as T);
    },

    async put(name: LocalTable, key: string, value: unknown): Promise<void> {
      table(name).set(key, JSON.stringify(value));
    },

    async delete(name: LocalTable, key: string): Promise<void> {
      tables.get(name)?.delete(key);
    },

    async scan<T>(name: LocalTable, options: LocalScanOptions = {}): Promise<LocalRecord<T>[]> {
      const records = tables.get(name);
      if (records === undefined) return [];
      const { prefix, start, end, reverse = false, limit } = options;
      let keys: string[] = [];
      for (const key of records.keys()) {
        if (prefix !== undefined && !key.startsWith(prefix)) continue;
        if (start !== undefined && key < start) continue;
        if (end !== undefined && key >= end) continue;
        keys.push(key);
      }
      keys.sort(compareKeys);
      if (reverse) keys.reverse();
      if (limit !== undefined) keys = keys.slice(0, Math.max(0, limit));
      return keys.map((key) => ({ key, value: JSON.parse(records.get(key)!) as T }));
    },

    async batch(ops: LocalWriteOp[]): Promise<void> {
      // Serialize first so a value that cannot be stored fails before any
      // earlier op of the batch is applied.
      const writes: Array<{ name: LocalTable; key: string; raw: string | null }> = ops.map((op) =>
        op.type === "put"
          ? { name: op.table, key: op.key, raw: JSON.stringify(op.value) }
          : { name: op.table, key: op.key, raw: null },
      );
      for (const write of writes) {
        if (write.raw === null) tables.get(write.name)?.delete(write.key);
        else table(write.name).set(write.key, write.raw);
      }
    },

    async clear(): Promise<void> {
      tables.clear();
    },
  };
}
