import { expect, test } from "nsh/test";
import {
  CatalogCache,
  loadActivityWithLocal,
  loadConversationWithLocal,
  loadConversationsWithLocal,
  loadNoticesWithLocal,
  LocalLifecycle,
  type StateSignal,
} from "@gomate/app/local-lifecycle";
import { CITIES_CACHE_KEY, TAGS_CACHE_KEY, writeLocalCache } from "@gomate/app/local-cache";
import {
  createMemoryLocalStoreHost,
  createMemoryStore,
  LocalStoreClient,
  type LocalClientApi,
  type LocalStoreHandle,
  type LocalStoreHost,
  type OutboxItem,
} from "@gomate/app/local-store";
import type { PreferenceStorage } from "@gomate/app/preferences";
import type { Route } from "@gomate/app/routes";
import type {
  ActivityDetail,
  ActivityMember,
  City,
  Conversation,
  Message,
  Notice,
  Tag,
} from "@gomate/app/types";
import {
  createSyncApi,
  createSyncApiState,
  makeActivity,
  makeConversation,
  makeGroupConversation,
  makeMessage,
  makeNotice,
} from "./local-store-fixtures";

function box<T>(initial: T): StateSignal<T> {
  let value = initial;
  const signal = (() => value) as StateSignal<T>;
  signal.set = (next: T) => {
    value = next;
  };
  return signal;
}

function apiHarness() {
  const state = createSyncApiState();
  const sync = createSyncApi(state);
  const sentMessages: { conversationId: string; body: string }[] = [];
  let nextId = 100;
  const api: LocalClientApi = {
    ...sync.api,
    async sendMessage(conversationId, input) {
      sentMessages.push({ conversationId, body: input.body });
      return {
        message: makeMessage({
          id: String(nextId++),
          conversation_id: conversationId,
          body: input.body,
        }),
        replayed: false,
      };
    },
    async askHost(activityId, _opKey, body) {
      const conversationId = `conv-${activityId}`;
      return {
        conversation_id: conversationId,
        message: makeMessage({ id: String(nextId++), conversation_id: conversationId, body }),
      };
    },
  };
  return {
    api,
    state,
    sync,
    sentMessages,
  };
}

function recordingHost(): {
  host: LocalStoreHost;
  opened: string[];
  destroyed: string[];
} {
  const inner = createMemoryLocalStoreHost();
  const opened: string[] = [];
  const destroyed: string[] = [];
  const host: LocalStoreHost = {
    async open(userId: string): Promise<LocalStoreHandle> {
      opened.push(userId);
      const handle = await inner.open(userId);
      return {
        store: handle.store,
        async destroy(): Promise<void> {
          destroyed.push(userId);
          await handle.destroy();
        },
      };
    },
  };
  return { host, opened, destroyed };
}

function memoryStorage(initial: Record<string, string> = {}): PreferenceStorage & {
  data: Record<string, string>;
} {
  const data = { ...initial };
  return {
    data,
    getItem(key: string): string | null {
      return key in data ? data[key]! : null;
    },
    setItem(key: string, value: string): void {
      data[key] = value;
    },
    removeItem(key: string): void {
      delete data[key];
    },
  };
}

test("LocalLifecycle opens once per user, publishes outbox snapshots and destroys on release", async () => {
  const h = apiHarness();
  const rec = recordingHost();
  const snapshots: OutboxItem[][] = [];
  const lifecycle = new LocalLifecycle({
    host: rec.host,
    api: h.api,
    onOutboxItems: (items) => snapshots.push(items),
  });
  const first = await lifecycle.ensure("u-1");
  expect(first).not.toBeNull();
  expect(lifecycle.current()).toBe(first);
  expect(await lifecycle.ensure("u-1")).toBe(first);
  expect(rec.opened).toEqual(["u-1"]);
  await lifecycle.release();
  expect(rec.destroyed).toEqual(["u-1"]);
  expect(lifecycle.current()).toBeNull();
  expect(snapshots.at(-1)).toEqual([]);
});

