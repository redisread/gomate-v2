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
  /**
   * Reads records in key order. A backend may cap one call (the native
   * `LocalDb` returns at most 500 records without an explicit `limit`); use
   * `scanAll` when every matching record is needed.
   */
  scan<T>(table: LocalTable, options?: LocalScanOptions): Promise<LocalRecord<T>[]>;
  /** Applies every write or none of them. */
  batch(ops: LocalWriteOp[]): Promise<void>;
  /** Removes every record of this user's partition. */
  clear(): Promise<void>;
}

export type LocalScanAllOptions = Omit<LocalScanOptions, "limit">;

/**
 * Reads every record matching `options`, page by page, so the result is the
 * same on a backend that caps single scans and one that does not.
 *
 * Continuation uses the last returned key as a cursor: ascending scans resume
 * at `${lastKey}\0` (keys contain no control characters, so this skips only
 * `lastKey` and keeps any longer key that extends it); descending scans pass
 * the last key as the exclusive `end`. An empty page ends the scan.
 */
export async function scanAll<T>(
  store: LocalStore,
  table: LocalTable,
  options: LocalScanAllOptions = {},
): Promise<LocalRecord<T>[]> {
  const { prefix, start, end, reverse = false } = options;
  const records: LocalRecord<T>[] = [];
  let cursorStart = start;
  let cursorEnd = end;
  for (;;) {
    const page = await store.scan<T>(table, {
      ...(prefix === undefined ? {} : { prefix }),
      ...(cursorStart === undefined ? {} : { start: cursorStart }),
      ...(cursorEnd === undefined ? {} : { end: cursorEnd }),
      reverse,
    });
    if (page.length === 0) break;
    records.push(...page);
    const last = page[page.length - 1]!.key;
    if (reverse) cursorEnd = last;
    else cursorStart = `${last}\u0000`;
  }
  return records;
}
