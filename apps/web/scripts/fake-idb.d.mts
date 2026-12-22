/** Type declarations for the in-memory IndexedDB fake (`scripts/fake-idb.mjs`). */
export interface FakeIdb {
  factory: unknown;
  keyRange: unknown;
  databaseNames(): string[];
  failNextOpen: boolean;
  throwNextOpen: Error | null;
  blockNextOpen: boolean;
  nextOpenError: Error | null;
}

export function createFakeIdb(): FakeIdb;