test("LocalLifecycle destroys a handle that resolves after release", async () => {
  const h = apiHarness();
  const handle: LocalStoreHandle = {
    store: createMemoryStore(),
    async destroy(): Promise<void> {
      destroyed++;
    },
  };
  let destroyed = 0;
  let resolveOpen!: (value: LocalStoreHandle) => void;
  const host: LocalStoreHost = {
    open: () =>
      new Promise<LocalStoreHandle>((resolve) => {
        resolveOpen = resolve;
      }),
  };
  const lifecycle = new LocalLifecycle({ host, api: h.api, onOutboxItems: () => {} });
  const pending = lifecycle.ensure("u-1");
  lifecycle.release();
  resolveOpen(handle);
  expect(await pending).toBeNull();
  expect(destroyed).toBe(1);
  expect(lifecycle.current()).toBeNull();
});

test("LocalLifecycle disables a failing user until release", async () => {
  const h = apiHarness();
  let attempts = 0;
  const host: LocalStoreHost = {
    async open(): Promise<LocalStoreHandle> {
      attempts++;
      throw new Error("disk unavailable");
    },
  };
  const lifecycle = new LocalLifecycle({ host, api: h.api, onOutboxItems: () => {} });
  expect(await lifecycle.ensure("u-1")).toBeNull();
  expect(await lifecycle.ensure("u-1")).toBeNull();
  expect(attempts).toBe(1);
  await lifecycle.release();
  expect(await lifecycle.ensure("u-1")).toBeNull();
  expect(attempts).toBe(2);
});

test("LocalLifecycle queues offline, counts unsent rows and drains on reconnect", async () => {
  const h = apiHarness();
  const rec = recordingHost();
  let online = false;
  let untrackedCalls = 0;
  const sent: OutboxItem[] = [];
  const lifecycle = new LocalLifecycle({
    host: rec.host,
    api: h.api,
    networkOnline: () => online,
    onOutboxItems: () => {},
    onSent: (item) => sent.push(item),
    untracked: (fn) => {
      untrackedCalls++;
      return fn();
    },
  });
  const client = await lifecycle.ensure("u-1");
  let queued = 0;
  await lifecycle.submitMessage(client!, "conv-1", "hello", () => queued++);
  expect(queued).toBe(1);
  expect(h.sentMessages).toHaveLength(0);
  expect(await client!.listOutbox()).toHaveLength(1);
  expect(await lifecycle.pendingSignOutCount()).toBe(1);
  expect(await lifecycle.signOutDialog()).toEqual({ kind: "signout_unsent", count: 1 });

  let drained = 0;
  let sessionAsked = false;
  lifecycle.applyOnline(
    false,
    () => {
      sessionAsked = true;
      return true;
    },
    () => drained++,
  );
  expect(drained).toBe(0);
  expect(sessionAsked).toBe(false);
  const untrackedBefore = untrackedCalls;
  online = true;
  lifecycle.applyOnline(
    true,
    () => true,
    () => drained++,
  );
  expect(drained).toBe(1);
  expect(untrackedCalls - untrackedBefore).toBe(1);
  await client!.flush();
  expect(h.sentMessages.map((message) => message.body)).toEqual(["hello"]);
  expect(sent).toHaveLength(1);
  expect(await client!.listOutbox()).toHaveLength(0);
  expect(await lifecycle.pendingSignOutCount()).toBe(0);
});

test("LocalLifecycle ignores conversation_gone failures when warning about sign-out", async () => {
  const h = apiHarness();
  const rec = recordingHost();
  const lifecycle = new LocalLifecycle({
    host: rec.host,
    api: h.api,
    networkOnline: () => false,
    onOutboxItems: () => {},
  });
  const client = await lifecycle.ensure("u-1");
  await lifecycle.submitMessage(client!, "conv-1", "gone", () => {});
  const [item] = await client!.listOutbox();
  expect(item).toBeDefined();
  await client!.repo.putOutboxItem({
    ...item!,
    state: "failed",
    error_code: "conversation_gone",
    lease_until: null,
  });
  expect(await lifecycle.pendingSignOutCount()).toBe(0);
  expect(await lifecycle.signOutDialog()).toEqual({ kind: "signout" });
});

