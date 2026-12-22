import { expect, test } from "nsh/test";
import {
  createWebLocalStoreHost,
  webLocalStoreDatabaseName,
  type WebLocalStoreBridge,
} from "@gomate/app/local-store";
import { createFakeIdbHost, type FakeIdbHost } from "./idb-host-fake";

function bridgeOf(host: FakeIdbHost): WebLocalStoreBridge {
  return {
    async call(name, args) {
      const handler = host.handlers[name];
      if (handler === undefined) throw new Error(`no host function ${name}`);
      return handler(args);
    },
  };
}

test("Web bridge stores JSON values and scans through the page host protocol", async () => {
  const fake = createFakeIdbHost();
  const bridge = bridgeOf(fake);
  expect(webLocalStoreDatabaseName("u-1")).toBe("gomate-local:u-1");
  const handle = await createWebLocalStoreHost({ bridge }).open("u-1");
  const store = handle.store;
  expect(fake.databaseNames()).toEqual(["gomate-local:u-1"]);
  expect(fake.calls[0]?.name).toBe("idb.open");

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
  expect(fake.storedKeys("gomate-local:u-1", "conversations")).toEqual([
    "conv-a",
    "conv-b",
    "conv-b:2",
  ]);

  await store.clear();
  expect(await store.scan("conversations")).toEqual([]);
  expect(await store.get("meta", "schema")).toBeNull();

  await handle.destroy();
  expect(fake.databaseNames()).toEqual([]);
  // Opening the same user again yields an empty partition.
  const reopened = await createWebLocalStoreHost({ bridge }).open("u-1");
  expect(await reopened.store.get("meta", "schema")).toBeNull();
  await reopened.destroy();
});

test("Web bridge batch fails before calling the host when a value cannot be serialized", async () => {
  const fake = createFakeIdbHost();
  const handle = await createWebLocalStoreHost({ bridge: bridgeOf(fake) }).open("u-1");
  const loop: Record<string, unknown> = {};
  loop.self = loop;
  let failed = false;
  try {
    await handle.store.batch([
      { type: "put", table: "meta", key: "before", value: { ok: true } },
      { type: "put", table: "meta", key: "bad", value: loop },
    ]);
  } catch {
    failed = true;
  }
  expect(failed).toBe(true);
  expect(await handle.store.get("meta", "before")).toBeNull();
  expect(fake.calls.filter((call) => call.name === "idb.batch")).toEqual([]);
  const callsBefore = fake.calls.length;
  await handle.store.batch([]);
  expect(fake.calls.length).toBe(callsBefore);
  await handle.destroy();
});

test("Web local store host falls back to memory when the bridge is absent or cannot open IndexedDB", async () => {
  const missing = createWebLocalStoreHost({ bridge: null });
  const memoryHandle = await missing.open("u-memory");
  await memoryHandle.store.put("meta", "schema", { version: 1 });
  expect(await memoryHandle.store.get("meta", "schema")).toEqual({ version: 1 });
  await memoryHandle.destroy();
  expect(await memoryHandle.store.get("meta", "schema")).toBeNull();

  const failingFake = createFakeIdbHost({ failOpen: true });
  const failing = createWebLocalStoreHost({ bridge: bridgeOf(failingFake) });
  const fallback = await failing.open("u-fallback");
  await fallback.store.put("meta", "schema", { version: 2 });
  expect(await fallback.store.get("meta", "schema")).toEqual({ version: 2 });
  expect(failingFake.databaseNames()).toEqual([]);
  await fallback.destroy();
  expect(await fallback.store.get("meta", "schema")).toBeNull();

  const unavailable = createWebLocalStoreHost({
    bridge: {
      async call() {
        throw new Error("this page has no host");
      },
    },
  });
  const unavailableHandle = await unavailable.open("u-unavailable");
  await unavailableHandle.store.put("meta", "schema", { version: 3 });
  expect(await unavailableHandle.store.get("meta", "schema")).toEqual({ version: 3 });
  await unavailableHandle.destroy();
  expect(await unavailableHandle.store.get("meta", "schema")).toBeNull();
});
