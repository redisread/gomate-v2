import { expect, test } from "nsh/test";
import {
  createMemoryStore,
  createNativeLocalStore,
  LOCAL_SCHEMA_VERSION,
  LocalRepository,
  META_CONVERSATIONS_SYNC_KEY,
  META_SCHEMA_KEY,
  messageFloorEnd,
  messageKey,
  messagePrefix,
  myActivitiesKey,
  outboxKey,
  padMessageId,
  prepareLocalStore,
  scanAll,
  type LocalDbModule,
  type LocalDbScanOptions,
  type LocalStore,
  type OutboxItem,
} from "@gomate/app/local-store";
import {
  makeActivity,
  makeConversation,
  makeGroupConversation,
  makeMessage,
  makeNotice,
} from "./local-store-fixtures";

test("memory store round-trips JSON values and deletes by key", async () => {
  const store = createMemoryStore();
  expect(await store.get("meta", "k")).toBeNull();
  const value = { id: "c1", nested: { list: [1, 2, 3] }, flag: true };
  await store.put("meta", "k", value);
  const first = await store.get<typeof value>("meta", "k");
  expect(first).toEqual(value);
  // Values are copies, never shared identities.
  if (first !== null) first.flag = false;
  expect(await store.get<typeof value>("meta", "k")).toEqual(value);
  await store.delete("meta", "k");
  expect(await store.get("meta", "k")).toBeNull();
  // Deleting a missing key is fine.
  await store.delete("meta", "missing");
});

test("memory store scans by prefix, range, direction and limit", async () => {
  const store = createMemoryStore();
  for (const key of ["c|0003", "c|0001", "c|0002", "d|0001"]) {
    await store.put("messages", key, { key });
  }
  const keys = async (options: Parameters<LocalStore["scan"]>[1]): Promise<string[]> =>
    (await store.scan("messages", options)).map((record) => record.key);

  expect(await keys({})).toEqual(["c|0001", "c|0002", "c|0003", "d|0001"]);
  expect(await keys({ prefix: "c|" })).toEqual(["c|0001", "c|0002", "c|0003"]);
  expect(await keys({ prefix: "c|", reverse: true })).toEqual(["c|0003", "c|0002", "c|0001"]);
  expect(await keys({ prefix: "c|", limit: 2 })).toEqual(["c|0001", "c|0002"]);
  expect(await keys({ prefix: "c|", reverse: true, limit: 2 })).toEqual(["c|0003", "c|0002"]);
  expect(await keys({ start: "c|0001", end: "c|0003" })).toEqual(["c|0001", "c|0002"]);
  expect(await keys({ prefix: "c|", start: "c|0002" })).toEqual(["c|0002", "c|0003"]);
  expect(await keys({ prefix: "c|", limit: 0 })).toEqual([]);
  expect(await keys({ prefix: "zz|" })).toEqual([]);
  expect(await keys({ start: "d|", end: "c|" })).toEqual([]);
});

test("memory store batch applies all writes or none", async () => {
  const store = createMemoryStore();
  await store.put("meta", "k", { old: true });
  await store.batch([
    { type: "put", table: "messages", key: "c|0001", value: { id: "1" } },
    { type: "put", table: "meta", key: "k", value: { old: false } },
    { type: "delete", table: "meta", key: "gone" },
  ]);
  expect(await store.get("messages", "c|0001")).toEqual({ id: "1" });
  expect(await store.get("meta", "k")).toEqual({ old: false });

  // A value JSON cannot serialize fails the whole batch before any write.
  const circular: Record<string, unknown> = {};
  circular.self = circular;
  let failed = false;
  try {
    await store.batch([
      { type: "put", table: "messages", key: "c|0002", value: { ok: true } },
      { type: "put", table: "messages", key: "c|0003", value: circular },
    ]);
  } catch {
    failed = true;
  }
  expect(failed).toBe(true);
  expect(await store.get("messages", "c|0002")).toBeNull();
  expect(await store.get("messages", "c|0003")).toBeNull();
});

