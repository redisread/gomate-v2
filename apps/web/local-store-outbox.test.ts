import { expect, test } from "nsh/test";
import {
  backoffDelayMs,
  classifySendFailure,
  createMemoryStore,
  LocalRepository,
  Outbox,
  type OutboxApi,
  type OutboxFlushResult,
  type OutboxItem,
} from "@gomate/app/local-store";
import { makeConversation, makeMessage } from "./local-store-fixtures";

interface SentCall {
  kind: "message" | "ask_host";
  target: string;
  op_key: string;
  body: string;
}

interface FakeOutboxApi extends OutboxApi {
  calls: SentCall[];
  /** Failures to throw for the next send, keyed by op_key or `*` for any. */
  failures: Map<string, unknown[]>;
  nextMessageId: { value: number };
}

function createFakeApi(): FakeOutboxApi {
  const calls: SentCall[] = [];
  const failures = new Map<string, unknown[]>();
  const nextMessageId = { value: 100 };
  function maybeFail(opKey: string): void {
    for (const key of [opKey, "*"]) {
      const list = failures.get(key);
      if (list === undefined || list.length === 0) continue;
      failures.set(key, list.slice(1));
      throw list[0];
    }
  }
  const api: FakeOutboxApi = {
    calls,
    failures,
    nextMessageId,
    async sendMessage(conversationId, input) {
      calls.push({
        kind: "message",
        target: conversationId,
        op_key: input.op_key,
        body: input.body,
      });
      maybeFail(input.op_key);
      const id = String(nextMessageId.value++);
      return {
        message: makeMessage({
          id,
          conversation_id: conversationId,
          body: input.body,
          context_activity_id: input.context_activity_id ?? null,
        }),
        replayed: false,
      };
    },
    async askHost(activityId, opKey, body) {
      calls.push({ kind: "ask_host", target: activityId, op_key: opKey, body });
      maybeFail(opKey);
      const id = String(nextMessageId.value++);
      return {
        conversation_id: "conv-from-host",
        message: makeMessage({ id, conversation_id: "conv-from-host", body }),
      };
    },
  };
  return api;
}

interface Harness {
  repo: LocalRepository;
  api: FakeOutboxApi;
  outbox: Outbox;
  clock: { now: number };
}

function createHarness(options: { baseBackoffMs?: number; maxBackoffMs?: number } = {}): Harness {
  const store = createMemoryStore();
  const repo = new LocalRepository(store);
  const api = createFakeApi();
  const clock = { now: 10_000 };
  const outbox = new Outbox(repo, api, {
    now: () => clock.now,
    baseBackoffMs: options.baseBackoffMs ?? 1_000,
    maxBackoffMs: options.maxBackoffMs ?? 30_000,
  });
  return { repo, api, outbox, clock };
}

function itemOf(repo: LocalRepository, opKey: string): Promise<OutboxItem | null> {
  return repo.getOutboxItem(opKey);
}

// ---- failure classification -------------------------------------------------

test("classifySendFailure separates transient from permanent errors", () => {
  expect(classifySendFailure(new TypeError("network down"))).toEqual({
    kind: "transient",
    retryAfterMs: null,
  });
  expect(classifySendFailure({ status: 500, code: "internal" })).toEqual({
    kind: "transient",
    retryAfterMs: null,
  });
  expect(classifySendFailure({ status: 408, code: "timeout" })).toEqual({
    kind: "transient",
    retryAfterMs: null,
  });
  expect(classifySendFailure({ status: 429, code: "rate_limited", retryAfter: 7 })).toEqual({
    kind: "transient",
    retryAfterMs: 7_000,
  });
  expect(classifySendFailure({ status: 401, code: "unauthenticated" })).toEqual({
    kind: "transient",
    retryAfterMs: null,
  });
  expect(classifySendFailure({ status: 409, code: "group_read_only" })).toEqual({
    kind: "permanent",
    code: "group_read_only",
  });
  expect(classifySendFailure({ status: 409, code: "op_key_conflict" })).toEqual({
    kind: "permanent",
    code: "op_key_conflict",
  });
  expect(classifySendFailure({ status: 403 })).toEqual({
    kind: "permanent",
    code: "http_403",
  });
});

