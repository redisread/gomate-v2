import { expect, test } from "nsh/test";
import {
  createWebLocalStoreHost,
  openIdbLocalStore,
  type IdbFactoryLike,
  type IdbKeyRangeLike,
} from "@gomate/app/local-store";

test("Web local store runs against the platform IndexedDB when present, else memory fallback", async () => {
  const g = globalThis as unknown as {
    indexedDB?: IdbFactoryLike;
    IDBKeyRange?: IdbKeyRangeLike;
  };
  if (g.indexedDB === undefined || g.IDBKeyRange === undefined) {
    // Headless CI has no IndexedDB: the host falls back to a memory store.
    const host = createWebLocalStoreHost();
    const handle = await host.open("u-headless-fallback");
    await handle.store.put("meta", "schema", { version: 1 });
    expect(await handle.store.get("meta", "schema")).toEqual({ version: 1 });
    await handle.destroy();
    return;
  }

  const userId = `u-idb-browser-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
  const store = await openIdbLocalStore({
    userId,
    factory: g.indexedDB,
    keyRange: g.IDBKeyRange,
  });
  await store.put("meta", "schema", { version: 1 });
  await store.batch([
    { type: "put", table: "conversations", key: "conv-a", value: { id: "conv-a" } },
    { type: "put", table: "conversations", key: "conv-b", value: { id: "conv-b" } },
    { type: "put", table: "conversations", key: "conv-b:2", value: { id: "conv-b:2" } },
  ]);
  expect(await store.get("meta", "schema")).toEqual({ version: 1 });
  expect((await store.scan("conversations")).map((row) => row.key)).toEqual([
    "conv-a",
    "conv-b",
    "conv-b:2",
  ]);
  expect((await store.scan("conversations", { prefix: "conv-b" })).map((row) => row.key)).toEqual([
    "conv-b",
    "conv-b:2",
  ]);
  expect(
    (await store.scan("conversations", { start: "conv-b", end: "conv-b:2" })).map((row) => row.key),
  ).toEqual(["conv-b"]);
  expect(
    (await store.scan("conversations", { reverse: true, limit: 2 })).map((row) => row.key),
  ).toEqual(["conv-b:2", "conv-b"]);
  await store.delete("conversations", "conv-b");
  expect(await store.get("conversations", "conv-b")).toBeNull();
  await store.clear();
  expect(await store.scan("conversations")).toEqual([]);
  await store.destroy();

  const reopened = await openIdbLocalStore({
    userId,
    factory: g.indexedDB,
    keyRange: g.IDBKeyRange,
  });
  expect(await reopened.get("meta", "schema")).toBeNull();
  await reopened.destroy();
});
