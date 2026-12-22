import { expect, test } from "nsh/test";
import {
  createMemoryLocalStoreHost,
  createMemoryStore,
  createNativeLocalStoreHost,
  LocalStoreClient,
  localStoreDirectory,
  type LocalClientApi,
  type LocalDbModule,
  type LocalStore,
  type LocalStoreHost,
} from "@gomate/app/local-store";
import type { Message } from "@gomate/app/types";
import {
  createSyncApi,
  createSyncApiState,
  makeConversation,
  makeGroupConversation,
  makeMessage,
  type SyncApiState,
} from "./local-store-fixtures";

function createClientApi(state: SyncApiState) {
  const sync = createSyncApi(state);
  const sent = new Map<string, Message>();
  const sendKeys: string[] = [];
  let nextId = 10;
  let dropAfterAccept = false;
  let sendError: unknown = null;
  const api: LocalClientApi = {
    ...sync.api,
    async sendMessage(conversationId, input) {
      sendKeys.push(input.op_key);
      if (sendError !== null) throw sendError;
      let message = sent.get(input.op_key);
      if (message !== undefined) return { message, replayed: true };
      message = makeMessage({
        id: String(nextId++),
        conversation_id: conversationId,
        body: input.body,
        context_activity_id: input.context_activity_id ?? null,
        created_at: "2026-12-20T00:05:00.000Z",
      });
      sent.set(input.op_key, message);
      const list = state.messages.get(conversationId) ?? [];
      list.push(message);
      state.messages.set(conversationId, list);
      if (dropAfterAccept) {
        dropAfterAccept = false;
        throw new Error("connection lost after commit");
      }
      return { message, replayed: false };
    },
    async askHost(activityId, _opKey, body) {
      return {
        conversation_id: `conv-${activityId}`,
        message: makeMessage({ id: String(nextId++), conversation_id: `conv-${activityId}`, body }),
      };
    },
  };
  return {
    api,
    sync,
    sendKeys,
    sent,
    setDropAfterAccept(value: boolean) {
      dropAfterAccept = value;
    },
    setSendError(error: unknown) {
      sendError = error;
    },
  };
}

function sharedStoreHost(): { host: LocalStoreHost } {
  let store: LocalStore | null = null;
  // One partition that survives "restart": later opens reuse the same store.
  const host: LocalStoreHost = {
    async open() {
      if (store === null) store = createMemoryStore();
      const current = store;
      return {
        store: current,
        async destroy() {
          await current.clear();
        },
      };
    },
  };
  return { host };
}

function conversationState(): SyncApiState {
  const state = createSyncApiState();
  const conversation = makeConversation({
    id: "conv-1",
    last_message: {
      id: "1",
      kind: "text",
      preview: "hello",
      sender_nickname: "Peer",
      created_at: "2026-12-20T00:01:00.000Z",
    },
  });
  state.conversations.push(conversation);
  state.conversationDetails.set(conversation.id, conversation);
  state.messages.set(conversation.id, [
    makeMessage({ id: "1", conversation_id: conversation.id, body: "hello" }),
  ]);
  return state;
}

test("LocalStoreClient flushes queued messages on reconnect and reports onSent once", async () => {
  const state = conversationState();
  const fixture = createClientApi(state);
  const host = createMemoryLocalStoreHost();
  const handle = await host.open("u-1");
  const sentEvents: string[] = [];
  const changes: number[] = [];
  const client = await LocalStoreClient.create(handle, fixture.api, {
    onSent: (item) => sentEvents.push(item.op_key),
    onChange: () => changes.push(1),
  });
  await client.syncMessages("conv-1");
  client.setOnline(false);
  const item = await client.enqueueMessage({ conversation_id: "conv-1", body: "offline body" });
  await client.flush();
  expect(fixture.sendKeys.length).toBe(0);
  expect((await client.listOutbox()).length).toBe(1);

  client.setOnline(true);
  await client.flush();
  expect(fixture.sendKeys).toEqual([item.op_key]);
  expect(sentEvents).toEqual([item.op_key]);
  expect((await client.listOutbox()).length).toBe(0);
  const cached = await client.listCachedMessages("conv-1");
  expect(cached.map((message) => message.body)).toEqual(["hello", "offline body"]);
  expect(changes.length).toBeGreaterThan(0);

  // A repeated flush has nothing left to send.
  await client.flush();
  expect(fixture.sendKeys.length).toBe(1);
  await client.destroy();
});

test("pause stops retry scheduling before destroy waits for the partition", async () => {
  const state = conversationState();
  const fixture = createClientApi(state);
  const host = createMemoryLocalStoreHost();
  const handle = await host.open("u-1");
  const client = await LocalStoreClient.create(handle, fixture.api);
  client.setOnline(false);
  await client.enqueueMessage({ conversation_id: "conv-1", body: "not sent" });
  await client.flush();
  client.pause();
  expect(await client.flush()).toBeNull();
  client.setOnline(true);
  expect(await client.flush()).toBeNull();
  expect(fixture.sendKeys.length).toBe(0);
  await client.destroy();
  // The host clears its memory store on destroy.
  expect(await handle.store.get("meta", "schema")).toBeNull();
});

