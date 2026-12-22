/** Type declarations for the in-memory IndexedDB fake (`scripts/fake-idb.mjs`). */
export interface FakeIdbRecord {
  ns: string;
  k: string;
  v: string;
}

export interface FakeIdbDatabase {
  version: number;
  stores: Map<string, { records: Map<string, FakeIdbRecord> }>;
  connections: Set<unknown>;
}

export interface FakeIdb {
  factory: unknown;
  keyRange: unknown;
  databaseNames(): string[];
  databases: Map<string, FakeIdbDatabase>;
  failNextOpen: boolean;
  throwNextOpen: Error | null;
  blockNextOpen: boolean;
  nextOpenError: Error | null;
}

export function createFakeIdb(): FakeIdb;
