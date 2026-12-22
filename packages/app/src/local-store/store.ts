/**
 * Local store abstraction for the on-device cache and send queue (task #76).
 *
 * A store is a table-style key/value database scoped to one signed-in user.
 * Records are JSON values keyed by strings; the only index is the scan order,
 * which is the lexicographic order of the keys (and therefore whatever order
 * the key encoding in `keys.ts` builds into it). Implementations:
 *
 * - `memory-store.ts`: in-memory reference used by tests and as a fallback.
 * - `native-store.ts`: the `LocalDb` SQLite module in `ext/gomate-native`.
 * - Web IndexedDB (PR 3) implements the same interface.
 */

/** Logical tables in a user's partition. */
export const LOCAL_TABLES = [
  "meta",
  "conversations",
  "messages",
  "outbox",
  "notices",
  "activities",
  "my_activities",
] as const;

export type LocalTable = (typeof LOCAL_TABLES)[number];

export interface LocalRecord<T = unknown> {
  key: string;
  value: T;
}

export interface LocalScanOptions {
  /** Keep keys that start with this prefix. */
  prefix?: string;
  /** Inclusive lower bound on the key. */
  start?: string;
  /** Exclusive upper bound on the key. */
  end?: string;
  /** Descending key order instead of ascending. */
  reverse?: boolean;
  /** Maximum number of records returned. */
  limit?: number;
}

export type LocalWriteOp =
  | { type: "put"; table: LocalTable; key: string; value: unknown }
  | { type: "delete"; table: LocalTable; key: string };

/**
 * Table-style key/value store. Values are plain JSON data: putting a value and
 * reading it back yields an equal value, never the same object identity.
 */
export interface LocalStore {
  get<T>(table: LocalTable, key: string): Promise<T | null>;
  put(table: LocalTable, key: string, value: unknown): Promise<void>;
  delete(table: LocalTable, key: string): Promise<void>;
  scan<T>(table: LocalTable, options?: LocalScanOptions): Promise<LocalRecord<T>[]>;
  /** Applies every write or none of them. */
  batch(ops: LocalWriteOp[]): Promise<void>;
  /** Removes every record of this user's partition. */
  clear(): Promise<void>;
}
