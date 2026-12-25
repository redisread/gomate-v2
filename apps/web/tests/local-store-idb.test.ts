import { expect, test } from "nsh/test";
import {
  createWebLocalStoreHost,
  webLocalStoreDatabaseName,
  type WebLocalStoreBridge,
  type WebLocalStoreDiagnostics,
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

function throwingBridge(message: string): WebLocalStoreBridge {
  return {
    async call() {
      throw new Error(message);
    },
  };
}

function captureDiagnostics() {
  const warnings: string[] = [];
  const errors: string[] = [];
  const marks: WebLocalStoreDiagnostics[] = [];
  return {
    warnings,
    errors,
    marks,
    logger: {
      warn: (message: string) => {
        warnings.push(message);
      },
      error: (message: string) => {
        errors.push(message);
      },
    },
    mark: (info: WebLocalStoreDiagnostics) => {
      marks.push(info);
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
  // The normal path marks the page through `localStore.mark` too.
  expect(fake.marks).toEqual([{ state: "idb", reason: "idb" }]);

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

test("Web local store host marks idb mode once and logs no fallback", async () => {
  const fake = createFakeIdbHost();
  const diagnostics = captureDiagnostics();
  const host = createWebLocalStoreHost({ bridge: bridgeOf(fake), logger: diagnostics.logger });
  const first = await host.open("u-idb");
  const second = await host.open("u-idb");
  await first.store.put("meta", "k", { ok: true });
  expect(await second.store.get("meta", "k")).toEqual({ ok: true });
  await first.destroy();
  await second.destroy();
  expect(fake.calls.filter((call) => call.name === "idb.open")).toHaveLength(2);
  expect(fake.marks).toEqual([{ state: "idb", reason: "idb" }]);
  expect(diagnostics.marks).toEqual([]);
  expect(diagnostics.warnings).toEqual([]);
  expect(diagnostics.errors).toEqual([]);
});

test("Web local store host classifies expected fallbacks and reports them once", async () => {
  const cases: Array<{
    label: string;
    bridge: WebLocalStoreBridge | null;
    reason: string;
    detail: string;
  }> = [
    {
      label: "no bridge",
      bridge: null,
      reason: "no-bridge",
      detail: "no host bridge",
    },
    {
      label: "embedding without a host",
      bridge: throwingBridge('nsh/host: this platform has no host:"ERR_FEATURE_UNAVAILABLE"'),
      reason: "no-bridge",
      detail: 'nsh/host: this platform has no host:"ERR_FEATURE_UNAVAILABLE"',
    },
    {
      label: "page host without idb functions",
      bridge: throwingBridge("no host function idb.open"),
      reason: "no-bridge",
      detail: "no host function idb.open",
    },
    {
      label: "browser without IndexedDB",
      bridge: throwingBridge("gomate-local-store:unsupported: IndexedDB is unavailable"),
      reason: "unsupported",
      detail: "IndexedDB is unavailable",
    },
    {
      label: "uncoded unsupported error from an older host",
      bridge: throwingBridge("IndexedDB is unavailable"),
      reason: "unsupported",
      detail: "IndexedDB is unavailable",
    },
    {
      label: "storage blocked by private mode",
      bridge: throwingBridge(
        "gomate-local-store:privacy-mode: indexedDB unavailable (SecurityError: denied)",
      ),
      reason: "privacy-mode",
      detail: "indexedDB unavailable (SecurityError: denied)",
    },
  ];
  for (const item of cases) {
    const diagnostics = captureDiagnostics();
    const host = createWebLocalStoreHost({
      bridge: item.bridge,
      logger: diagnostics.logger,
      mark: diagnostics.mark,
    });
    const first = await host.open("u-expected");
    await first.store.put("meta", "schema", { version: 1 });
    expect(await first.store.get("meta", "schema")).toEqual({ version: 1 });
    // A second open with the same outcome neither repeats the log nor the mark.
    const second = await host.open("u-expected");
    expect(await second.store.get("meta", "schema")).toBeNull();
    await first.destroy();
    expect(await first.store.get("meta", "schema")).toBeNull();
    await second.destroy();

    const expectedMark = { state: "memory-expected", reason: item.reason, message: item.detail };
    expect(diagnostics.marks).toEqual([expectedMark]);
    expect(diagnostics.errors).toEqual([]);
    expect(diagnostics.warnings).toHaveLength(1);
    expect(diagnostics.warnings[0]).toContain(
      `[gomate-local-store] memory-expected (${item.reason})`,
    );
    expect(diagnostics.warnings[0]).toContain(item.detail);
  }
});

test("Web local store host classifies unexpected failures, logs console.error and still works", async () => {
  const cases: Array<{
    label: string;
    bridge: WebLocalStoreBridge;
    reason: string;
    detail: string;
  }> = [
    {
      label: "idb.open failed",
      bridge: bridgeOf(createFakeIdbHost({ failOpen: true })),
      reason: "open-failed",
      detail: "indexedDB open failed (fake)",
    },
    {
      label: "idb.open blocked",
      bridge: bridgeOf(
        createFakeIdbHost({ failOpen: "gomate-local-store:blocked: indexedDB open blocked" }),
      ),
      reason: "blocked",
      detail: "indexedDB open blocked",
    },
    {
      label: "idb.open returned an invalid response",
      bridge: bridgeOf(createFakeIdbHost({ openResult: { opened: false } })),
      reason: "protocol-error",
      detail: "idb.open returned an invalid response",
    },
    {
      label: "uncoded failure from an older host",
      bridge: throwingBridge("boom"),
      reason: "open-failed",
      detail: "boom",
    },
  ];
  for (const item of cases) {
    const diagnostics = captureDiagnostics();
    const host = createWebLocalStoreHost({
      bridge: item.bridge,
      logger: diagnostics.logger,
      mark: diagnostics.mark,
    });
    const first = await host.open("u-error");
    await first.store.put("meta", "schema", { version: 2 });
    expect(await first.store.get("meta", "schema")).toEqual({ version: 2 });
    const second = await host.open("u-error");
    await first.destroy();
    await second.destroy();

    const expectedMark = { state: "memory-error", reason: item.reason, message: item.detail };
    expect(diagnostics.marks).toEqual([expectedMark]);
    expect(diagnostics.warnings).toEqual([]);
    expect(diagnostics.errors).toHaveLength(1);
    expect(diagnostics.errors[0]).toContain(`[gomate-local-store] memory-error (${item.reason})`);
    expect(diagnostics.errors[0]).toContain(item.detail);
  }
});

test("Web local store host trims long failure messages for the page marker", async () => {
  const diagnostics = captureDiagnostics();
  const long = `boom ${"x".repeat(800)}`;
  const host = createWebLocalStoreHost({
    bridge: throwingBridge(long),
    logger: diagnostics.logger,
    mark: diagnostics.mark,
  });
  const handle = await host.open("u-long");
  await handle.store.put("meta", "k", 1);
  expect(await handle.store.get("meta", "k")).toBe(1);
  await handle.destroy();
  expect(diagnostics.marks).toHaveLength(1);
  expect(diagnostics.marks[0]).toEqual({
    state: "memory-error",
    reason: "open-failed",
    message: long.slice(0, 500),
  });
  expect(diagnostics.errors).toEqual([
    `[gomate-local-store] memory-error (open-failed): ${long.slice(0, 500)}`,
  ]);
});
