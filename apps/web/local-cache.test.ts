import { expect, test } from "nsh/test";
import {
  CACHE_SCHEMA_VERSION,
  CACHE_TTL_MS,
  CITIES_CACHE_KEY,
  decodeCityCacheItem,
  decodeTagCacheItem,
  isCacheStale,
  readLocalCache,
  refreshLocalCache,
  TAGS_CACHE_KEY,
  writeLocalCache,
} from "@gomate/app/local-cache";
import type { PreferenceStorage } from "@gomate/app/preferences";
import type { City, Tag } from "@gomate/app/types";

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

const brokenStorage: PreferenceStorage = {
  getItem: () => {
    throw new Error("blocked");
  },
  setItem: () => {
    throw new Error("quota");
  },
};

const NOW = 1_800_000_000_000;
const CITIES: City[] = [
  { id: "city-sz", name: "深圳" },
  { id: "city-gz", name: "广州" },
];
const TAGS: Tag[] = [{ id: "tag-walk", name: "Citywalk" }];

function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
} {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test("cache keys live in the gm:cache namespace and write a versioned envelope", () => {
  expect(CITIES_CACHE_KEY).toBe("gm:cache:cities:v1");
  expect(TAGS_CACHE_KEY).toBe("gm:cache:tags:v1");
  const storage = memoryStorage();
  expect(writeLocalCache(CITIES_CACHE_KEY, CITIES, { now: NOW, storage })).toBe(true);
  expect(JSON.parse(storage.data[CITIES_CACHE_KEY]!)).toEqual({
    schemaVersion: CACHE_SCHEMA_VERSION,
    savedAt: NOW,
    data: CITIES,
  });
  expect(
    readLocalCache(CITIES_CACHE_KEY, decodeCityCacheItem, { now: NOW + 1000, storage }),
  ).toEqual({ data: CITIES, savedAt: NOW, stale: false });
});

test("cache only keeps the small id/name fields (no image data or extras)", () => {
  const storage = memoryStorage();
  storage.setItem(
    CITIES_CACHE_KEY,
    JSON.stringify({
      schemaVersion: CACHE_SCHEMA_VERSION,
      savedAt: NOW,
      data: [{ id: "city-sz", name: "深圳", images: ["data:image/png;base64,AAAA"], extra: 1 }],
    }),
  );
  expect(readLocalCache(CITIES_CACHE_KEY, decodeCityCacheItem, { now: NOW, storage })).toEqual({
    data: [{ id: "city-sz", name: "深圳" }],
    savedAt: NOW,
    stale: false,
  });
  expect(decodeTagCacheItem({ id: "tag-1", name: "徒步", cover: "x" })).toEqual({
    id: "tag-1",
    name: "徒步",
  });
  expect(decodeTagCacheItem({ id: 1, name: "x" })).toBe(null);
  expect(decodeTagCacheItem(null)).toBe(null);
  expect(writeLocalCache(TAGS_CACHE_KEY, TAGS, { now: NOW, storage })).toBe(true);
  expect(readLocalCache(TAGS_CACHE_KEY, decodeTagCacheItem, { now: NOW, storage })).toEqual({
    data: TAGS,
    savedAt: NOW,
    stale: false,
  });
});

test("TTL marks entries stale at 24h but stale entries are still readable", () => {
  expect(CACHE_TTL_MS).toBe(24 * 60 * 60 * 1000);
  expect(isCacheStale(NOW, NOW)).toBe(false);
  expect(isCacheStale(NOW, NOW + CACHE_TTL_MS - 1)).toBe(false);
  expect(isCacheStale(NOW, NOW + CACHE_TTL_MS)).toBe(true);
  const storage = memoryStorage();
  writeLocalCache(CITIES_CACHE_KEY, CITIES, { now: NOW, storage });
  expect(
    readLocalCache(CITIES_CACHE_KEY, decodeCityCacheItem, {
      now: NOW + CACHE_TTL_MS - 1,
      storage,
    })?.stale,
  ).toBe(false);
  expect(
    readLocalCache(CITIES_CACHE_KEY, decodeCityCacheItem, {
      now: NOW + CACHE_TTL_MS,
      storage,
    }),
  ).toEqual({ data: CITIES, savedAt: NOW, stale: true });
});

test("corrupt JSON, wrong schema version and malformed entries are cache misses", () => {
  const decode = decodeCityCacheItem;
  for (const raw of [
    "{not json",
    "null",
    "[]",
    JSON.stringify({ schemaVersion: CACHE_SCHEMA_VERSION + 1, savedAt: NOW, data: CITIES }),
    JSON.stringify({ schemaVersion: CACHE_SCHEMA_VERSION, savedAt: 0, data: CITIES }),
    JSON.stringify({ schemaVersion: CACHE_SCHEMA_VERSION, savedAt: "now", data: CITIES }),
    JSON.stringify({ schemaVersion: CACHE_SCHEMA_VERSION, savedAt: NOW, data: "nope" }),
    JSON.stringify({ schemaVersion: CACHE_SCHEMA_VERSION, savedAt: NOW, data: [{ id: "x" }] }),
    JSON.stringify({
      schemaVersion: CACHE_SCHEMA_VERSION,
      savedAt: NOW,
      data: [CITIES[0], { id: "bad", name: null }],
    }),
  ]) {
    const storage = memoryStorage({ [CITIES_CACHE_KEY]: raw });
    expect(readLocalCache(CITIES_CACHE_KEY, decode, { now: NOW, storage })).toBe(null);
  }
  expect(readLocalCache(CITIES_CACHE_KEY, decode, { now: NOW, storage: memoryStorage() })).toBe(
    null,
  );
});

test("storage failures are swallowed on read and write", () => {
  expect(readLocalCache(CITIES_CACHE_KEY, decodeCityCacheItem, { storage: brokenStorage })).toBe(
    null,
  );
  expect(readLocalCache(CITIES_CACHE_KEY, decodeCityCacheItem, { storage: null })).toBe(null);
  expect(writeLocalCache(CITIES_CACHE_KEY, CITIES, { storage: brokenStorage })).toBe(false);
  expect(writeLocalCache(CITIES_CACHE_KEY, CITIES, { storage: null })).toBe(false);
  expect(() => writeLocalCache(CITIES_CACHE_KEY, CITIES)).not.toThrow();
});

test("SWR refresh shows cached data immediately then replaces it with fresh data", async () => {
  const storage = memoryStorage();
  writeLocalCache(CITIES_CACHE_KEY, CITIES, { now: NOW, storage });
  const cached = readLocalCache(CITIES_CACHE_KEY, decodeCityCacheItem, {
    now: NOW + CACHE_TTL_MS,
    storage,
  });
  expect(cached).toEqual({ data: CITIES, savedAt: NOW, stale: true });

  const pending = deferred<City[]>();
  let fetched = 0;
  let refreshed: City[] | null = null;
  const refresh = refreshLocalCache<City>({
    key: CITIES_CACHE_KEY,
    fetchItems: () => {
      fetched++;
      return pending.promise;
    },
    onRefresh: (items) => {
      refreshed = items;
    },
    now: NOW + CACHE_TTL_MS,
    storage,
  });

  // Until the request settles, the cached list stays available for rendering.
  expect(fetched).toBe(1);
  expect(refreshed).toBe(null);
  expect(readLocalCache(CITIES_CACHE_KEY, decodeCityCacheItem, { now: NOW, storage })).toEqual({
    data: CITIES,
    savedAt: NOW,
    stale: false,
  });

  const fresh: City[] = [{ id: "city-bj", name: "北京" }];
  pending.resolve(fresh);
  expect(await refresh).toBe(true);
  expect(refreshed).toEqual(fresh);
  expect(
    readLocalCache(CITIES_CACHE_KEY, decodeCityCacheItem, {
      now: NOW + CACHE_TTL_MS,
      storage,
    }),
  ).toEqual({ data: fresh, savedAt: NOW + CACHE_TTL_MS, stale: false });
});

test("a failed refresh keeps the cached entry, reports once and does not retry", async () => {
  const storage = memoryStorage();
  writeLocalCache(CITIES_CACHE_KEY, CITIES, { now: NOW, storage });
  let fetched = 0;
  let errors = 0;
  let refreshed = 0;
  const result = await refreshLocalCache<City>({
    key: CITIES_CACHE_KEY,
    fetchItems: () => {
      fetched++;
      return Promise.reject(new Error("offline"));
    },
    onRefresh: () => {
      refreshed++;
    },
    onError: () => {
      errors++;
    },
    now: NOW + CACHE_TTL_MS,
    storage,
  });
  expect(result).toBe(false);
  expect(fetched).toBe(1);
  expect(errors).toBe(1);
  expect(refreshed).toBe(0);
  expect(
    readLocalCache(CITIES_CACHE_KEY, decodeCityCacheItem, {
      now: NOW + CACHE_TTL_MS,
      storage,
    }),
  ).toEqual({ data: CITIES, savedAt: NOW, stale: true });

  // onError is optional and failures never throw.
  expect(
    await refreshLocalCache<City>({
      key: CITIES_CACHE_KEY,
      fetchItems: () => Promise.reject(new Error("offline")),
      onRefresh: () => undefined,
      storage,
    }),
  ).toBe(false);
});
