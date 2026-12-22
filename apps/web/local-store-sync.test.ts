import { expect, test } from "nsh/test";
import {
  CONVERSATION_SYNC_MAX_PAGES,
  conversationFloor,
  createMemoryStore,
  fetchOlderMessages,
  isConversationGone,
  LocalRepository,
  mergeMessages,
  MESSAGE_RECENT_LIMIT,
  messageKey,
  sortConversations,
  sortMyActivities,
  sortNotices,
  syncActivityDetail,
  syncConversationMessages,
  syncConversationsFull,
  syncConversationsIncremental,
  syncMyActivitiesFirstPage,
  syncNoticesFirstPage,
  syncNoticeDetail,
  type LocalStore,
} from "@gomate/app/local-store";
import {
  createSyncApi,
  createSyncApiState,
  makeActivity,
  makeConversation,
  makeGroupConversation,
  makeMessage,
  makeNotice,
} from "./local-store-fixtures";

async function freshRepo(): Promise<{ store: LocalStore; repo: LocalRepository }> {
  const store = createMemoryStore();
  return { store, repo: new LocalRepository(store) };
}

// ---- pure merge rules -------------------------------------------------------

test("conversations sort like the server: last message time desc, then id desc", () => {
  const older = makeConversation({
    id: "conv-z",
    created_at: "2026-12-20T00:00:00.000Z",
    updated_at: "2026-12-21T00:00:00.000Z",
    last_message: {
      id: "1",
      kind: "text",
      preview: "old",
      sender_nickname: "A",
      created_at: "2026-12-20T10:00:00.000Z",
    },
  });
  const newer = makeConversation({
    id: "conv-a",
    created_at: "2026-12-19T00:00:00.000Z",
    last_message: {
      id: "2",
      kind: "text",
      preview: "new",
      sender_nickname: "B",
      created_at: "2026-12-20T11:00:00.000Z",
    },
  });
  const tieA = makeConversation({ id: "conv-a-tie", created_at: "2026-12-20T10:00:00.000Z" });
  const tieB = makeConversation({ id: "conv-b-tie", created_at: "2026-12-20T10:00:00.000Z" });

  // `conv-z` has the newest updated_at but not the newest message: it stays
  // below `conv-a`, and among the 10:00 ties its id sorts first.
  const sorted = sortConversations([older, newer, tieA, tieB]);
  expect(sorted.map((item) => item.id)).toEqual([
    "conv-a", // 11:00
    "conv-z", // 10:00, id "conv-z" highest among the ties
    "conv-b-tie",
    "conv-a-tie",
  ]);
});

test("conversation ordering tie-break uses the conversation id descending", () => {
  const first = makeConversation({ id: "aaa" });
  const second = makeConversation({ id: "zzz" });
  expect(sortConversations([first, second]).map((item) => item.id)).toEqual(["zzz", "aaa"]);
});

test("messages merge by id: server wins, numeric order, hidden has no body", () => {
  const existing = [
    makeMessage({ id: "10", conversation_id: "c1", body: "local ten" }),
    makeMessage({ id: "9", conversation_id: "c1", body: "local nine" }),
    makeMessage({ id: "11", conversation_id: "c1", body: "will be hidden" }),
  ];
  const incoming = [
    makeMessage({ id: "9", conversation_id: "c1", body: "server nine" }),
    makeMessage({ id: "11", conversation_id: "c1", body: null, hidden: true }),
    makeMessage({ id: "12", conversation_id: "c1", body: "twelve" }),
  ];
  const merged = mergeMessages(existing, incoming);
  expect(merged.map((item) => item.id)).toEqual(["9", "10", "11", "12"]);
  expect(merged[0]?.body).toBe("server nine");
  expect(merged[1]?.body).toBe("local ten");
  expect(merged[2]?.hidden).toBe(true);
  expect(merged[2]?.body).toBeNull();
});

