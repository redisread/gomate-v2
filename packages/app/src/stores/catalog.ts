import { signal } from "nsh";
import { CatalogCache, type CatalogCacheOptions } from "../local-lifecycle";
import { getCities, getTags } from "../api";
import {
  CITIES_CACHE_KEY,
  decodeCityCacheItem,
  decodeTagCacheItem,
  readLocalCache,
  TAGS_CACHE_KEY,
} from "../local-cache";
import type { City, Tag } from "../types";

export function createCatalogStore(options: Pick<CatalogCacheOptions, "now">) {
  const cachedCities = readLocalCache<City>(CITIES_CACHE_KEY, decodeCityCacheItem, {
    now: options.now(),
  });
  const cities = signal<City[]>(cachedCities?.data ?? []);
  const citiesLoaded = signal(cachedCities !== null);
  const citiesError = signal<string | null>(null);
  const cachedTags = readLocalCache<Tag>(TAGS_CACHE_KEY, decodeTagCacheItem, {
    now: options.now(),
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
  });

  return { cities, citiesLoaded, citiesError, tags, tagsLoaded, cache };
}
