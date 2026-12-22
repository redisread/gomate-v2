import { expect, test } from "nsh/test";
import {
  createMemoryLocalStoreHost,
  createNativeLocalStoreHost,
  createWebLocalStoreHost,
  scanAll,
  type LocalRecord,
  type LocalScanOptions,
  type LocalStore,
  type LocalTable,
  type LocalWriteOp,
  type WebLocalStoreBridge,
} from "@gomate/app/local-store";
import contractJson from "../../packages/app/src/local-store/contract-cases.json";
import { createHost } from "./host.js";
import { createFakeIdb } from "./scripts/fake-idb.mjs";
import { createFakeLocalDb } from "./local-db-fake";

/**
 * Shared `LocalStore` contract suite (task #78).
 *
 * The cases live in `packages/app/src/local-store/contract-cases.json` and
 * are executed here against the memory store, the native SQLite adapter
 * (fake `LocalDb` module protocol; the real SQLite store runs the same JSON
 * in `cargo test` of `ext/gomate-native`) and the Web IndexedDB bridge
 * (app side `createWebLocalStoreHost` → `host.js` → fake IndexedDB). The Web
 * run asserts every open really uses IndexedDB and never falls back to memory.
 *
 * Values may use contract markers expanded by both runners:
 * - `{ "$contract": "large" }`: a deterministic large object (text + 200 items).
 * - `{ "$contract": "unserializable" }`: a circular object; a batch
 *   containing it must fail before writing anything.
 */

interface ExpectedItem {
  key: string;
  value?: unknown;
}

interface PutStep {
  do: "put";
  table: string;
  key: string;
  value: unknown;
}

interface GetStep {
  do: "get";
  table: string;
  key: string;
  expect: unknown;
}

interface DeleteStep {
  do: "delete";
  table: string;
  key: string;
}

interface ScanStep {
  do: "scan" | "scanAll";
  table: string;
  options?: LocalScanOptions;
  expectKeys?: string[];
  expect?: ExpectedItem[];
}

interface BatchOp {
  type: "put" | "delete";
  table: string;
  key: string;
  value?: unknown;
}

interface BatchStep {
  do: "batch";
  ops: BatchOp[];
  expectError?: boolean;
}

type ContractStep =
  | PutStep
  | GetStep
  | DeleteStep
  | ScanStep
  | BatchStep
  | { do: "clear" }
  | { do: "destroy" }
  | { do: "reopen" };

interface ContractCase {
  name: string;
  steps: ContractStep[];
}

interface ContractSpec {
  version: number;
  cases: ContractCase[];
}

const contract = contractJson as unknown as ContractSpec;

function tableOf(name: string): LocalTable {
  return name as LocalTable;
}

function markerOf(value: unknown): string | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const keys = Object.keys(value);
  if (keys.length !== 1 || keys[0] !== "$contract") return null;
  const marker = (value as { $contract?: unknown }).$contract;
  return typeof marker === "string" ? marker : null;
}

function largeValue(): unknown {
  return {
    text: "x".repeat(49152),
    items: Array.from({ length: 200 }, (_, i) => ({
      id: `i-${i}`,
      name: `项目-${i}`,
      tags: ["a", "b", i],
      nested: { ok: i % 2 === 0, index: i },
    })),
  };
}

function expandValue(value: unknown): unknown {
  const marker = markerOf(value);
  if (marker === null) return value;
  if (marker === "large") return largeValue();
  if (marker === "unserializable") {
    const loop: Record<string, unknown> = {};
    loop.self = loop;
    return loop;
  }
  throw new Error(`unknown contract marker: ${marker}`);
}

async function runScan(store: LocalStore, step: ScanStep): Promise<void> {
  const table = tableOf(step.table);
  const options = step.options ?? {};
  const records: LocalRecord[] =
    step.do === "scanAll" ? await scanAll(store, table, options) : await store.scan(table, options);
  if (step.expectKeys !== undefined) {
    expect(records.map((record) => record.key)).toEqual(step.expectKeys);
  }
  if (step.expect !== undefined) {
    expect(records).toEqual(
      step.expect.map((item) => ({ key: item.key, value: expandValue(item.value) })),
    );
  }
}