test("hidden normalization drops a body even when the server flag keeps one", () => {
  // Defensive: a hidden message must never persist its body locally.
  const merged = mergeMessages(
    [],
    [makeMessage({ id: "1", conversation_id: "c1", body: "secret", hidden: true })],
  );
  expect(merged[0]?.body).toBeNull();
});

test("group membership floor and gone conversations", () => {
  const group = makeGroupConversation("g1", {
    membership: { join_no: 2, after_message_id: "40", role: "member" },
  });
  expect(conversationFloor(group)).toBe("40");
  const direct = makeConversation({ id: "d1" });
  expect(conversationFloor(direct)).toBeNull();
  const host = makeGroupConversation("g2", {
    membership: { join_no: 1, after_message_id: "0", role: "host" },
  });
  expect(conversationFloor(host)).toBe("0");
  expect(isConversationGone(host)).toBe(false);

  const left = makeGroupConversation("g3", { membership: null });
  expect(isConversationGone(left)).toBe(true);
  expect(conversationFloor(left)).toBeNull();
  // Direct conversations have no membership and are never "gone".
  expect(isConversationGone(direct)).toBe(false);
});

test("notices and my activities sort newest first with id tie-break", () => {
  const n1 = makeNotice({ id: "n-a", created_at: "2026-12-20T00:00:00.000Z" });
  const n2 = makeNotice({ id: "n-b", created_at: "2026-12-20T00:00:00.000Z" });
  const n3 = makeNotice({ id: "n-old", created_at: "2026-12-19T00:00:00.000Z" });
  expect(sortNotices([n1, n2, n3]).map((item) => item.id)).toEqual(["n-b", "n-a", "n-old"]);

  const a1 = makeActivity({ id: "act-a", starts_at: "2026-12-26T08:30:00.000Z" });
  const a2 = makeActivity({ id: "act-b", starts_at: "2026-12-26T08:30:00.000Z" });
  const a3 = makeActivity({ id: "act-late", starts_at: "2026-12-27T08:30:00.000Z" });
  expect(sortMyActivities([a1, a2, a3]).map((item) => item.id)).toEqual([
    "act-late",
    "act-b",
    "act-a",
  ]);
});

// ---- repository -------------------------------------------------------------

test("applyConversation prunes messages at or below the membership floor only", async () => {
  const { repo } = await freshRepo();
  await repo.mergeMessages("g1", [
    makeMessage({ id: "1", conversation_id: "g1" }),
    makeMessage({ id: "2", conversation_id: "g1" }),
    makeMessage({ id: "3", conversation_id: "g1" }),
    makeMessage({ id: "4", conversation_id: "g1" }),
  ]);
  await repo.mergeMessages("g2", [makeMessage({ id: "1", conversation_id: "g2" })]);

  await repo.applyConversation(
    makeGroupConversation("g1", {
      membership: { join_no: 2, after_message_id: "2", role: "member" },
    }),
  );
  expect((await repo.listMessages("g1")).map((item) => item.id)).toEqual(["3", "4"]);
  // Another conversation's messages are untouched even with the same ids.
  expect((await repo.listMessages("g2")).map((item) => item.id)).toEqual(["1"]);

  // Hosts have floor "0": nothing is pruned.
  await repo.applyConversation(
    makeGroupConversation("g1", {
      membership: { join_no: 1, after_message_id: "0", role: "host" },
    }),
  );
  expect((await repo.listMessages("g1")).map((item) => item.id)).toEqual(["3", "4"]);
});

test("applyConversation removes a gone group conversation and its messages", async () => {
  const { repo } = await freshRepo();
  await repo.applyConversation(makeGroupConversation("g1"));
  await repo.mergeMessages("g1", [makeMessage({ id: "1", conversation_id: "g1" })]);
  await repo.applyConversation(makeGroupConversation("g1", { membership: null }));
  expect(await repo.getConversation("g1")).toBeNull();
  expect(await repo.listMessages("g1")).toEqual([]);
});

