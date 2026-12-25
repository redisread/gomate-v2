/**
 * Persistent SWR cache for small public catalog responses (cities, tags).
 *
 * Entries live in the preference repository under `gm:cache:` as
 * `{ schemaVersion, savedAt, data }`. A hit is returned immediately (even
 * past the 24h TTL, flagged `stale`); callers refresh it in the background and
 * replace the cached copy on success. Corrupt JSON, an unknown schema version
 * or a malformed item is treated as a miss; storage failures are swallowed.
 */

import {
  getJsonPreference,
  preferenceKey,
  setJsonPreference,
  type PreferenceStorage,
} from "../core/preferences";
import type { City, Tag } from "../core/types";

export const CACHE_SCHEMA_VERSION = 1;
export const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
export const CITIES_CACHE_KEY = preferenceKey("cache:cities:v1");
export const TAGS_CACHE_KEY = preferenceKey("cache:tags:v1");

export interface LocalCacheEnvelope<T> {
  schemaVersion: number;
  savedAt: number;
  data: T[];
}

export interface LocalCacheHit<T> {
  data: T[];
  savedAt: number;
  /** True when `savedAt` is at least `CACHE_TTL_MS` old (still usable). */
  stale: boolean;
}

export interface LocalCacheOptions {
  now?: number;
  storage?: PreferenceStorage | null;
}

export function isCacheStale(savedAt: number, now: number = Date.now()): boolean {
  return now - savedAt >= CACHE_TTL_MS;
}

function decodeNamedItem(value: unknown): { id: string; name: string } | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (typeof record["id"] !== "string" || typeof record["name"] !== "string") return null;
  return { id: record["id"], name: record["name"] };
}

/** Keeps only the small catalog fields (never image data) for a City. */
export function decodeCityCacheItem(value: unknown): City | null {
  return decodeNamedItem(value);
}

/** Keeps only the small catalog fields (never image data) for a Tag. */
export function decodeTagCacheItem(value: unknown): Tag | null {
  return decodeNamedItem(value);
}

export function readLocalCache<T>(
  key: string,
  decodeItem: (value: unknown) => T | null,
  options: LocalCacheOptions = {},
): LocalCacheHit<T> | null {
  const raw = getJsonPreference(
    key,
    (value) => {
      if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
      const record = value as Record<string, unknown>;
      if (record["schemaVersion"] !== CACHE_SCHEMA_VERSION) return null;
      const savedAt = record["savedAt"];
      if (typeof savedAt !== "number" || !Number.isFinite(savedAt) || savedAt <= 0) return null;
      const data = record["data"];
      if (!Array.isArray(data)) return null;
      const items: T[] = [];
      for (const entry of data) {
        const decoded = decodeItem(entry);
        if (decoded === null) return null;
        items.push(decoded);
      }
      return { schemaVersion: CACHE_SCHEMA_VERSION, savedAt, data: items };
    },
    { storage: options.storage },
  );
  if (raw === null) return null;
  return {
    data: raw.data,
    savedAt: raw.savedAt,
    stale: isCacheStale(raw.savedAt, options.now ?? Date.now()),
  };
}

export function writeLocalCache<T>(
  key: string,
  data: readonly T[],
  options: LocalCacheOptions = {},
): boolean {
  const envelope: LocalCacheEnvelope<T> = {
    schemaVersion: CACHE_SCHEMA_VERSION,
    savedAt: options.now ?? Date.now(),
    data: [...data],
  };
  return setJsonPreference(key, envelope, { storage: options.storage });
}

export interface CacheRefreshOptions<T> {
  key: string;
  fetchItems: () => Promise<T[]>;
  onRefresh: (items: T[]) => void;
  onError?: (error: unknown) => void;
  now?: number;
  storage?: PreferenceStorage | null;
}

/**
 * Runs one background revalidation: fetches, hands fresh items to the caller,
 * then rewrites the cache. Failures are reported through `onError` (optional)
 * and never retried here; the existing cache entry stays intact.
 */
export async function refreshLocalCache<T>(options: CacheRefreshOptions<T>): Promise<boolean> {
  try {
    const items = await options.fetchItems();
    options.onRefresh(items);
    writeLocalCache(options.key, items, {
      now: options.now,
      storage: options.storage,
    });
    return true;
  } catch (error) {
    options.onError?.(error);
    return false;
  }
}
