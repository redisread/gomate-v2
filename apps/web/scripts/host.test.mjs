// Node test runner checks for the web page host (`apps/web/host.js`).
import assert from "node:assert/strict";
import test from "node:test";
import { createHost } from "../host.js";
import { createFakeIdb } from "./fake-idb.mjs";

const CALLBACK = "gomate-auth://auth/callback?code=code-1&state=st-1";

function withLocation(location, fn) {
  const original = Object.getOwnPropertyDescriptor(globalThis, "location");
  Object.defineProperty(globalThis, "location", {
    value: location,
    configurable: true,
    writable: true,
  });
  try {
    return fn();
  } finally {
    if (original) Object.defineProperty(globalThis, "location", original);
    else Reflect.deleteProperty(globalThis, "location");
  }
}

function fakeLocation() {
  let href = "https://gomate.example/consent";
  return {
    get href() {
      return href;
    },
    set href(value) {
      href = value;
    },
  };
}

test("web.build reads version and short revision from the active shell", () => {
  const document = {
    querySelector: (key) => ({ content: key.includes("version") ? "0.1.0-rc.1" : "0123456789" }),
  };
  assert.equal(createHost(null, { document }).call("web.build"), "Web 0.1.0-rc.1 · 01234567");
  assert.equal(createHost(null, {}).call("web.build"), "");
});

test("navigate.top assigns the GoMate callback to the top-level location", () => {
  const location = fakeLocation();
  const result = withLocation(location, () => createHost().call("navigate.top", { url: CALLBACK }));
  assert.deepEqual(result, { navigated: true });
  assert.equal(location.href, CALLBACK);
});

test("navigate.top accepts the alternate gomate scheme and cancel callbacks", () => {
  for (const url of [
    `gomate://auth/callback?code=code-1&state=st-1`,
    `gomate-auth://auth/callback?error=access_denied&state=st-1`,
  ]) {
    const location = fakeLocation();
    withLocation(location, () => createHost().call("navigate.top", { url }));
    assert.equal(location.href, url);
  }
});

test("navigate.top rejects foreign or malformed callbacks without navigating", () => {
  for (const url of [
    "https://evil.example/callback?code=code-1&state=st-1",
    "javascript:alert(1)",
    "gomate-auth://evil.example/auth/callback?code=code-1",
    "gomate-auth://auth/other?code=code-1",
    "gomate-auth://user:pass@auth/callback?code=code-1",
    "gomate-auth://auth:443/callback?code=code-1",
    "",
    null,
    42,
    "not a url",
  ]) {
    const location = fakeLocation();
    assert.throws(
      () => withLocation(location, () => createHost().call("navigate.top", { url })),
      /disallowed callback URL/,
    );
    assert.equal(location.href, "https://gomate.example/consent");
  }
});

test("unknown host functions and missing page locations reject", () => {
  assert.throws(
    () => withLocation(fakeLocation(), () => createHost().call("open", { url: CALLBACK })),
    /no host function open/,
  );
  assert.throws(
    () => withLocation(undefined, () => createHost().call("navigate.top", { url: CALLBACK })),
    /top-level navigation is unavailable/,
  );
});

async function withIdb(fake, fn) {
  const originalFactory = Object.getOwnPropertyDescriptor(globalThis, "indexedDB");
  const originalKeyRange = Object.getOwnPropertyDescriptor(globalThis, "IDBKeyRange");
  const setGlobal = (name, value) => {
    if (value === undefined) Reflect.deleteProperty(globalThis, name);
    else Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  };
  setGlobal("indexedDB", fake?.factory);
  setGlobal("IDBKeyRange", fake?.keyRange);
  try {
    return await fn();
  } finally {
    if (originalFactory) Object.defineProperty(globalThis, "indexedDB", originalFactory);
    else Reflect.deleteProperty(globalThis, "indexedDB");
    if (originalKeyRange) Object.defineProperty(globalThis, "IDBKeyRange", originalKeyRange);
    else Reflect.deleteProperty(globalThis, "IDBKeyRange");
  }
}