test("listMessages serves newest, before and after windows ascending", async () => {
  const { repo } = await freshRepo();
  await repo.mergeMessages(
    "c1",
    ["1", "2", "3", "4", "5"].map((id) => makeMessage({ id, conversation_id: "c1" })),
  );
  expect((await repo.listMessages("c1", { limit: 2 })).map((m) => m.id)).toEqual(["4", "5"]);
  expect((await repo.listMessages("c1", { before: "4", limit: 2 })).map((m) => m.id)).toEqual([
    "2",
    "3",
  ]);
  expect((await repo.listMessages("c1", { after: "2", limit: 2 })).map((m) => m.id)).toEqual([
    "3",
    "4",
  ]);
  expect((await repo.listMessages("c1", { after: "4" })).map((m) => m.id)).toEqual(["5"]);
  // An `after` id that is not cached still returns higher ids.
  expect((await repo.listMessages("c1", { after: "3" })).map((m) => m.id)).toEqual(["4", "5"]);
  expect(await repo.latestMessageId("c1")).toBe("5");
  expect(await repo.oldestMessageId("c1")).toBe("1");
});

// ---- conversation sync ------------------------------------------------------

test("full snapshot merges pages, prunes absent conversations and stores synced_at", async () => {
  const { repo } = await freshRepo();
  const state = createSyncApiState();
  const kept = makeConversation({ id: "conv-keep", updated_at: "2026-12-20T00:00:00.000Z" });
  const pages = Array.from({ length: 55 }, (_, index) =>
    makeConversation({
      id: `conv-${String(index + 1).padStart(3, "0")}`,
      created_at: `2026-12-20T00:00:${String(index % 60).padStart(2, "0")}.000Z`,
    }),
  );
  state.conversations = [kept, ...pages];
  state.syncedAt = "2026-12-20T02:00:00.000Z";
  const { api, conversationQueries } = createSyncApi(state);

  // Cache has a stale conversation whose messages and unsent send must go too.
  await repo.applyConversation(makeConversation({ id: "conv-stale" }));
  await repo.mergeMessages("conv-stale", [
    makeMessage({ id: "7", conversation_id: "conv-stale" }),
    makeMessage({ id: "8", conversation_id: "conv-stale" }),
  ]);
  await repo.putOutboxItem({
    kind: "message",
    op_key: "op-stale",
    conversation_id: "conv-stale",
    body: "never sent",
    context_activity_id: null,
    state: "pending",
    attempts: 0,
    created_at: 1000,
    next_attempt_at: 1000,
    lease_until: null,
    error_code: null,
    server_message_id: null,
  });
  await repo.applyConversation(makeConversation({ id: "conv-keep" }));

  const result = await syncConversationsFull(repo, api);
  expect(result.mode).toBe("full");
  expect(result.pruned).toBe(true);
  expect(result.syncedAt).toBe("2026-12-20T02:00:00.000Z");
  expect(conversationQueries).toEqual([
    { cursor: null, limit: 50 },
    { cursor: "50", limit: 50 },
  ]);

  const cached = await repo.listConversations();
  expect(cached).toHaveLength(56);
  expect(cached.some((item) => item.id === "conv-keep")).toBe(true);
  expect(cached.some((item) => item.id === "conv-stale")).toBe(false);
  expect(await repo.listMessages("conv-stale")).toEqual([]);
  const staleItem = await repo.getOutboxItem("op-stale");
  expect(staleItem?.state).toBe("failed");
  expect(staleItem?.error_code).toBe("conversation_gone");
  expect(await repo.getConversationsSync()).toEqual({
    synced_at: "2026-12-20T02:00:00.000Z",
    full_synced_at: "2026-12-20T02:00:00.000Z",
  });
});