test("LocalLifecycle removed-activity cleanup reports cached conversations", async () => {
  const h = apiHarness();
  const rec = recordingHost();
  const lifecycle = new LocalLifecycle({
    host: rec.host,
    api: h.api,
    onOutboxItems: () => {},
  });
  const client = await lifecycle.ensure("u-1");
  const group = makeGroupConversation("conv-group", { activity_id: "act-1" });
  await client!.cacheConversation(group);
  let removed: string[] = [];
  await lifecycle.removeActivityConversations("u-1", "act-1", (ids) => {
    removed = ids;
  });
  expect(removed).toEqual(["conv-group"]);
  expect(await client!.getCachedConversation("conv-group")).toBeNull();
});

test("loadActivityWithLocal shows cached detail when the sync fails", async () => {
  const h = apiHarness();
  const host = createMemoryLocalStoreHost();
  const handle = await host.open("u-1");
  const client = await LocalStoreClient.create(handle, h.api, {});
  const cached = makeActivity({ id: "act-1", title: "cached" });
  await client.cacheActivity(cached);
  h.sync.errors.getActivity = new Error("offline");
  const view = {
    cache: {} as Record<string, ActivityDetail>,
    shown: () => true,
    detail: box<ActivityDetail | null>(null),
    loading: box(true),
    loadError: box<string | null>(null),
    members: box<ActivityMember[]>([]),
    membersError: box<string | null>(null),
    membersLoading: box(false),
    loadMembers: () => {
      throw new Error("members should not load for a private viewer");
    },
  };
  await loadActivityWithLocal(client, "act-1", view);
  expect(view.detail()?.title).toBe("cached");
  expect(view.cache["act-1"]?.title).toBe("cached");
  expect(view.loading()).toBe(false);
  expect(view.loadError()).toBeNull();
});

test("loadConversationsWithLocal serves cached conversations before an offline sync fails", async () => {
  const h = apiHarness();
  const host = createMemoryLocalStoreHost();
  const handle = await host.open("u-1");
  const client = await LocalStoreClient.create(handle, h.api, {});
  const conv = makeConversation({ id: "conv-1" });
  await client.cacheConversation(conv);
  h.sync.errors.listConversations = new Error("offline");
  const items = box<Conversation[]>([]);
  const loading = box(true);
  const error = box<string | null>(null);
  await loadConversationsWithLocal(client, {
    route: () => ({ name: "messages" }),
    items,
    cursor: box<string | null>(null),
    loading,
    loadingMore: box(false),
    error,
    isCurrent: () => true,
  });
  expect(items().map((item) => item.id)).toEqual(["conv-1"]);
  expect(loading()).toBe(false);
  expect(error()).toBeNull();
});

test("loadConversationWithLocal shows cached messages and tolerates an offline sync", async () => {
  const h = apiHarness();
  const host = createMemoryLocalStoreHost();
  const handle = await host.open("u-1");
  const client = await LocalStoreClient.create(handle, h.api, {});
  const conv = makeConversation({ id: "conv-1" });
  const message = makeMessage({ id: "7", conversation_id: "conv-1" });
  await client.cacheConversation(conv);
  await client.repo.mergeMessages("conv-1", [message]);
  h.sync.errors.getConversation = new Error("offline");
  const contextCalls: string[] = [];
  const readCalls: string[] = [];
  const route: Route = { name: "conversation", id: "conv-1" };
  const view = {
    route: () => route,
    conversation: box<Conversation | null>(null),
    messages: box<Message[]>([]),
    conversationLoading: box(true),
    conversationError: box<string | null>(null),
    conversationAccessLost: box(false),
    messagesLoading: box(false),
    messagesLoadingOlder: box(false),
    messagesError: box<string | null>(null),
    messagesCursor: box<string | null>(null),
    ensureDirectContext: (_conv: Conversation, _items: Message[]) => contextCalls.push("ctx"),
    advanceRead: (_conv: Conversation, lastId: string) => readCalls.push(lastId),
    markConversationGone: () => {},
    handleConversationError: () => {
      throw new Error("should not surface offline failure with cache");
    },
    onUnauthenticated: () => {},
  };
  await loadConversationWithLocal(
    client,
    "conv-1",
    view,
    () => true,
    () => true,
  );
  expect(view.conversation()?.id).toBe("conv-1");
  expect(view.messages().map((item) => item.id)).toEqual(["7"]);
  expect(view.conversationLoading()).toBe(false);
  expect(contextCalls).toHaveLength(1);
  expect(readCalls).toEqual(["7"]);
});