test("memory store clear removes every table", async () => {
  const store = createMemoryStore();
  await store.put("conversations", "c1", { id: "c1" });
  await store.put("messages", "c1|0001", { id: "1" });
  await store.clear();
  expect(await store.get("conversations", "c1")).toBeNull();
  expect(await store.scan("messages")).toEqual([]);
});

test("message keys sort numerically across the whole 64-bit id range", async () => {
  const store = createMemoryStore();
  const ids = [
    "9",
    "10",
    "9999999999999999", // 16 digits, just above 2^53
    "10000000000000000",
    "9007199254740993",
    "9223372036854775806",
    "9223372036854775807", // i64::MAX, 19 digits
  ];
  for (const id of ids) {
    await store.put("messages", messageKey("conv-1", id), { id });
  }
  const records = await store.scan<{ id: string }>("messages");
  expect(records.map((record) => record.value.id)).toEqual([
    "9",
    "10",
    "9007199254740993",
    "9999999999999999",
    "10000000000000000",
    "9223372036854775806",
    "9223372036854775807",
  ]);
});

test("message ids outside the integer range and invalid ids are rejected", () => {
  expect(padMessageId("9223372036854775807")).toBe("9223372036854775807");
  expect(padMessageId("1")).toBe("0000000000000000001");
  for (const bad of [
    "",
    "abc",
    "00000000000000000001",
    "9223372036854775808",
    "99999999999999999999",
    "1|2",
  ]) {
    let threw = false;
    try {
      padMessageId(bad);
    } catch {
      threw = true;
    }
    expect(threw).toBe(true);
  }
});

test("message floor end bounds ids <= floor under a conversation prefix", async () => {
  const store = createMemoryStore();
  for (const id of ["1", "2", "3", "4", "5", "10"]) {
    await store.put("messages", messageKey("conv-a", id), { id });
  }
  await store.put("messages", messageKey("conv-b", "1"), { id: "1" });
  const below = await store.scan<{ id: string }>("messages", {
    start: messagePrefix("conv-a"),
    end: messageFloorEnd("conv-a", "3"),
  });
  expect(below.map((record) => record.value.id)).toEqual(["1", "2", "3"]);
  const belowTen = await store.scan<{ id: string }>("messages", {
    start: messagePrefix("conv-a"),
    end: messageFloorEnd("conv-a", "10"),
  });
  expect(belowTen.map((record) => record.value.id)).toEqual(["1", "2", "3", "4", "5", "10"]);
  const belowZero = await store.scan("messages", {
    start: messagePrefix("conv-a"),
    end: messageFloorEnd("conv-a", "0"),
  });
  expect(belowZero).toEqual([]);
});

test("outbox and my-activities keys encode target, time and filter", async () => {
  const older = outboxKey({
    kind: "message",
    conversation_id: "conv-1",
    created_at: 1000,
    op_key: "k1",
  });
  const newer = outboxKey({
    kind: "message",
    conversation_id: "conv-1",
    created_at: 2000,
    op_key: "k2",
  });
  const ask = outboxKey({ kind: "ask_host", activity_id: "act-1", created_at: 1500, op_key: "k3" });
  expect(older < newer).toBe(true);
  expect(older.startsWith("c:conv-1|")).toBe(true);
  expect(ask.startsWith("a:act-1|")).toBe(true);

  const filter = { role: "joined" as const, when: "upcoming" as const };
  const late = myActivitiesKey(filter, "2026-12-26T08:30:00.000Z", "act-a");
  const early = myActivitiesKey(filter, "2026-12-25T08:30:00.000Z", "act-b");
  // Newest start time first within a filter prefix.
  expect(late < early).toBe(true);
  expect(late.startsWith("joined|upcoming|")).toBe(true);
  expect(late.endsWith("|act-a")).toBe(true);

  for (const bad of [
    () => outboxKey({ kind: "message", conversation_id: "a|b", created_at: 1, op_key: "k" }),
    () => outboxKey({ kind: "message", conversation_id: "conv-1", created_at: -1, op_key: "k" }),
    () => myActivitiesKey(filter, "not-a-date", "act-a"),
    () => messageKey("conv|1", "1"),
  ]) {
    expect(() => bad()).toThrow();
  }
});