test("restart after a lost send response replays the same op_key without duplicates", async () => {
  const state = conversationState();
  const fixture = createClientApi(state);
  const shared = sharedStoreHost();
  const clock = { now: 10_000 };
  const client1 = await LocalStoreClient.create(await shared.host.open("u-1"), fixture.api, {
    now: () => clock.now,
  });
  await client1.syncMessages("conv-1");
  client1.setOnline(false);
  const item = await client1.enqueueMessage({ conversation_id: "conv-1", body: "exactly once" });
  fixture.setDropAfterAccept(true);
  client1.setOnline(true);
  await client1.flush();
  const afterFailure = await client1.listOutbox();
  expect(afterFailure.length).toBe(1);
  expect(afterFailure[0]?.state).toBe("pending");
  expect(afterFailure[0]?.attempts).toBe(1);
  expect(fixture.sent.size).toBe(1);
  expect(fixture.sendKeys).toEqual([item.op_key]);

  // Simulate the process dying with an in-flight retry timer, then restarting.
  client1.pause();
  clock.now += 5_000;
  const sentEvents: string[] = [];
  const client2 = await LocalStoreClient.create(await shared.host.open("u-1"), fixture.api, {
    now: () => clock.now,
    onSent: (sentItem) => sentEvents.push(sentItem.op_key),
  });
  await client2.flush();
  expect(fixture.sendKeys).toEqual([item.op_key, item.op_key]);
  expect(fixture.sent.size).toBe(1);
  expect(sentEvents).toEqual([item.op_key]);
  expect((await client2.listOutbox()).length).toBe(0);
  const cached = await client2.listCachedMessages("conv-1");
  expect(cached.filter((message) => message.body === "exactly once").length).toBe(1);
  expect(cached.length).toBe(2);
});

test("sync failure keeps cached rows and a restart completes the sync without duplicates", async () => {
  const state = conversationState();
  const fixture = createClientApi(state);
  const shared = sharedStoreHost();
  const client1 = await LocalStoreClient.create(await shared.host.open("u-1"), fixture.api);
  await client1.syncConversations();
  await client1.syncMessages("conv-1");
  expect((await client1.listCachedConversations()).map((item) => item.id)).toEqual(["conv-1"]);

  // A later message sync fails after the conversation row was refreshed.
  state.conversations[0] = {
    ...state.conversations[0]!,
    last_message: {
      id: "2",
      kind: "text",
      preview: "second",
      sender_nickname: "Peer",
      created_at: "2026-12-20T00:02:00.000Z",
    },
  };
  state.conversationDetails.set("conv-1", state.conversations[0]!);
  state.messages
    .get("conv-1")!
    .push(makeMessage({ id: "2", conversation_id: "conv-1", body: "second" }));
  fixture.sync.errors.listMessages = new Error("offline mid-sync");
  let failed = false;
  try {
    await client1.syncMessages("conv-1");
  } catch (error) {
    failed = error instanceof Error && error.message === "offline mid-sync";
  }
  expect(failed).toBe(true);
  // The list cached earlier is still intact after the failed refresh.
  expect((await client1.listCachedConversations()).map((item) => item.id)).toEqual(["conv-1"]);
  expect((await client1.listCachedMessages("conv-1")).map((item) => item.id)).toEqual(["1"]);

  // Restart with the network back: the incremental sync finishes cleanly.
  delete fixture.sync.errors.listMessages;
  const client2 = await LocalStoreClient.create(await shared.host.open("u-1"), fixture.api);
  const result = await client2.syncMessages("conv-1");
  expect(result.messages.map((item) => item.id)).toEqual(["1", "2"]);
  expect((await client2.listCachedMessages("conv-1")).map((item) => item.id)).toEqual(["1", "2"]);
  const listed = await client2.syncConversations();
  expect(listed.items.map((item) => item.id)).toEqual(["conv-1"]);
});