test("full snapshot hit by the page cap merges without pruning or moving the watermark", async () => {
  const { repo } = await freshRepo();
  await repo.applyConversation(makeConversation({ id: "conv-existing" }));
  await repo.putOutboxItem({
    kind: "message",
    op_key: "op-1",
    conversation_id: "conv-existing",
    body: "hi",
    context_activity_id: null,
    state: "pending",
    attempts: 0,
    created_at: 1000,
    next_attempt_at: 1000,
    lease_until: null,
    error_code: null,
    server_message_id: null,
  });
  const state = createSyncApiState();
  state.endlessConversations = true;
  state.conversations = [makeConversation({ id: "conv-fetched" })];
  state.syncedAt = "2026-12-20T02:00:00.000Z";
  const { api, conversationQueries } = createSyncApi(state);

  const result = await syncConversationsFull(repo, api);
  expect(result.pruned).toBe(false);
  expect(result.syncedAt).toBeNull();
  expect(conversationQueries).toHaveLength(CONVERSATION_SYNC_MAX_PAGES);
  expect(await repo.getConversationsSync()).toBeNull();
  expect(await repo.getConversation("conv-existing")).not.toBeNull();
  expect(await repo.getOutboxItem("op-1")).toMatchObject({ state: "pending" });
  expect(await repo.getConversation("conv-fetched")).not.toBeNull();
});

test("incremental sync uses the stored watermark and advances it from the response", async () => {
  const { repo } = await freshRepo();
  const untouched = makeConversation({
    id: "conv-untouched",
    updated_at: "2026-12-20T00:00:00.000Z",
  });
  const updated = makeConversation({ id: "conv-updated", updated_at: "2026-12-20T03:00:00.000Z" });
  // Seed a full snapshot watermark (keeps full_synced_at).
  await repo.replaceConversationsSnapshot(
    [untouched, makeConversation({ id: "conv-updated", updated_at: "2026-12-20T01:00:00.000Z" })],
    "2026-12-20T01:00:00.000Z",
  );

  const state = createSyncApiState();
  state.conversations = [updated];
  state.syncedAt = "2026-12-20T03:00:01.000Z";
  const { api, conversationQueries } = createSyncApi(state);

  const result = await syncConversationsIncremental(repo, api);
  expect(result.mode).toBe("incremental");
  expect(result.pruned).toBe(false);
  expect(conversationQueries).toEqual([
    { cursor: null, limit: 50, updated_since: "2026-12-20T01:00:00.000Z" },
  ]);
  expect(await repo.getConversationsSync()).toEqual({
    synced_at: "2026-12-20T03:00:01.000Z",
    full_synced_at: "2026-12-20T01:00:00.000Z",
  });
  // Conversations absent from an incremental response stay cached.
  expect(await repo.getConversation("conv-untouched")).not.toBeNull();
  expect((await repo.getConversation("conv-updated"))?.updated_at).toBe("2026-12-20T03:00:00.000Z");
});

test("incremental sync falls back to a full snapshot without a watermark", async () => {
  const { repo } = await freshRepo();
  const state = createSyncApiState();
  state.conversations = [makeConversation({ id: "conv-1" })];
  state.syncedAt = "2026-12-20T02:00:00.000Z";
  const { api, conversationQueries } = createSyncApi(state);

  const result = await syncConversationsIncremental(repo, api);
  expect(result.mode).toBe("full");
  expect(result.pruned).toBe(true);
  expect(conversationQueries[0]?.updated_since).toBeUndefined();
  expect(await repo.getConversationsSync()).toEqual({
    synced_at: "2026-12-20T02:00:00.000Z",
    full_synced_at: "2026-12-20T02:00:00.000Z",
  });
});