interface FakeLocalDb {
  db: LocalDbModule;
  calls: {
    open: Array<[string, string]>;
    close: number;
    destroy: number;
    clear: number;
    batch: string[];
    scan: Array<{ namespace: string; options: LocalDbScanOptions }>;
  };
  tables: Map<string, Map<string, string>>;
}

/** In-memory stand-in for the Rust `LocalDb` module's exact protocol. */
function fakeLocalDb(): FakeLocalDb {
  const tables = new Map<string, Map<string, string>>();
  const calls: FakeLocalDb["calls"] = {
    open: [],
    close: 0,
    destroy: 0,
    clear: 0,
    batch: [],
    scan: [],
  };
  const table = (ns: string): Map<string, string> => {
    let records = tables.get(ns);
    if (records === undefined) {
      records = new Map();
      tables.set(ns, records);
    }
    return records;
  };
  const db: LocalDbModule = {
    async open(dir, userId) {
      calls.open.push([dir, userId]);
      tables.clear();
    },
    async close() {
      calls.close++;
    },
    async get(ns, key) {
      return tables.get(ns)?.get(key) ?? null;
    },
    async put(ns, key, value) {
      expect(typeof value).toBe("string");
      table(ns).set(key, value);
    },
    async delete(ns, key) {
      tables.get(ns)?.delete(key);
    },
    async scan(ns, options) {
      calls.scan.push({ namespace: ns, options });
      const records = tables.get(ns);
      if (records === undefined) return [];
      let keys = [...records.keys()].filter((key) => {
        if (options.prefix !== undefined && !key.startsWith(options.prefix)) return false;
        if (options.start !== undefined && key < options.start) return false;
        if (options.end !== undefined && key >= options.end) return false;
        return true;
      });
      keys.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      if (options.reverse === true) keys.reverse();
      if (options.limit !== undefined) keys = keys.slice(0, options.limit);
      return keys.map((key) => ({ key, value: records.get(key) ?? "" }));
    },
    async batch(opsJson) {
      calls.batch.push(opsJson);
      const ops = JSON.parse(opsJson) as Array<{
        op: string;
        table: string;
        key: string;
        value?: unknown;
      }>;
      const staged = ops.map((op) => ({
        ...op,
        text: op.op === "put" ? JSON.stringify(op.value) : null,
      }));
      for (const op of staged) {
        if (op.op === "put" && op.text !== null) table(op.table).set(op.key, op.text);
        if (op.op === "del") tables.get(op.table)?.delete(op.key);
      }
    },
    async clear() {
      calls.clear++;
      tables.clear();
    },
    async destroy() {
      calls.destroy++;
      tables.clear();
    },
  };
  return { db, calls, tables };
}

test("native store adapter speaks the LocalDb protocol", async () => {
  const fake = fakeLocalDb();
  const store = await createNativeLocalStore(fake.db, {
    dir: "/data/gomate-local",
    userId: "user-1",
  });
  expect(fake.calls.open).toEqual([["/data/gomate-local", "user-1"]]);

  await store.put("meta", "k", { n: 1, list: ["a"] });
  expect(fake.tables.get("meta")?.get("k")).toBe('{"n":1,"list":["a"]}');
  expect(await store.get("meta", "k")).toEqual({ n: 1, list: ["a"] });
  expect(await store.get("meta", "missing")).toBeNull();

  await store.delete("meta", "k");
  expect(await store.get("meta", "k")).toBeNull();

  await store.put("messages", "c|0002", { id: "2" });
  await store.put("messages", "c|0001", { id: "1" });
  const scanned = await store.scan<{ id: string }>("messages", {
    prefix: "c|",
    reverse: true,
    limit: 1,
  });
  expect(scanned).toEqual([{ key: "c|0002", value: { id: "2" } }]);
  // Undefined options are omitted from the JSON object sent to Rust.
  expect(fake.calls.scan[0]).toEqual({
    namespace: "messages",
    options: { prefix: "c|", reverse: true, limit: 1 },
  });

  await store.batch([
    { type: "put", table: "messages", key: "c|0003", value: { id: "3" } },
    { type: "delete", table: "messages", key: "c|0001" },
  ]);
  expect(JSON.parse(fake.calls.batch[0]!)).toEqual([
    { op: "put", table: "messages", key: "c|0003", value: { id: "3" } },
    { op: "del", table: "messages", key: "c|0001" },
  ]);
  expect(await store.scan("messages")).toHaveLength(2);

  // Empty batches never reach the native module.
  await store.batch([]);
  expect(fake.calls.batch).toHaveLength(1);

  await store.clear();
  expect(fake.calls.clear).toBe(1);
  expect(await store.scan("messages")).toEqual([]);
});