async function runStep(store: LocalStore, step: ContractStep): Promise<void> {
  switch (step.do) {
    case "put":
      await store.put(tableOf(step.table), step.key, expandValue(step.value));
      return;
    case "get":
      expect(await store.get(tableOf(step.table), step.key)).toEqual(expandValue(step.expect));
      return;
    case "delete":
      await store.delete(tableOf(step.table), step.key);
      return;
    case "scan":
    case "scanAll":
      await runScan(store, step);
      return;
    case "batch": {
      const ops: LocalWriteOp[] = step.ops.map((op) =>
        op.type === "put"
          ? { type: "put", table: tableOf(op.table), key: op.key, value: expandValue(op.value) }
          : { type: "delete", table: tableOf(op.table), key: op.key },
      );
      if (step.expectError === true) {
        let failed = false;
        try {
          await store.batch(ops);
        } catch {
          failed = true;
        }
        expect(failed).toBe(true);
      } else {
        await store.batch(ops);
      }
      return;
    }
    case "clear":
      await store.clear();
      return;
    default:
      throw new Error(`unsupported step ${JSON.stringify(step)}`);
  }
}

interface ContractHandle {
  store: LocalStore;
  destroy(): Promise<void>;
}

interface ContractTarget {
  name: string;
  open(userId: string): Promise<ContractHandle>;
}

