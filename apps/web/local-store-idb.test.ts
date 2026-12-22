import { expect, test } from "nsh/test";
import {
  createWebLocalStoreHost,
  openIdbLocalStore,
  webLocalStoreDatabaseName,
} from "@gomate/app/local-store";
import { createFakeIdb } from "./idb-fake";

test("IdbLocalStore stores JSON values and scans with prefix, bounds, reverse and limit", async () => {
  const fake = createFakeIdb();
  expect(webLocalStoreDatabaseName("u-1")).toBe("gomate-local:u-1");
  const store = await openIdbLocalStore({
    userId: "u-1",
    factory: fake.factory,
    keyRange: fake.keyRange,
  });
  expect(fake.databaseNames()).toEqual(["gomate-local:u-1"]);

  await store.put("meta", "schema", { version: 1 });
  const schema = await store.get<{ version: number }>("meta", "schema");
  expect(schema).toEqual({ version: 1 });
  expect(await store.get("meta", "missing")).toBeNull();

  await store.batch([
    { type: "put", table: "conversations", key: "conv-a", value: { id: "conv-a" } },
    { type: "put", table: "conversations", key: "conv-b", value: { id: "conv-b" } },
    { type: "put", table: "conversations", key: "conv-b:2", value: { id: "conv-b:2" } },
    { type: "put", table: "messages", key: "conv-a|1", value: { body: "one" } },
  ]);
  await store.put("conversations", "conv-c", { id: "conv-c" });
  await store.delete("conversations", "conv-c");
  expect(await store.get("conversations", "conv-c")).toBeNull();

  const all = await store.scan<{ id: string }>("conversations");
  expect(all.map((row) => row.key)).toEqual(["conv-a", "conv-b", "conv-b:2"]);
  expect(await store.scan("messages")).toHaveLength(1);
  const prefix = await store.scan<{ id: string }>("conversations", { prefix: "conv-b" });
  expect(prefix.map((row) => row.key)).toEqual(["conv-b", "conv-b:2"]);
  const bounded = await store.scan<{ id: string }>("conversations", {
    start: "conv-b",
    end: "conv-b:2",
  });
  expect(bounded.map((row) => row.key)).toEqual(["conv-b"]);
  const reversed = await store.scan<{ id: string }>("conversations", { reverse: true, limit: 2 });
  expect(reversed.map((row) => row.key)).toEqual(["conv-b:2", "conv-b"]);
  expect(await store.scan("conversations", { limit: 0 })).toEqual([]);
  expect(await store.scan("conversations", { start: "conv-b:2", end: "conv-b" })).toEqual([]);

  await store.clear();
  expect(await store.scan("conversations")).toEqual([]);
  expect(await store.get("meta", "schema")).toBeNull();
});

test("IdbLocalStore batch fails before writing when a value cannot be serialized", async () => {
  const fake = createFakeIdb();
  const store = await openIdbLocalStore({
    userId: "u-1",
    factory: fake.factory,
    keyRange: fake.keyRange,
  });
  const loop: Record<string, unknown> = {};
  loop.self = loop;
  let failed = false;
  try {
    await store.batch([
      { type: "put", table: "meta", key: "before", value: { ok: true } },
      { type: "put", table: "meta", key: "bad", value: loop },
    ]);
  } catch {
    failed = true;
  }
  expect(failed).toBe(true);
  expect(await store.get("meta", "before")).toBeNull();
  await store.batch([]);
});

test("IdbLocalStore destroy closes the connection and deletes the user's database", async () => {
  const fake = createFakeIdb();
  const store = await openIdbLocalStore({
    userId: "u-2",
    factory: fake.factory,
    keyRange: fake.keyRange,
  });
  await store.put("meta", "schema", { version: 1 });
  expect(fake.databaseNames()).toEqual(["gomate-local:u-2"]);
  await store.destroy();
  expect(fake.databaseNames()).toEqual([]);
  // Opening the same user again yields an empty partition.
  const reopened = await openIdbLocalStore({
    userId: "u-2",
    factory: fake.factory,
    keyRange: fake.keyRange,
  });
  expect(await reopened.get("meta", "schema")).toBeNull();
  await reopened.destroy();
});

test("WebLocalStoreHost uses IndexedDB when available and falls back to memory otherwise", async () => {
  const fake = createFakeIdb();
  const host = createWebLocalStoreHost({ factory: fake.factory, keyRange: fake.keyRange });
  const handle = await host.open("u-3");
  await handle.store.put("meta", "schema", { version: 1 });
  expect(fake.databaseNames()).toEqual(["gomate-local:u-3"]);
  await handle.destroy();
  expect(fake.databaseNames()).toEqual([]);

  // No IndexedDB (or private-mode rejection): the session still works in memory.
  const missing = createWebLocalStoreHost({ factory: null, keyRange: null });
  const memoryHandle = await missing.open("u-4");
  await memoryHandle.store.put("meta", "schema", { version: 1 });
  expect(await memoryHandle.store.get("meta", "schema")).toEqual({ version: 1 });
  await memoryHandle.destroy();
  expect(await memoryHandle.store.get("meta", "schema")).toBeNull();

  fake.failNextOpen = true;
  const failing = createWebLocalStoreHost({ factory: fake.factory, keyRange: fake.keyRange });
  const fallback = await failing.open("u-5");
  await fallback.store.put("meta", "schema", { version: 2 });
  expect(await fallback.store.get("meta", "schema")).toEqual({ version: 2 });
  expect(fake.databaseNames()).toEqual([]);
  await fallback.destroy();
});