test("incremental sync past the page cap falls back to a full snapshot", async () => {
  const { repo } = await freshRepo();
  await repo.replaceConversationsSnapshot(
    [makeConversation({ id: "conv-old" })],
    "2026-12-20T01:00:00.000Z",
  );
  const state = createSyncApiState();
  state.endlessConversations = true;
  state.conversations = [
    makeConversation({ id: "conv-new", updated_at: "2026-12-20T05:00:00.000Z" }),
  ];
  state.syncedAt = "2026-12-20T05:00:00.000Z";
  const { api, conversationQueries } = createSyncApi(state);

  const result = await syncConversationsIncremental(repo, api);
  expect(result.mode).toBe("full");
  expect(conversationQueries[0]?.updated_since).toBe("2026-12-20T01:00:00.000Z");
  // The fallback starts a fresh full query without updated_since.
  expect(conversationQueries[CONVERSATION_SYNC_MAX_PAGES]?.updated_since).toBeUndefined();
  // Full snapshot was also capped, so the watermark stays at the old value.
  expect(result.syncedAt).toBeNull();
  expect((await repo.getConversationsSync())?.synced_at).toBe("2026-12-20T01:00:00.000Z");
});

test("a failed conversation sync propagates and leaves cached data untouched", async () => {
  const { repo } = await freshRepo();
  await repo.applyConversation(makeConversation({ id: "conv-cached" }));
  const state = createSyncApiState();
  const { api, errors } = createSyncApi(state);
  errors.listConversations = new Error("offline");

  let failed = false;
  try {
    await syncConversationsFull(repo, api);
  } catch (error) {
    failed = error instanceof Error && error.message === "offline";
  }
  expect(failed).toBe(true);
  expect(await repo.listConversations()).toHaveLength(1);
  expect(await repo.getConversationsSync()).toBeNull();
});

test("a sync response without synced_at is rejected", async () => {
  const { repo } = await freshRepo();
  const state = createSyncApiState();
  const { api } = createSyncApi(state);
  let message: string | null = null;
  try {
    await syncConversationsFull(repo, {
      ...api,
      listConversations: async () => ({ items: [], next_cursor: null, synced_at: null }),
    });
  } catch (error) {
    message = error instanceof Error ? error.message : String(error);
  }
  expect(message).toBe("sync: server response carried no synced_at");
  expect(await repo.getConversationsSync()).toBeNull();
});

// ---- message sync -----------------------------------------------------------

test("first message sync fetches the latest page and caches it", async () => {
  const { repo } = await freshRepo();
  const state = createSyncApiState();
  const conversation = makeConversation({ id: "conv-1", last_read_message_id: "5" });
  state.conversationDetails.set("conv-1", conversation);
  state.messages.set(
    "conv-1",
    Array.from({ length: 40 }, (_, index) =>
      makeMessage({ id: String(index + 1), conversation_id: "conv-1" }),
    ),
  );
  const { api, messageQueries } = createSyncApi(state);

  const result = await syncConversationMessages(repo, api, "conv-1");
  expect(messageQueries).toEqual([
    { conversationId: "conv-1", after: null, before: null, limit: MESSAGE_RECENT_LIMIT },
  ]);
  expect(result.conversation).toEqual(conversation);
  expect(result.messages.map((item) => item.id)).toEqual(
    Array.from({ length: 30 }, (_, index) => String(index + 11)),
  );
  expect(await repo.getConversation("conv-1")).toEqual(conversation);
});

test("message sync appends only what is newer than the newest cached id", async () => {
  const { repo } = await freshRepo();
  const state = createSyncApiState();
  state.conversationDetails.set("conv-1", makeConversation({ id: "conv-1" }));
  state.messages.set(
    "conv-1",
    Array.from({ length: 120 }, (_, index) =>
      makeMessage({ id: String(index + 1), conversation_id: "conv-1" }),
    ),
  );
  // Cache holds ids 1..20.
  await repo.mergeMessages(
    "conv-1",
    Array.from({ length: 20 }, (_, index) =>
      makeMessage({ id: String(index + 1), conversation_id: "conv-1" }),
    ),
  );
  const { api, messageQueries } = createSyncApi(state);

  const result = await syncConversationMessages(repo, api, "conv-1");
  expect(messageQueries).toEqual([
    { conversationId: "conv-1", after: "20", before: null, limit: 50 },
    { conversationId: "conv-1", after: "70", before: null, limit: 50 },
  ]);
  expect(await repo.listMessages("conv-1")).toHaveLength(120);
  expect(result.messages.map((item) => item.id)).toEqual(
    Array.from({ length: 30 }, (_, index) => String(index + 91)),
  );
});