test("backoffDelayMs doubles with attempts, caps, and prefers retry-after", () => {
  const transient = { kind: "transient" as const, retryAfterMs: null };
  expect(backoffDelayMs(1, transient, 1_000, 30_000)).toBe(1_000);
  expect(backoffDelayMs(2, transient, 1_000, 30_000)).toBe(2_000);
  expect(backoffDelayMs(5, transient, 1_000, 30_000)).toBe(16_000);
  expect(backoffDelayMs(6, transient, 1_000, 30_000)).toBe(30_000);
  expect(backoffDelayMs(2, { kind: "transient", retryAfterMs: 4_000 }, 1_000, 30_000)).toBe(4_000);
});

// ---- enqueue ----------------------------------------------------------------

test("enqueueMessage persists a pending row and is idempotent per op_key", async () => {
  const { repo, outbox, clock } = createHarness();
  const first = await outbox.enqueueMessage({
    conversation_id: "conv-1",
    body: "你好",
    op_key: "op-1",
  });
  expect(first).toMatchObject({
    kind: "message",
    op_key: "op-1",
    conversation_id: "conv-1",
    body: "你好",
    context_activity_id: null,
    state: "pending",
    attempts: 0,
    created_at: clock.now,
    next_attempt_at: clock.now,
    lease_until: null,
    error_code: null,
  });

  clock.now += 5_000;
  const again = await outbox.enqueueMessage({
    conversation_id: "conv-1",
    body: "different body ignored",
    op_key: "op-1",
  });
  expect(again).toEqual(first);
  expect(await repo.listOutbox()).toHaveLength(1);
});

test("enqueue without an op_key generates one and keeps it on the row", async () => {
  const { repo, outbox } = createHarness();
  const item = await outbox.enqueueMessage({ conversation_id: "conv-1", body: "hi" });
  expect(item.op_key.length).toBeGreaterThan(8);
  expect((await itemOf(repo, item.op_key))?.body).toBe("hi");
});

// ---- success path -----------------------------------------------------------

test("flush sends a pending message, stores it and removes the outbox row", async () => {
  const { repo, api, outbox, clock } = createHarness();
  await repo.applyConversation(makeConversation({ id: "conv-1" }));
  const item = await outbox.enqueueMessage({
    conversation_id: "conv-1",
    body: "离线发送",
    context_activity_id: "act-1",
    op_key: "op-1",
  });

  const result = await outbox.flush();
  expect(result).toEqual({ sent: 1, failed: 0, retrying: 0 });
  expect(api.calls).toEqual([
    { kind: "message", target: "conv-1", op_key: "op-1", body: "离线发送" },
  ]);
  expect(await repo.listOutbox()).toEqual([]);

  const messages = await repo.listMessages("conv-1");
  expect(messages).toHaveLength(1);
  expect(messages[0]).toMatchObject({
    id: "100",
    conversation_id: "conv-1",
    body: "离线发送",
    context_activity_id: "act-1",
  });
  const conversation = await repo.getConversation("conv-1");
  expect(conversation?.last_message?.id).toBe("100");
  expect(conversation?.last_message?.preview).toBe("离线发送");
  expect(item.op_key).toBe("op-1");
  expect(await outbox.nextAttemptAt()).toBeNull();
  expect(clock.now).toBe(10_000);
});

test("recordOutboxSuccess keeps a hidden server message's body out of the preview", async () => {
  const { repo, outbox } = createHarness();
  await repo.applyConversation(makeConversation({ id: "conv-1" }));
  const item = await outbox.enqueueMessage({
    conversation_id: "conv-1",
    body: "secret",
    op_key: "op-hidden",
  });
  await repo.recordOutboxSuccess(
    item,
    makeMessage({ id: "200", conversation_id: "conv-1", body: "secret", hidden: true }),
  );
  const conversation = await repo.getConversation("conv-1");
  expect(conversation?.last_message?.preview).toBe("");
  const messages = await repo.listMessages("conv-1");
  expect(messages[0]?.body).toBeNull();
});