test("nsh passes the player as the first arg without replacing page globals", async () => {
  const fake = createFakeIdb();
  const dataset = {};
  const document = { documentElement: { dataset } };
  await withIdb(fake, async () => {
    withDocument(document, () => {
      const host = createHost({ runtime: "nsh-player" });
      assert.deepEqual(host.call("localStore.mark", { state: "idb", reason: "idb" }), {
        marked: true,
      });
      assert.equal(dataset.gomateLocalStore, "idb");
      assert.deepEqual(globalThis.__gomateLocalStore, { state: "idb", reason: "idb" });
    });
    const host = createHost({ runtime: "nsh-player" });
    const name = "gomate-local:u-player";
    assert.deepEqual(await host.call("idb.open", { name }), { opened: true });
    assert.deepEqual(fake.databaseNames(), [name]);
    await host.call("idb.destroy", { name });
  });
});

test("idb host stores JSON values and scans with prefix, bounds, reverse and limit", async () => {
  const fake = createFakeIdb();
  await withIdb(fake, async () => {
    const host = createHost();
    const name = "gomate-local:u-1";
    assert.deepEqual(await host.call("idb.open", { name }), { opened: true });
    assert.deepEqual(fake.databaseNames(), [name]);

    await host.call("idb.put", {
      name,
      table: "meta",
      key: "schema",
      v: JSON.stringify({ version: 1 }),
    });
    assert.deepEqual(await host.call("idb.get", { name, table: "meta", key: "schema" }), {
      v: JSON.stringify({ version: 1 }),
    });
    assert.deepEqual(await host.call("idb.get", { name, table: "meta", key: "missing" }), {
      v: null,
    });

    await host.call("idb.batch", {
      name,
      ops: [
        {
          type: "put",
          table: "conversations",
          key: "conv-a",
          v: JSON.stringify({ id: "conv-a" }),
        },
        {
          type: "put",
          table: "conversations",
          key: "conv-b",
          v: JSON.stringify({ id: "conv-b" }),
        },
        {
          type: "put",
          table: "conversations",
          key: "conv-b:2",
          v: JSON.stringify({ id: "conv-b:2" }),
        },
        {
          type: "put",
          table: "messages",
          key: "conv-a|1",
          v: JSON.stringify({ body: "one" }),
        },
        { type: "put", table: "meta", key: "gone", v: JSON.stringify({ ok: true }) },
        { type: "delete", table: "meta", key: "gone" },
      ],
    });
    await host.call("idb.put", {
      name,
      table: "conversations",
      key: "conv-c",
      v: JSON.stringify({ id: "conv-c" }),
    });
    await host.call("idb.delete", { name, table: "conversations", key: "conv-c" });
    assert.deepEqual(await host.call("idb.get", { name, table: "conversations", key: "conv-c" }), {
      v: null,
    });

    const keys = async (options) => {
      const args = { name, table: "conversations" };
      if (options !== undefined) args.options = options;
      const result = await host.call("idb.scan", args);
      return result.items.map((item) => item.key);
    };
    assert.deepEqual(await keys(), ["conv-a", "conv-b", "conv-b:2"]);
    const messages = await host.call("idb.scan", { name, table: "messages" });
    assert.equal(messages.items.length, 1);
    assert.deepEqual(await keys({ prefix: "conv-b" }), ["conv-b", "conv-b:2"]);
    assert.deepEqual(await keys({ start: "conv-b", end: "conv-b:2" }), ["conv-b"]);
    assert.deepEqual(await keys({ reverse: true, limit: 2 }), ["conv-b:2", "conv-b"]);
    assert.deepEqual(await keys({ limit: 0 }), []);
    assert.deepEqual(await keys({ start: "conv-b:2", end: "conv-b" }), []);

    await host.call("idb.clear", { name });
    assert.deepEqual(await keys(), []);
    assert.deepEqual(await host.call("idb.get", { name, table: "meta", key: "schema" }), {
      v: null,
    });

    await host.call("idb.destroy", { name });
    assert.deepEqual(fake.databaseNames(), []);
    await host.call("idb.open", { name });
    assert.deepEqual(await host.call("idb.get", { name, table: "meta", key: "schema" }), {
      v: null,
    });
    await host.call("idb.destroy", { name });
    assert.deepEqual(fake.databaseNames(), []);
  });
});