test("message sync stores hidden messages without a body", async () => {
  const { repo } = await freshRepo();
  const state = createSyncApiState();
  state.conversationDetails.set("conv-1", makeConversation({ id: "conv-1" }));
  state.messages.set("conv-1", [
    makeMessage({ id: "1", conversation_id: "conv-1", body: "visible" }),
    makeMessage({ id: "2", conversation_id: "conv-1", body: "secret", hidden: true }),
  ]);
  const { api } = createSyncApi(state);

  await syncConversationMessages(repo, api, "conv-1");
  const cached = await repo.listMessages("conv-1");
  expect(cached[1]?.hidden).toBe(true);
  expect(cached[1]?.body).toBeNull();
  // The raw stored record has no body text either.
  const record = await repo.store.scan<{ body: unknown }>("messages", {
    prefix: "conv-1|",
  });
  expect(record[1]?.value.body).toBeNull();
});

test("message sync prunes below the refreshed membership floor before pulling after", async () => {
  const { repo } = await freshRepo();
  await repo.mergeMessages("g1", [
    makeMessage({ id: "1", conversation_id: "g1" }),
    makeMessage({ id: "2", conversation_id: "g1" }),
    makeMessage({ id: "3", conversation_id: "g1" }),
  ]);
  const state = createSyncApiState();
  const rejoined = makeGroupConversation("g1", {
    membership: { join_no: 2, after_message_id: "2", role: "member" },
  });
  state.conversationDetails.set("g1", rejoined);
  state.messages.set("g1", [
    makeMessage({ id: "1", conversation_id: "g1" }),
    makeMessage({ id: "2", conversation_id: "g1" }),
    makeMessage({ id: "3", conversation_id: "g1" }),
  ]);
  const { api, messageQueries } = createSyncApi(state);

  const result = await syncConversationMessages(repo, api, "g1");
  expect(result.conversation.membership?.after_message_id).toBe("2");
  expect((await repo.listMessages("g1")).map((message) => message.id)).toEqual(["3"]);
  // Newest cached id after the prune is still 3: incremental continues from it.
  expect(messageQueries).toEqual([{ conversationId: "g1", after: "3", before: null, limit: 50 }]);
});

test("message sync on a gone group conversation clears its cache", async () => {
  const { repo } = await freshRepo();
  await repo.applyConversation(makeGroupConversation("g1"));
  await repo.mergeMessages("g1", [makeMessage({ id: "1", conversation_id: "g1" })]);
  const state = createSyncApiState();
  state.conversationDetails.set("g1", makeGroupConversation("g1", { membership: null }));
  const { api } = createSyncApi(state);

  const result = await syncConversationMessages(repo, api, "g1");
  expect(result.messages).toEqual([]);
  expect(await repo.getConversation("g1")).toBeNull();
  expect(await repo.listMessages("g1")).toEqual([]);
});