test("ask_host items use the returned conversation id and cache the message", async () => {
  const { repo, api, outbox } = createHarness();
  await outbox.enqueueAskHost({ activity_id: "act-1", body: "请问几点集合？", op_key: "ask-1" });
  const result = await outbox.flush();
  expect(result.sent).toBe(1);
  expect(api.calls).toEqual([
    { kind: "ask_host", target: "act-1", op_key: "ask-1", body: "请问几点集合？" },
  ]);
  expect(await repo.listOutbox()).toEqual([]);
  const messages = await repo.listMessages("conv-from-host");
  expect(messages).toHaveLength(1);
  expect(messages[0]?.body).toBe("请问几点集合？");
});

// ---- transient failures -----------------------------------------------------

test("a transient failure backs off and retries with the same op_key without duplicates", async () => {
  const { repo, api, outbox, clock } = createHarness();
  await outbox.enqueueMessage({ conversation_id: "conv-1", body: "再试一次", op_key: "op-1" });
  api.failures.set("op-1", [new Error("offline")]);

  const first = await outbox.flush();
  expect(first).toEqual({ sent: 0, failed: 0, retrying: 1 });
  const retrying = await itemOf(repo, "op-1");
  expect(retrying).toMatchObject({
    state: "pending",
    attempts: 1,
    next_attempt_at: clock.now + 1_000,
    lease_until: null,
  });

  // Not due yet: no request goes out.
  clock.now += 500;
  expect((await outbox.flush()).sent).toBe(0);
  expect(api.calls).toHaveLength(1);

  clock.now += 600;
  const second = await outbox.flush();
  expect(second).toEqual({ sent: 1, failed: 0, retrying: 0 });
  expect(api.calls).toEqual([
    { kind: "message", target: "conv-1", op_key: "op-1", body: "再试一次" },
    { kind: "message", target: "conv-1", op_key: "op-1", body: "再试一次" },
  ]);
  expect(await repo.listMessages("conv-1")).toHaveLength(1);
  expect(await repo.listOutbox()).toEqual([]);
});

test("replayed success deduplicates: a retry after a committed send stores one message", async () => {
  const { repo, api, outbox, clock } = createHarness();
  await outbox.enqueueMessage({ conversation_id: "conv-1", body: "一次", op_key: "op-1" });
  api.failures.set("op-1", [new Error("connection reset after write")]);
  await outbox.flush();
  clock.now += 1_000;
  // Next attempt the server replays the original message with the same id.
  const replayMessage = makeMessage({ id: "500", conversation_id: "conv-1", body: "一次" });
  api.sendMessage = async (conversationId, input) => {
    api.calls.push({
      kind: "message",
      target: conversationId,
      op_key: input.op_key,
      body: input.body,
    });
    return { message: replayMessage, replayed: true };
  };
  const result = await outbox.flush();
  expect(result.sent).toBe(1);
  expect(await repo.listMessages("conv-1")).toHaveLength(1);
  expect((await repo.listMessages("conv-1"))[0]?.id).toBe("500");
});

test("429 uses Retry-After, and 5xx and unauthenticated stay transient", async () => {
  const { repo, api, outbox, clock } = createHarness();
  await outbox.enqueueMessage({ conversation_id: "conv-1", body: "限流", op_key: "op-1" });
  api.failures.set("op-1", [
    { status: 429, code: "rate_limited", retryAfter: 7 },
    { status: 503, code: "unavailable" },
    { status: 401, code: "unauthenticated" },
  ]);
  await outbox.flush();
  expect(await itemOf(repo, "op-1")).toMatchObject({
    state: "pending",
    attempts: 1,
    next_attempt_at: clock.now + 7_000,
  });
  clock.now += 7_000;
  await outbox.flush();
  expect(await itemOf(repo, "op-1")).toMatchObject({
    state: "pending",
    attempts: 2,
    next_attempt_at: clock.now + 2_000,
  });
  clock.now += 2_000;
  await outbox.flush();
  expect(await itemOf(repo, "op-1")).toMatchObject({
    state: "pending",
    attempts: 3,
    next_attempt_at: clock.now + 4_000,
  });
  clock.now += 4_000;
  expect((await outbox.flush()).sent).toBe(1);
  expect(await repo.listOutbox()).toEqual([]);
});

// ---- permanent failures -----------------------------------------------------