test("native store adapter surfaces native errors as rejections", async () => {
  const fake = fakeLocalDb();
  const store = await createNativeLocalStore(fake.db, { dir: "/data", userId: "u1" });
  fake.db.get = async () => {
    throw new Error("LocalDb: database error (disk I/O)");
  };
  let message = "";
  try {
    await store.get("meta", "k");
  } catch (error) {
    message = error instanceof Error ? error.message : String(error);
  }
  expect(message).toContain("disk I/O");
});

test("prepareLocalStore sets the schema and clears stale caches on mismatch", async () => {
  const store = createMemoryStore();
  await prepareLocalStore(store);
  expect(await store.get("meta", META_SCHEMA_KEY)).toEqual({ version: LOCAL_SCHEMA_VERSION });

  await store.put("conversations", "c1", { id: "c1" });
  await store.put(
    "messages",
    messageKey("c1", "1"),
    makeMessage({ id: "1", conversation_id: "c1" }),
  );
  await store.put("meta", META_CONVERSATIONS_SYNC_KEY, {
    synced_at: "2026-12-20T01:00:00.000Z",
    full_synced_at: "2026-12-20T01:00:00.000Z",
  });
  await store.put("outbox", "c:c1|000000000001000|op-1", { op_key: "op-1" });
  await store.put("activities", "act-1", makeActivity({ id: "act-1" }));

  // Matching schema: data stays.
  await prepareLocalStore(store);
  expect(await store.get("conversations", "c1")).not.toBeNull();
  expect(await store.get("outbox", "c:c1|000000000001000|op-1")).not.toBeNull();

  // Older schema: cached reads and watermarks are dropped, unsent outbox is kept.
  await store.put("meta", META_SCHEMA_KEY, { version: LOCAL_SCHEMA_VERSION - 1 });
  await prepareLocalStore(store);
  expect(await store.get("meta", META_SCHEMA_KEY)).toEqual({ version: LOCAL_SCHEMA_VERSION });
  expect(await store.get("conversations", "c1")).toBeNull();
  expect(await store.scan("messages")).toEqual([]);
  expect(await store.get("activities", "act-1")).toBeNull();
  expect(await store.get("meta", META_CONVERSATIONS_SYNC_KEY)).toBeNull();
  expect(await store.get("outbox", "c:c1|000000000001000|op-1")).toEqual({ op_key: "op-1" });
});

/** Wraps a store so single scans without an explicit limit stop after `cap` records, like the native LocalDb. */
function withScanCap(store: LocalStore, cap: number): LocalStore {
  return {
    ...store,
    scan<T>(
      table: Parameters<LocalStore["scan"]>[0],
      options: Parameters<LocalStore["scan"]>[1] = {},
    ) {
      const limit = options.limit === undefined ? cap : options.limit;
      return store.scan<T>(table, { ...options, limit });
    },
  };
}