test("fetchOlderMessages serves cached pages first and fetches before the oldest otherwise", async () => {
  const { repo } = await freshRepo();
  const state = createSyncApiState();
  state.messages.set(
    "conv-1",
    Array.from({ length: 100 }, (_, index) =>
      makeMessage({ id: String(index + 1), conversation_id: "conv-1" }),
    ),
  );
  await repo.mergeMessages(
    "conv-1",
    Array.from({ length: 30 }, (_, index) =>
      makeMessage({ id: String(index + 71), conversation_id: "conv-1" }),
    ),
  );
  const { api, messageQueries } = createSyncApi(state);

  // The cache holds 71..100, so going older than 81 is served locally.
  const cached = await fetchOlderMessages(repo, api, "conv-1", "81", 10);
  expect(cached.fromCache).toBe(true);
  expect(cached.hasMore).toBe(true);
  expect(cached.items.map((item) => item.id)).toEqual([
    "71",
    "72",
    "73",
    "74",
    "75",
    "76",
    "77",
    "78",
    "79",
    "80",
  ]);
  expect(messageQueries).toHaveLength(0);

  // Nothing cached before the oldest item: fetch one page with before=<id>.
  const fetched = await fetchOlderMessages(repo, api, "conv-1", "71", 30);
  expect(fetched.fromCache).toBe(false);
  expect(fetched.hasMore).toBe(true);
  expect(messageQueries).toEqual([
    { conversationId: "conv-1", after: null, before: "71", limit: 30 },
  ]);
  expect(fetched.items.map((item) => item.id)).toEqual(
    Array.from({ length: 30 }, (_, index) => String(index + 41)),
  );
  expect(await repo.listMessages("conv-1")).toHaveLength(60);

  // The newly fetched page is now cached and served without another request.
  const again = await fetchOlderMessages(repo, api, "conv-1", "71", 10);
  expect(again.fromCache).toBe(true);
  expect(messageQueries).toHaveLength(1);

  // Exhausted history: empty page with no next cursor.
  await repo.mergeMessages("conv-2", [makeMessage({ id: "1", conversation_id: "conv-2" })]);
  const end = await fetchOlderMessages(repo, api, "conv-2", "1", 30);
  expect(end.items).toEqual([]);
  expect(end.hasMore).toBe(false);
  expect(end.fromCache).toBe(false);
});

// ---- notices ----------------------------------------------------------------

test("notices first page merges by id and stores the server unread count", async () => {
  const { repo } = await freshRepo();
  const cachedOld = makeNotice({ id: "notice-old", created_at: "2026-12-18T00:00:00.000Z" });
  const cachedUnread = makeNotice({
    id: "notice-1",
    created_at: "2026-12-20T00:00:00.000Z",
    read_at: null,
  });
  await repo.mergeNotices([cachedOld, cachedUnread]);

  const state = createSyncApiState();
  state.notices = [
    makeNotice({ id: "notice-2", created_at: "2026-12-20T02:00:00.000Z" }),
    makeNotice({
      id: "notice-1",
      created_at: "2026-12-20T00:00:00.000Z",
      read_at: "2026-12-20T03:00:00.000Z",
    }),
  ];
  state.noticesUnreadCount = 1;
  const { api } = createSyncApi(state);

  const result = await syncNoticesFirstPage(repo, api);
  expect(result.unreadCount).toBe(1);
  expect(result.items.map((item) => item.id)).toEqual(["notice-2", "notice-1", "notice-old"]);
  expect((await repo.getNotice("notice-1"))?.read_at).toBe("2026-12-20T03:00:00.000Z");
  expect(await repo.getNoticesSync()).toEqual({ unread_count: 1 });
});

test("notice reads and detail writes update the cache", async () => {
  const { repo } = await freshRepo();
  await repo.mergeNotices([
    makeNotice({ id: "n1", created_at: "2026-12-20T02:00:00.000Z" }),
    makeNotice({
      id: "n2",
      created_at: "2026-12-20T01:00:00.000Z",
      read_at: "2026-12-20T01:30:00.000Z",
    }),
  ]);
  await repo.mergeNotices([makeNotice({ id: "n-unread", created_at: "2026-12-20T00:30:00.000Z" })]);
  await repo.applyNoticeRead("n1", "2026-12-20T04:00:00.000Z");
  expect((await repo.getNotice("n1"))?.read_at).toBe("2026-12-20T04:00:00.000Z");
  await repo.markAllNoticesRead("2026-12-20T05:00:00.000Z");
  expect((await repo.getNotice("n-unread"))?.read_at).toBe("2026-12-20T05:00:00.000Z");
  // Already-read notices keep their earlier timestamp.
  expect((await repo.getNotice("n1"))?.read_at).toBe("2026-12-20T04:00:00.000Z");
  expect((await repo.getNotice("n2"))?.read_at).toBe("2026-12-20T01:30:00.000Z");

  const state = createSyncApiState();
  state.notices = [
    makeNotice({
      id: "n3",
      created_at: "2026-12-20T06:00:00.000Z",
      read_at: "2026-12-20T06:30:00.000Z",
    }),
  ];
  const { api } = createSyncApi(state);
  const detail = await syncNoticeDetail(repo, api, "n3");
  expect(detail.read_at).toBe("2026-12-20T06:30:00.000Z");
  expect((await repo.getNotice("n3"))?.read_at).toBe("2026-12-20T06:30:00.000Z");
});