async function runContract(target: ContractTarget): Promise<number> {
  let opens = 0;
  for (const [caseIndex, currentCase] of contract.cases.entries()) {
    const userId = `contract-${caseIndex}`;
    let handle: ContractHandle | null = await target.open(userId);
    opens += 1;
    let stepIndex = 0;
    try {
      for (const step of currentCase.steps) {
        if (step.do === "destroy") {
          if (handle === null) throw new Error("no open handle");
          await handle.destroy();
          handle = null;
        } else if (step.do === "reopen") {
          if (handle !== null) throw new Error("handle is still open");
          handle = await target.open(userId);
          opens += 1;
        } else {
          if (handle === null) throw new Error("no open handle");
          await runStep(handle.store, step);
        }
        stepIndex += 1;
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const stepText = JSON.stringify(currentCase.steps[stepIndex] ?? null);
      throw new Error(
        `${target.name} › ${currentCase.name} › step ${stepIndex} (${stepText}): ${message}`,
      );
    } finally {
      if (handle !== null) await handle.destroy();
    }
  }
  return opens;
}

test("LocalStore contract: memory store", async () => {
  const host = createMemoryLocalStoreHost();
  const opens = await runContract({ name: "memory", open: (userId) => host.open(userId) });
  expect(opens).toBeGreaterThanOrEqual(contract.cases.length);
});

test("LocalStore contract: native SQLite adapter (LocalDb module protocol)", async () => {
  const fake = createFakeLocalDb();
  const host = createNativeLocalStoreHost(fake.db, "/data/gomate-test");
  const opens = await runContract({
    name: "native-adapter",
    open: (userId) => host.open(userId),
  });
  expect(opens).toBeGreaterThanOrEqual(contract.cases.length);
  // The adapter spoke the native protocol throughout, not memory fallbacks.
  expect(fake.calls.open.every(([dir]) => dir === "/data/gomate-test/gomate-local")).toBe(true);
  expect(fake.calls.open.length).toBe(opens);
  expect(fake.calls.batch.length).toBeGreaterThan(0);
  expect(fake.calls.scan.length).toBeGreaterThan(0);
  expect(fake.calls.destroy).toBeGreaterThanOrEqual(contract.cases.length);
});

test("LocalStore contract: web IndexedDB bridge (app → host.js → fake IndexedDB)", async () => {
  const fake = createFakeIdb();
  const globals = globalThis as unknown as Record<string, unknown>;
  const saved = new Map<string, PropertyDescriptor | undefined>();
  for (const name of ["indexedDB", "IDBKeyRange", "document", "__gomateLocalStore"]) {
    saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  }
  const dataset: Record<string, string> = {};
  globals.indexedDB = fake.factory;
  globals.IDBKeyRange = fake.keyRange;
  globals.document = { documentElement: { dataset } };
  Reflect.deleteProperty(globalThis, "__gomateLocalStore");
  const pageHost = createHost();
  const calls: string[] = [];
  const warnings: string[] = [];
  const errors: string[] = [];
  const bridge: WebLocalStoreBridge = {
    async call(name, args) {
      calls.push(name);
      return pageHost.call(name, args);
    },
  };
  const logger = {
    warn: (message: string) => {
      warnings.push(message);
    },
    error: (message: string) => {
      errors.push(message);
    },
  };
  try {
    const opens = await runContract({
      name: "web-idb",
      async open(userId) {
        const host = createWebLocalStoreHost({ bridge, logger });
        const handle = await host.open(userId);
        // Every open must really use IndexedDB, never a silent memory fallback.
        expect(dataset.gomateLocalStore).toBe("idb");
        expect(dataset.gomateLocalStoreReason).toBe("idb");
        expect(globals.__gomateLocalStore).toEqual({ state: "idb", reason: "idb" });
        expect(fake.databaseNames()).toContain(`gomate-local:${userId}`);
        return handle;
      },
    });
    expect(opens).toBeGreaterThanOrEqual(contract.cases.length);
    expect(calls.filter((name) => name === "idb.open")).toHaveLength(opens);
    for (const name of [
      "idb.get",
      "idb.put",
      "idb.delete",
      "idb.scan",
      "idb.batch",
      "idb.clear",
      "idb.destroy",
      "localStore.mark",
    ]) {
      expect(calls).toContain(name);
    }
    expect(warnings).toEqual([]);
    expect(errors).toEqual([]);
    // Every partition was destroyed at the end of its case.
    expect(fake.databaseNames()).toEqual([]);
  } finally {
    for (const [name, descriptor] of saved) {
      if (descriptor === undefined) Reflect.deleteProperty(globalThis, name);
      else Object.defineProperty(globalThis, name, descriptor);
    }
  }
});

test("memory local store host opens an isolated empty partition per call", async () => {
  const host = createMemoryLocalStoreHost();
  const first = await host.open("u-a");
  const second = await host.open("u-b");
  await first.store.put("meta", "k", { user: "a" });
  expect(await second.store.get("meta", "k")).toBeNull();
});

test("web local store host keeps one IndexedDB database per user", async () => {
  const fake = createFakeIdb();
  const globals = globalThis as unknown as Record<string, unknown>;
  const saved = new Map<string, PropertyDescriptor | undefined>();
  for (const name of ["indexedDB", "IDBKeyRange", "document", "__gomateLocalStore"]) {
    saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  }
  globals.indexedDB = fake.factory;
  globals.IDBKeyRange = fake.keyRange;
  const pageHost = createHost();
  const bridge: WebLocalStoreBridge = {
    async call(name, args) {
      return pageHost.call(name, args);
    },
  };
  try {
    const host = createWebLocalStoreHost({ bridge });
    const first = await host.open("u-a");
    const second = await host.open("u-b");
    await first.store.put("meta", "k", { user: "a" });
    await second.store.put("meta", "k", { user: "b" });
    expect(fake.databaseNames()).toEqual(["gomate-local:u-a", "gomate-local:u-b"]);
    expect(await first.store.get("meta", "k")).toEqual({ user: "a" });
    expect(await second.store.get("meta", "k")).toEqual({ user: "b" });
    await first.destroy();
    expect(fake.databaseNames()).toEqual(["gomate-local:u-b"]);
    expect(await second.store.get("meta", "k")).toEqual({ user: "b" });
    await second.destroy();
    expect(fake.databaseNames()).toEqual([]);
  } finally {
    for (const [name, descriptor] of saved) {
      if (descriptor === undefined) Reflect.deleteProperty(globalThis, name);
      else Object.defineProperty(globalThis, name, descriptor);
    }
  }
});