test("scanAll pages through a capped store in both directions with bounds", async () => {
  const base = createMemoryStore();
  for (const key of ["a", "a-long", "a|1", "a|2", "b|1", "b|2", "b|3", "b|4"]) {
    await base.put("messages", key, { key });
  }
  for (const cap of [1, 2, 3]) {
    const capped = withScanCap(base, cap);
    expect((await scanAll(capped, "messages")).map((record) => record.key)).toEqual([
      "a",
      "a-long",
      "a|1",
      "a|2",
      "b|1",
      "b|2",
      "b|3",
      "b|4",
    ]);
    expect(
      (await scanAll(capped, "messages", { prefix: "b|", reverse: true })).map(
        (record) => record.key,
      ),
    ).toEqual(["b|4", "b|3", "b|2", "b|1"]);
    expect(
      (await scanAll(capped, "messages", { prefix: "a", start: "a|1", end: "b|2" })).map(
        (record) => record.key,
      ),
    ).toEqual(["a|1", "a|2"]);
    expect(
      (await scanAll(capped, "messages", { reverse: true, start: "a-long", end: "b|4" })).map(
        (record) => record.key,
      ),
    ).toEqual(["b|3", "b|2", "b|1", "a|2", "a|1", "a-long"]);
  }
});

test("repository reads match the memory store when scan pages are capped", async () => {
  const CAP = 3;
  const memory = new LocalRepository(createMemoryStore());
  const paged = new LocalRepository(withScanCap(createMemoryStore(), CAP));

  const notices = Array.from({ length: 8 }, (_, index) =>
    makeNotice({
      id: `notice-${String(index + 1).padStart(2, "0")}`,
      created_at: `2026-12-20T00:00:${String(index).padStart(2, "0")}.000Z`,
    }),
  );
  const conversations = Array.from({ length: 8 }, (_, index) =>
    makeConversation({
      id: `conv-${String(index + 1).padStart(2, "0")}`,
      created_at: `2026-12-20T00:00:${String(index).padStart(2, "0")}.000Z`,
    }),
  );
  const messages = Array.from({ length: 8 }, (_, index) =>
    makeMessage({
      id: String(index + 1),
      conversation_id: "conv-01",
      body: `message ${index + 1}`,
    }),
  );
  const outbox: OutboxItem[] = Array.from({ length: 8 }, (_, index) => ({
    kind: "message",
    op_key: `op-${String(index + 1).padStart(2, "0")}`,
    conversation_id: `conv-${String((index % 8) + 1).padStart(2, "0")}`,
    body: `queued ${index + 1}`,
    context_activity_id: null,
    state: "pending",
    attempts: 0,
    created_at: index + 1,
    next_attempt_at: index + 1,
    lease_until: null,
    error_code: null,
    server_message_id: null,
  }));
  const activities = Array.from({ length: 8 }, (_, index) =>
    makeActivity({
      id: `act-${String(index + 1).padStart(2, "0")}`,
      starts_at: `2026-12-${String(20 + index).padStart(2, "0")}T08:30:00.000Z`,
    }),
  );

  for (const repo of [memory, paged]) {
    await repo.mergeNotices(notices);
    await repo.applyConversations(conversations);
    await repo.mergeMessages("conv-01", messages);
    await repo.mergeMessages("conv-02", [makeMessage({ id: "1", conversation_id: "conv-02" })]);
    for (const item of outbox) await repo.putOutboxItem(item);
    await repo.replaceMyActivities({ role: "joined", when: "upcoming" }, activities);
    await repo.putActivity({ ...activities[0]!, id: "act-extra" });
  }

  expect((await paged.listNotices()).map((item) => item.id)).toEqual(
    (await memory.listNotices()).map((item) => item.id),
  );
  expect((await paged.listConversations()).map((item) => item.id)).toEqual(
    (await memory.listConversations()).map((item) => item.id),
  );
  expect(await paged.listConversations()).toHaveLength(8);
  expect((await paged.listOutbox()).map((item) => item.op_key)).toEqual(
    (await memory.listOutbox()).map((item) => item.op_key),
  );
  expect(await paged.listOutbox()).toHaveLength(8);
  expect(
    (await paged.listMyActivities({ role: "joined", when: "upcoming" })).map((item) => item.id),
  ).toEqual(
    (await memory.listMyActivities({ role: "joined", when: "upcoming" })).map((item) => item.id),
  );
  expect(await paged.listMyActivities({ role: "joined", when: "upcoming" })).toHaveLength(8);
  expect((await paged.listMessages("conv-01")).map((item) => item.id)).toEqual(
    (await memory.listMessages("conv-01")).map((item) => item.id),
  );

  await memory.markAllNoticesRead("2026-12-20T09:00:00.000Z");
  await paged.markAllNoticesRead("2026-12-20T09:00:00.000Z");
  expect(
    (await paged.listNotices()).every((item) => item.read_at === "2026-12-20T09:00:00.000Z"),
  ).toBe(true);
  expect((await paged.listNotices()).map((item) => item.read_at)).toEqual(
    (await memory.listNotices()).map((item) => item.read_at),
  );

  // Gone conversation: every message is cleared past the cap, and its unsent
  // outbox rows fail with conversation_gone instead of being retried.
  await memory.applyConversation(makeGroupConversation("conv-01", { membership: null }));
  await paged.applyConversation(makeGroupConversation("conv-01", { membership: null }));
  expect(await paged.listMessages("conv-01")).toEqual([]);
  expect((await paged.listMessages("conv-02")).map((item) => item.id)).toEqual(["1"]);
  const goneOutbox = (await paged.listOutbox()).filter(
    (item) => item.kind === "message" && item.conversation_id === "conv-01",
  );
  expect(goneOutbox).toHaveLength(1);
  expect(goneOutbox[0]).toMatchObject({ state: "failed", error_code: "conversation_gone" });
  expect((await memory.listOutbox()).map((item) => `${item.op_key}:${item.state}`)).toEqual(
    (await paged.listOutbox()).map((item) => `${item.op_key}:${item.state}`),
  );

  // Floor prune below the membership floor pages past the cap too.
  await memory.applyConversation(
    makeGroupConversation("conv-02", {
      membership: { join_no: 2, after_message_id: "0", role: "member" },
    }),
  );
  await paged.applyConversation(
    makeGroupConversation("conv-02", {
      membership: { join_no: 2, after_message_id: "0", role: "member" },
    }),
  );
  await paged.mergeMessages("conv-02", [
    makeMessage({ id: "2", conversation_id: "conv-02" }),
    makeMessage({ id: "3", conversation_id: "conv-02" }),
    makeMessage({ id: "4", conversation_id: "conv-02" }),
    makeMessage({ id: "5", conversation_id: "conv-02" }),
    makeMessage({ id: "6", conversation_id: "conv-02" }),
  ]);
  await paged.applyConversation(
    makeGroupConversation("conv-02", {
      membership: { join_no: 3, after_message_id: "4", role: "member" },
    }),
  );
  expect((await paged.listMessages("conv-02")).map((item) => item.id)).toEqual(["5", "6"]);
});

test("prepareLocalStore clears more than one scan page on a capped store", async () => {
  const base = createMemoryStore();
  const capped = withScanCap(base, 3);
  const repo = new LocalRepository(capped);
  await repo.applyConversations(
    Array.from({ length: 7 }, (_, index) => makeConversation({ id: `conv-${index}` })),
  );
  await repo.mergeMessages(
    "conv-0",
    Array.from({ length: 7 }, (_, index) =>
      makeMessage({ id: String(index + 1), conversation_id: "conv-0" }),
    ),
  );
  await repo.mergeNotices(
    Array.from({ length: 7 }, (_, index) => makeNotice({ id: `notice-${index}` })),
  );
  await base.put("meta", META_SCHEMA_KEY, { version: LOCAL_SCHEMA_VERSION - 1 });

  await prepareLocalStore(capped);
  expect(await repo.listConversations()).toEqual([]);
  expect(await repo.listNotices()).toEqual([]);
  expect(await base.scan("messages")).toEqual([]);
  expect(await base.get("meta", META_SCHEMA_KEY)).toEqual({ version: LOCAL_SCHEMA_VERSION });
});