// ---- my activities / activity detail ---------------------------------------

test("my activities first page replaces only its own filter index", async () => {
  const { repo } = await freshRepo();
  const allFilter = { role: "all" as const, when: "all" as const };
  await repo.replaceMyActivities(allFilter, [makeActivity({ id: "act-all" })]);

  const state = createSyncApiState();
  state.activities = [
    makeActivity({ id: "act-1", starts_at: "2026-12-26T08:30:00.000Z" }),
    makeActivity({ id: "act-2", starts_at: "2026-12-27T08:30:00.000Z" }),
  ];
  state.activityHasMore = true;
  const { api } = createSyncApi(state);

  const result = await syncMyActivitiesFirstPage(repo, api, {
    role: "joined",
    when: "upcoming",
  });
  expect(result.hasMore).toBe(true);
  expect(result.items.map((item) => item.id)).toEqual(["act-2", "act-1"]);
  expect((await repo.listMyActivities(allFilter)).map((item) => item.id)).toEqual(["act-all"]);
  expect(await repo.getActivity("act-1")).not.toBeNull();

  // A second page appends without dropping the first.
  const extra = makeActivity({ id: "act-3", starts_at: "2026-12-24T08:30:00.000Z" });
  await repo.appendMyActivities({ role: "joined", when: "upcoming" }, [extra]);
  expect(
    (await repo.listMyActivities({ role: "joined", when: "upcoming" })).map((item) => item.id),
  ).toEqual(["act-2", "act-1", "act-3"]);
});

test("my activities sync sends null for the unfiltered role and when", async () => {
  const { repo } = await freshRepo();
  const state = createSyncApiState();
  state.activities = [makeActivity({ id: "act-1" })];
  const apiCalls: unknown[] = [];
  const { api } = createSyncApi(state);
  await syncMyActivitiesFirstPage(repo, {
    ...api,
    listMyActivities: async (params) => {
      apiCalls.push(params);
      return { items: state.activities, next_cursor: null };
    },
  });
  expect(apiCalls).toEqual([{ role: null, when: null, limit: 20 }]);
});

test("activity detail sync caches the fetched detail", async () => {
  const { repo } = await freshRepo();
  const state = createSyncApiState();
  const detail = makeActivity({ id: "act-9", title: "缓存详情" });
  state.activityDetails.set("act-9", detail);
  const { api, errors } = createSyncApi(state);

  expect(await syncActivityDetail(repo, api, "act-9")).toEqual(detail);
  expect(await repo.getActivity("act-9")).toEqual(detail);

  errors.getActivity = new Error("offline");
  let failed = false;
  try {
    await syncActivityDetail(repo, api, "act-9");
  } catch {
    failed = true;
  }
  expect(failed).toBe(true);
  expect(await repo.getActivity("act-9")).toEqual(detail);
});

test("repository messages are stored under the conversation key prefix", async () => {
  const { repo } = await freshRepo();
  await repo.mergeMessages("conv-x", [makeMessage({ id: "5", conversation_id: "conv-x" })]);
  const records = await repo.store.scan("messages", { prefix: messageKey("conv-x", "5") });
  expect(records).toHaveLength(1);
});