test("idb host batch validates every op before writing", async () => {
  const fake = createFakeIdb();
  await withIdb(fake, async () => {
    const host = createHost();
    const name = "gomate-local:u-1";
    await host.call("idb.open", { name });
    await assert.rejects(
      host.call("idb.batch", {
        name,
        ops: [
          { type: "put", table: "meta", key: "before", v: JSON.stringify({ ok: true }) },
          { type: "put", table: "meta", key: "bad", v: 1 },
        ],
      }),
      /invalid local store value/,
    );
    assert.deepEqual(await host.call("idb.get", { name, table: "meta", key: "before" }), {
      v: null,
    });
    assert.equal(await host.call("idb.batch", { name, ops: [] }), null);
  });
});

test("idb host rejects invalid args, unopened databases and missing IndexedDB", async () => {
  const fake = createFakeIdb();
  await withIdb(fake, async () => {
    const host = createHost();
    const name = "gomate-local:u-1";
    await assert.rejects(
      host.call("idb.open", { name: "other:u-1" }),
      /invalid local store database name/,
    );
    await assert.rejects(
      host.call("idb.open", { name: "gomate-local:" }),
      /invalid local store database name/,
    );
    await assert.rejects(
      host.call("idb.get", { name, table: "meta", key: "k" }),
      /local store database is not open/,
    );
    await host.call("idb.open", { name });
    await assert.rejects(
      host.call("idb.put", { name, table: "bad", key: "k", v: "{}" }),
      /invalid local store table/,
    );
    await assert.rejects(
      host.call("idb.put", { name, table: "meta", key: "k", v: 1 }),
      /invalid local store value/,
    );
    await assert.rejects(
      host.call("idb.scan", { name, table: "meta", options: { limit: 1.5 } }),
      /invalid local store scan limit/,
    );
    await host.call("idb.destroy", { name });
  });
  await withIdb(null, async () => {
    const host = createHost();
    await assert.rejects(
      host.call("idb.open", { name: "gomate-local:u-1" }),
      /IndexedDB is unavailable/,
    );
  });
});

test("idb host accepts the callable IDBKeyRange global browsers expose", async () => {
  const fake = createFakeIdb();
  const keyRange = Object.assign(function IDBKeyRange() {}, { bound: fake.keyRange.bound });
  await withIdb({ factory: fake.factory, keyRange }, async () => {
    const host = createHost();
    const name = "gomate-local:u-callable";
    await host.call("idb.open", { name });
    await host.call("idb.put", {
      name,
      table: "meta",
      key: "k",
      v: JSON.stringify(1),
    });
    const rows = await host.call("idb.scan", { name, table: "meta" });
    assert.deepEqual(rows.items, [{ key: "k", v: JSON.stringify(1) }]);
    await host.call("idb.destroy", { name });
  });
});

test("idb host open failure rejects and a later open retries", async () => {
  const fake = createFakeIdb();
  fake.failNextOpen = true;
  await withIdb(fake, async () => {
    const host = createHost();
    const name = "gomate-local:u-1";
    await assert.rejects(host.call("idb.open", { name }), /indexedDB unavailable/);
    assert.deepEqual(await host.call("idb.open", { name }), { opened: true });
    await host.call("idb.destroy", { name });
    assert.deepEqual(fake.databaseNames(), []);
  });
});