test("a permanent failure marks the item failed and stops automatic retries", async () => {
  const { repo, api, outbox, clock } = createHarness();
  await outbox.enqueueMessage({ conversation_id: "conv-1", body: "发不出去", op_key: "op-1" });
  api.failures.set("op-1", [{ status: 409, code: "group_read_only" }]);

  const result = await outbox.flush();
  expect(result).toEqual({ sent: 0, failed: 1, retrying: 0 });
  expect(await itemOf(repo, "op-1")).toMatchObject({
    state: "failed",
    error_code: "group_read_only",
    lease_until: null,
  });

  clock.now += 60_000;
  expect(await outbox.flush()).toEqual({ sent: 0, failed: 0, retrying: 0 });
  expect(api.calls).toHaveLength(1);
  expect(await outbox.nextAttemptAt()).toBeNull();
});

test("a permanent failure in one target does not block later items in that target", async () => {
  const { repo, api, outbox } = createHarness();
  await outbox.enqueueMessage({
    conversation_id: "conv-1",
    body: "first",
    op_key: "op-1",
    created_at: 1,
  });
  await outbox.enqueueMessage({
    conversation_id: "conv-1",
    body: "second",
    op_key: "op-2",
    created_at: 2,
  });
  api.failures.set("op-1", [{ status: 409, code: "stale_membership" }]);

  const result = await outbox.flush();
  expect(result).toEqual({ sent: 1, failed: 1, retrying: 0 });
  expect((await itemOf(repo, "op-1"))?.state).toBe("failed");
  expect(await itemOf(repo, "op-2")).toBeNull();
  expect(api.calls.map((call) => call.op_key)).toEqual(["op-1", "op-2"]);
});

test("retry re-arms a failed item with its original op_key", async () => {
  const { repo, api, outbox, clock } = createHarness();
  await outbox.enqueueMessage({ conversation_id: "conv-1", body: "重试", op_key: "op-1" });
  api.failures.set("op-1", [{ status: 403, code: "blocked" }]);
  await outbox.flush();
  expect((await itemOf(repo, "op-1"))?.state).toBe("failed");

  clock.now += 1_000;
  expect(await outbox.retry("missing")).toBe(false);
  expect(await outbox.retry("op-1")).toBe(true);
  expect(await itemOf(repo, "op-1")).toMatchObject({
    state: "pending",
    attempts: 0,
    error_code: null,
    next_attempt_at: clock.now,
  });
  expect((await outbox.flush()).sent).toBe(1);
  expect(api.calls.map((call) => call.op_key)).toEqual(["op-1", "op-1"]);
});

test("replaceOpKey re-queues a failed item under a fresh key preserving order time", async () => {
  const { repo, api, outbox, clock } = createHarness();
  await outbox.enqueueMessage({
    conversation_id: "conv-1",
    body: "冲突",
    op_key: "op-old",
    created_at: 5,
  });
  api.failures.set("op-old", [{ status: 409, code: "op_key_conflict" }]);
  await outbox.flush();

  clock.now += 3_000;
  const replaced = await outbox.replaceOpKey("op-old");
  expect(replaced).not.toBeNull();
  expect(replaced?.op_key).not.toBe("op-old");
  expect(replaced).toMatchObject({
    kind: "message",
    conversation_id: "conv-1",
    body: "冲突",
    created_at: 5,
    state: "pending",
    next_attempt_at: clock.now,
  });
  expect(await itemOf(repo, "op-old")).toBeNull();
  expect(await outbox.replaceOpKey("missing")).toBeNull();

  expect((await outbox.flush()).sent).toBe(1);
  expect(await repo.listOutbox()).toEqual([]);
});

test("discard removes an item without sending", async () => {
  const { repo, api, outbox } = createHarness();
  await outbox.enqueueMessage({ conversation_id: "conv-1", body: "不要了", op_key: "op-1" });
  expect(await outbox.discard("op-1")).toBe(true);
  expect(await outbox.discard("op-1")).toBe(false);
  expect(await repo.listOutbox()).toEqual([]);
  expect((await outbox.flush()).sent).toBe(0);
  expect(api.calls).toHaveLength(0);
});