test("loadNoticesWithLocal shows cached notices and unread count offline", async () => {
  const h = apiHarness();
  const host = createMemoryLocalStoreHost();
  const handle = await host.open("u-1");
  const client = await LocalStoreClient.create(handle, h.api, {});
  const notice = makeNotice({ id: "notice-1", read_at: null });
  await client.repo.putNotice(notice);
  await client.setCachedNoticesUnreadCount(1);
  h.sync.errors.listNotices = new Error("offline");
  const view = {
    notices: box<Notice[]>([]),
    noticesCursor: box<string | null>(null),
    noticesLoading: box(true),
    noticesLoadingMore: box(false),
    noticesError: box<string | null>(null),
    noticesUnreadCount: box(0),
    unread: box({ total: 3, direct: 2, activity_group: 1, notices: 0 }),
  };
  await loadNoticesWithLocal(client, view, () => true);
  expect(view.notices().map((item) => item.id)).toEqual(["notice-1"]);
  expect(view.noticesUnreadCount()).toBe(1);
  expect(view.unread()).toEqual({ total: 4, direct: 2, activity_group: 1, notices: 1 });
  expect(view.noticesLoading()).toBe(false);
  expect(view.noticesError()).toBeNull();
});

test("CatalogCache hydrates from the cached copy and refreshes in the background", async () => {
  const now = 1_800_000_000_000;
  const cities: City[] = [{ id: "city-sz", name: "深圳" }];
  const tags: Tag[] = [{ id: "tag-1", name: "古建" }];
  const storage = memoryStorage();
  expect(writeLocalCache(CITIES_CACHE_KEY, cities, { now, storage })).toBe(true);
  expect(writeLocalCache(TAGS_CACHE_KEY, tags, { now, storage })).toBe(true);
  const citiesSignal = box<City[]>([]);
  const citiesLoaded = box(false);
  const citiesError = box<string | null>(null);
  const tagsSignal = box<Tag[]>([]);
  const tagsLoaded = box(false);
  let cityFetches = 0;
  let tagFetches = 0;
  const catalog = new CatalogCache({
    now: () => now,
    storage,
    cities: citiesSignal,
    citiesLoaded,
    citiesError,
    tags: tagsSignal,
    tagsLoaded,
    fetchCities: async () => {
      cityFetches++;
      return [{ id: "city-gz", name: "广州" }];
    },
    fetchTags: async () => {
      tagFetches++;
      return [{ id: "tag-2", name: "徒步" }];
    },
    citiesFromCache: true,
    tagsFromCache: true,
  });
  const cached = await catalog.ensureCities();
  expect(cached).toEqual(cities);
  expect(citiesLoaded()).toBe(true);
  expect(cityFetches).toBe(0);
  catalog.revalidate();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(cityFetches).toBe(1);
  expect(tagFetches).toBe(1);
  expect(citiesSignal()).toEqual([{ id: "city-gz", name: "广州" }]);
  expect(tagsSignal()).toEqual([{ id: "tag-2", name: "徒步" }]);
  expect(citiesError()).toBeNull();
});
