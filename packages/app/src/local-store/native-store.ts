/**
 * `LocalStore` backed by the `LocalDb` native module (SQLite) of
 * `ext/gomate-native`. The module is injected so this package does not depend
 * on the native host crates and the adapter can be tested with a fake.
 *
 * Protocol: every value crosses as JSON text; `batch` takes one JSON array of
 * `{ op: "put", table, key, value }` / `{ op: "del", table, key }` entries
 * applied in one SQLite transaction.
 */

import type { LocalRecord, LocalScanOptions, LocalStore, LocalTable, LocalWriteOp } from "./store";

export interface LocalDbScanOptions {
  prefix?: string;
  start?: string;
  end?: string;
  reverse?: boolean;
  limit?: number;
}

export interface LocalDbModule {
  /** Opens (or replaces) the signed-in user's database file under `dir`. */
  open(dir: string, userId: string): Promise<void>;
  close(): Promise<void>;
  get(namespace: string, key: string): Promise<string | null>;
  put(namespace: string, key: string, value: string): Promise<void>;
  delete(namespace: string, key: string): Promise<void>;
  scan(namespace: string, options: LocalDbScanOptions): Promise<LocalRecord<string>[]>;
  batch(ops: string): Promise<void>;
  clear(): Promise<void>;
  /** Closes the connection and deletes the database file. */
  destroy(): Promise<void>;
}

export interface NativeLocalStoreOptions {
  /** Directory holding the per-user database files (under the app data dir). */
  dir: string;
  /** Signed-in user id; selects the partition file and removes other users' files. */
  userId: string;
}

function toDbScanOptions(options: LocalScanOptions): LocalDbScanOptions {
  const mapped: LocalDbScanOptions = {};
  if (options.prefix !== undefined) mapped.prefix = options.prefix;
  if (options.start !== undefined) mapped.start = options.start;
  if (options.end !== undefined) mapped.end = options.end;
  if (options.reverse !== undefined) mapped.reverse = options.reverse;
  if (options.limit !== undefined) mapped.limit = options.limit;
  return mapped;
}

function serializeBatch(ops: LocalWriteOp[]): string {
  return JSON.stringify(
    ops.map((op) =>
      op.type === "put"
        ? { op: "put", table: op.table, key: op.key, value: op.value }
        : { op: "del", table: op.table, key: op.key },
    ),
  );
}

export async function createNativeLocalStore(
  db: LocalDbModule,
  options: NativeLocalStoreOptions,
): Promise<LocalStore> {
  await db.open(options.dir, options.userId);
  return {
    async get<T>(table: LocalTable, key: string): Promise<T | null> {
      const raw = await db.get(table, key);
      return raw === null ? null : (JSON.parse(raw) as T);
    },

    async put(table: LocalTable, key: string, value: unknown): Promise<void> {
      await db.put(table, key, JSON.stringify(value));
    },

    async delete(table: LocalTable, key: string): Promise<void> {
      await db.delete(table, key);
    },

    async scan<T>(
      table: LocalTable,
      scanOptions: LocalScanOptions = {},
    ): Promise<LocalRecord<T>[]> {
      const rows = await db.scan(table, toDbScanOptions(scanOptions));
      return rows.map((row) => ({ key: row.key, value: JSON.parse(row.value) as T }));
    },

    async batch(ops: LocalWriteOp[]): Promise<void> {
      if (ops.length === 0) return;
      await db.batch(serializeBatch(ops));
    },

    async clear(): Promise<void> {
      await db.clear();
    },
  };
}