test("idb host stops using a connection closed by another tab deleting the database", async () => {
  const fake = createFakeIdb();
  await withIdb(fake, async () => {
    const host = createHost();
    const name = "gomate-local:u-2";
    await host.call("idb.open", { name });
    await host.call("idb.put", {
      name,
      table: "meta",
      key: "k",
      v: JSON.stringify(1),
    });
    await new Promise((resolve, reject) => {
      const request = fake.factory.deleteDatabase(name);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
    assert.deepEqual(fake.databaseNames(), []);
    await assert.rejects(
      host.call("idb.get", { name, table: "meta", key: "k" }),
      /local store database is not open/,
    );
    // Reopening is explicit, like a fresh session, and starts empty.
    await host.call("idb.open", { name });
    assert.deepEqual(await host.call("idb.get", { name, table: "meta", key: "k" }), { v: null });
    await host.call("idb.destroy", { name });
  });
});

function withDocument(document, fn) {
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
  const originalDiagnostic = Object.getOwnPropertyDescriptor(globalThis, "__gomateLocalStore");
  const setGlobal = (name, value) => {
    if (value === undefined) Reflect.deleteProperty(globalThis, name);
    else Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  };
  setGlobal("document", document);
  try {
    return fn();
  } finally {
    if (originalDocument) Object.defineProperty(globalThis, "document", originalDocument);
    else Reflect.deleteProperty(globalThis, "document");
    if (originalDiagnostic) {
      Object.defineProperty(globalThis, "__gomateLocalStore", originalDiagnostic);
    } else Reflect.deleteProperty(globalThis, "__gomateLocalStore");
  }
}

test("localStore.mark writes the root dataset marker and the diagnostic object", () => {
  const dataset = {};
  const document = { documentElement: { dataset } };
  withDocument(document, () => {
    const host = createHost();
    assert.deepEqual(host.call("localStore.mark", { state: "idb", reason: "idb" }), {
      marked: true,
    });
    assert.equal(dataset.gomateLocalStore, "idb");
    assert.equal(dataset.gomateLocalStoreReason, "idb");
    assert.equal("gomateLocalStoreMessage" in dataset, false);
    assert.deepEqual(globalThis.__gomateLocalStore, { state: "idb", reason: "idb" });

    host.call("localStore.mark", {
      state: "memory-error",
      reason: "open-failed",
      message: "boom",
    });
    assert.equal(dataset.gomateLocalStore, "memory-error");
    assert.equal(dataset.gomateLocalStoreReason, "open-failed");
    assert.equal(dataset.gomateLocalStoreMessage, "boom");
    assert.deepEqual(globalThis.__gomateLocalStore, {
      state: "memory-error",
      reason: "open-failed",
      message: "boom",
    });

    // A later mark without a message clears the message attribute.
    host.call("localStore.mark", { state: "memory-expected", reason: "no-bridge" });
    assert.equal(dataset.gomateLocalStore, "memory-expected");
    assert.equal("gomateLocalStoreMessage" in dataset, false);

    // Without a document the diagnostic object is still updated.
    withDocument(undefined, () => {
      assert.deepEqual(
        host.call("localStore.mark", { state: "memory-expected", reason: "unsupported" }),
        { marked: false },
      );
      assert.deepEqual(globalThis.__gomateLocalStore, {
        state: "memory-expected",
        reason: "unsupported",
      });
    });
  });
});

test("localStore.mark rejects invalid states, reasons and messages", () => {
  const host = createHost();
  for (const bad of [
    null,
    [],
    { state: "memory", reason: "no-bridge" },
    { state: "idb", reason: "Bad Reason" },
    { state: "idb", reason: "" },
    { state: "idb", reason: "idb", message: 1 },
    { state: "idb", reason: "idb", message: "x".repeat(501) },
  ]) {
    assert.throws(
      () => host.call("localStore.mark", bad),
      /gomate-local-store:invalid-args: invalid local store/,
    );
  }
});

test("idb host tags unsupported, privacy, blocked and failed opens", async () => {
  await withIdb(null, async () => {
    await assert.rejects(
      createHost().call("idb.open", { name: "gomate-local:u-1" }),
      /gomate-local-store:unsupported: IndexedDB is unavailable/,
    );
  });
  const fake = createFakeIdb();
  await withIdb(fake, async () => {
    const host = createHost();
    const name = "gomate-local:u-1";
    fake.nextOpenError = Object.assign(new Error("denied"), { name: "SecurityError" });
    await assert.rejects(
      host.call("idb.open", { name }),
      /gomate-local-store:privacy-mode: indexedDB unavailable \(SecurityError: denied\)/,
    );
    fake.blockNextOpen = true;
    await assert.rejects(
      host.call("idb.open", { name }),
      /gomate-local-store:blocked: indexedDB open blocked/,
    );
    fake.nextOpenError = Object.assign(new Error("disk is full"), { name: "UnknownError" });
    await assert.rejects(
      host.call("idb.open", { name }),
      /gomate-local-store:open-failed: indexedDB open failed \(UnknownError: disk is full\)/,
    );
    fake.throwNextOpen = Object.assign(new Error("nope"), { name: "InvalidStateError" });
    await assert.rejects(
      host.call("idb.open", { name }),
      /gomate-local-store:privacy-mode: indexedDB unavailable \(InvalidStateError: nope\)/,
    );
    await assert.rejects(
      host.call("idb.open", { name: "other:u-1" }),
      /gomate-local-store:invalid-args: invalid local store database name/,
    );
  });
});
