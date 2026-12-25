import { signal } from "nsh";
import { CatalogCache } from "../local/local-lifecycle";
import { getCities, getTags } from "../app/api";
import {
  CITIES_CACHE_KEY,
  decodeCityCacheItem,
  decodeTagCacheItem,
  readLocalCache,
  TAGS_CACHE_KEY,
} from "../local/local-cache";
import type { PreferenceStorage } from "../core/preferences";
import type { City, Tag } from "../core/types";

export interface CatalogStoreOptions {
  now: () => number;
  storage?: PreferenceStorage | null;
}

export function createCatalogStore(options: CatalogStoreOptions) {
  const cachedCities = readLocalCache<City>(CITIES_CACHE_KEY, decodeCityCacheItem, {
    now: options.now(),
    storage: options.storage,
  });
  const cities = signal<City[]>(cachedCities?.data ?? []);
  const citiesLoaded = signal(cachedCities !== null);
  const citiesError = signal<string | null>(null);
  const cachedTags = readLocalCache<Tag>(TAGS_CACHE_KEY, decodeTagCacheItem, {
    now: options.now(),
    storage: options.storage,
  });
  const tags = signal<Tag[]>(cachedTags?.data ?? []);
  const tagsLoaded = signal(cachedTags !== null);
  const cache = new CatalogCache({
    now: options.now,
    cities,
    citiesLoaded,
    citiesError,
    tags,
    tagsLoaded,
    fetchCities: getCities,
    fetchTags: getTags,
    citiesFromCache: cachedCities !== null,
    tagsFromCache: cachedTags !== null,
    storage: options.storage,
  });

  return { cities, citiesLoaded, citiesError, tags, tagsLoaded, cache };
}

export type CatalogStore = ReturnType<typeof createCatalogStore>;