test("full snapshot prunes missing conversations while incremental polling merges only", async () => {
  const state = createSyncApiState();
  const kept = makeConversation({ id: "conv-1", updated_at: "2026-12-20T00:00:00.000Z" });
  const gone = makeGroupConversation("conv-gone", {
    activity_id: "act-gone",
    updated_at: "2026-12-20T00:00:00.000Z",
  });
  state.conversations.push(kept, gone);
  state.messages.set(kept.id, [makeMessage({ id: "1", conversation_id: kept.id, body: "kept" })]);
  state.messages.set(gone.id, [makeMessage({ id: "2", conversation_id: gone.id, body: "gone" })]);
  const fixture = createClientApi(state);
  const host = createMemoryLocalStoreHost();
  const client = await LocalStoreClient.create(await host.open("u-1"), fixture.api);
  await client.syncMessages(kept.id);
  await client.syncMessages(gone.id);
  expect((await client.listCachedConversations()).map((item) => item.id).sort()).toEqual([
    "conv-1",
    "conv-gone",
  ]);
  client.setOnline(false);
  const item = await client.enqueueMessage({
    conversation_id: gone.id,
    body: "queued before losing access",
  });
  await client.flush();
  expect((await client.listOutbox())[0]?.state).toBe("pending");

  // The server snapshot no longer contains conv-gone.
  state.conversations = [kept];
  const full = await client.syncConversationsFull();
  expect(full.mode).toBe("full");
  expect(full.pruned).toBe(true);
  expect(full.items.map((conversation) => conversation.id)).toEqual(["conv-1"]);
  expect((await client.listCachedConversations()).map((conversation) => conversation.id)).toEqual([
    "conv-1",
  ]);
  expect(await client.listCachedMessages(gone.id)).toEqual([]);
  const outbox = await client.listOutbox();
  expect(outbox.length).toBe(1);
  expect(outbox[0]?.op_key).toBe(item.op_key);
  expect(outbox[0]?.state).toBe("failed");
  expect(outbox[0]?.error_code).toBe("conversation_gone");

  // Foreground polling stays incremental: it sends updated_since and never prunes.
  await client.repo.applyConversation(
    makeConversation({ id: "conv-local", updated_at: "2026-12-20T00:00:00.000Z" }),
  );
  const queriesBefore = fixture.sync.conversationQueries.length;
  const incremental = await client.syncConversations();
  expect(incremental.mode).toBe("incremental");
  expect(incremental.pruned).toBe(false);
  expect(fixture.sync.conversationQueries[queriesBefore]?.updated_since).toBe(state.syncedAt);
  expect(
    (await client.listCachedConversations()).map((conversation) => conversation.id).sort(),
  ).toEqual(["conv-1", "conv-local"]);
  await client.destroy();
});

test("removeCachedConversationsForActivity drops one activity's cache and fails its pending sends", async () => {
  const state = createSyncApiState();
  const left = makeGroupConversation("conv-left", { activity_id: "act-left" });
  const other = makeGroupConversation("conv-other", { activity_id: "act-other" });
  state.conversations.push(left, other);
  state.messages.set(left.id, [makeMessage({ id: "1", conversation_id: left.id, body: "left" })]);
  state.messages.set(other.id, [
    makeMessage({ id: "2", conversation_id: other.id, body: "other" }),
  ]);
  const fixture = createClientApi(state);
  const host = createMemoryLocalStoreHost();
  const client = await LocalStoreClient.create(await host.open("u-1"), fixture.api);
  await client.syncMessages(left.id);
  await client.syncMessages(other.id);
  client.setOnline(false);
  await client.enqueueMessage({ conversation_id: left.id, body: "pending left" });
  await client.enqueueMessage({ conversation_id: other.id, body: "pending other" });
  await client.flush();

  const removed = await client.removeCachedConversationsForActivity("act-left");
  expect(removed).toEqual(["conv-left"]);
  expect((await client.listCachedConversations()).map((item) => item.id)).toEqual(["conv-other"]);
  expect(await client.listCachedMessages(left.id)).toEqual([]);
  expect((await client.listCachedMessages(other.id)).map((message) => message.body)).toEqual([
    "other",
  ]);
  const byConversation = new Map(
    (await client.listOutbox()).map((item) => [
      item.kind === "message" ? item.conversation_id : "",
      item,
    ]),
  );
  expect(byConversation.get("conv-left")?.state).toBe("failed");
  expect(byConversation.get("conv-left")?.error_code).toBe("conversation_gone");
  expect(byConversation.get("conv-other")?.state).toBe("pending");
  await client.destroy();
});

test("native local store host opens under the data directory and destroys the database", async () => {
  expect(localStoreDirectory("/data/app/")).toBe("/data/app/gomate-local");
  expect(localStoreDirectory("C:\\Users\\me\\data\\")).toBe("C:\\Users\\me\\data\\gomate-local");
  const rows = new Map<string, string>();
  const calls: string[] = [];
  const db: LocalDbModule = {
    async open(dir, userId) {
      calls.push(`open:${dir}:${userId}`);
    },
    async close() {
      calls.push("close");
    },
    async get(namespace, key) {
      return rows.get(`${namespace}\u0000${key}`) ?? null;
    },
    async put(namespace, key, value) {
      rows.set(`${namespace}\u0000${key}`, value);
    },
    async delete(namespace, key) {
      rows.delete(`${namespace}\u0000${key}`);
    },
    async scan() {
      return [];
    },
    async batch(serialized) {
      calls.push(`batch:${serialized}`);
    },
    async clear() {
      rows.clear();
    },
    async destroy() {
      calls.push("destroy");
      rows.clear();
    },
  };
  const host = createNativeLocalStoreHost(db, "/data/app");
  const handle = await host.open("u-1");
  await handle.store.put("meta", "schema", { version: 1 });
  expect(await handle.store.get("meta", "schema")).toEqual({ version: 1 });
  await handle.destroy();
  expect(calls[0]).toBe("open:/data/app/gomate-local:u-1");
  expect(calls).toContain("destroy");
  expect(rows.size).toBe(0);
});