// ---- ordering and recovery --------------------------------------------------

test("per-target FIFO: a retrying head keeps later messages of that target waiting", async () => {
  const { repo, api, outbox, clock } = createHarness();
  await outbox.enqueueMessage({
    conversation_id: "conv-1",
    body: "one",
    op_key: "op-1",
    created_at: 1,
  });
  await outbox.enqueueMessage({
    conversation_id: "conv-1",
    body: "two",
    op_key: "op-2",
    created_at: 2,
  });
  await outbox.enqueueMessage({
    conversation_id: "conv-2",
    body: "other chat",
    op_key: "op-3",
    created_at: 3,
  });
  api.failures.set("op-1", [new Error("offline")]);

  const first = await outbox.flush();
  expect(first).toEqual({ sent: 1, failed: 0, retrying: 1 });
  // conv-2 was not blocked by conv-1; conv-1's second message waited.
  expect(api.calls.map((call) => call.target)).toEqual(["conv-1", "conv-2"]);
  expect((await itemOf(repo, "op-2"))?.state).toBe("pending");

  clock.now += 1_000;
  const second = await outbox.flush();
  expect(second).toEqual({ sent: 2, failed: 0, retrying: 0 });
  expect(api.calls.map((call) => `${call.target}:${call.op_key}`)).toEqual([
    "conv-1:op-1",
    "conv-2:op-3",
    "conv-1:op-1",
    "conv-1:op-2",
  ]);
  expect(await repo.listOutbox()).toEqual([]);
});

test("items are processed in creation order, not table order", async () => {
  const { api, outbox } = createHarness();
  await outbox.enqueueMessage({
    conversation_id: "conv-a",
    body: "later",
    op_key: "op-z",
    created_at: 200,
  });
  await outbox.enqueueMessage({
    conversation_id: "conv-b",
    body: "earlier",
    op_key: "op-a",
    created_at: 100,
  });
  await outbox.flush();
  expect(api.calls.map((call) => call.target)).toEqual(["conv-b", "conv-a"]);
});

test("recover re-arms items left sending by a previous process", async () => {
  const { repo, api, outbox, clock } = createHarness();
  await repo.putOutboxItem({
    kind: "message",
    op_key: "op-1",
    conversation_id: "conv-1",
    body: "in flight",
    context_activity_id: null,
    state: "sending",
    attempts: 0,
    created_at: 1,
    next_attempt_at: 1,
    lease_until: clock.now + 30_000,
    error_code: null,
    server_message_id: null,
  });
  await repo.putOutboxItem({
    kind: "message",
    op_key: "op-2",
    conversation_id: "conv-2",
    body: "queued",
    context_activity_id: null,
    state: "pending",
    attempts: 0,
    created_at: 2,
    next_attempt_at: clock.now + 5_000,
    lease_until: null,
    error_code: null,
    server_message_id: null,
  });

  // While still `sending`, the target is held back from a flush.
  const blocked = await outbox.flush();
  expect(blocked).toEqual({ sent: 0, failed: 0, retrying: 0 });
  expect(api.calls).toHaveLength(0);

  clock.now += 10_000;
  expect(await outbox.recover()).toBe(1);
  // The earlier of its scheduled time and now, so it is due immediately.
  expect(await itemOf(repo, "op-1")).toMatchObject({
    state: "pending",
    lease_until: null,
    next_attempt_at: 1,
  });
  // Pending items are left alone by recover.
  expect((await itemOf(repo, "op-2"))?.next_attempt_at).toBe(15_000);

  const result = await outbox.flush();
  expect(result.sent).toBe(2);
  expect(api.calls.map((call) => call.op_key)).toEqual(["op-1", "op-2"]);
});

test("concurrent flush calls share one run and send each item once", async () => {
  const { api, outbox } = createHarness();
  await outbox.enqueueMessage({ conversation_id: "conv-1", body: "once", op_key: "op-1" });
  const [a, b]: OutboxFlushResult[] = await Promise.all([outbox.flush(), outbox.flush()]);
  expect(a).toEqual({ sent: 1, failed: 0, retrying: 0 });
  expect(b).toEqual(a);
  expect(api.calls).toHaveLength(1);
});
