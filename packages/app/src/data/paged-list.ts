/**
 * City-scoped paged public list shared by Discover and Places. Owns the list
 * signals, the "latest request wins" guard, city fallback and id dedupe; the
 * caller supplies the route name and the route-specific page request.
 */

import { signal } from "nsh";
import type { Route } from "../routes";
import type { City, Paged } from "../types";
import { createLatest } from "./latest";

export interface PagedListCatalog {
  ensureCities(): Promise<City[]>;
}

export interface PagedListDeps<R extends Route["name"], T> {
  route: () => Route;
  routeName: R;
  cityId: (route: Extract<Route, { name: R }>) => string | null;
  catalog: PagedListCatalog;
  currentCityId: () => string | null;
  errorText: (error: unknown) => string;
  fetchPage: (
    route: Extract<Route, { name: R }>,
    query: { cityId: string; cursor: string | null },
    signal: AbortSignal,
  ) => Promise<Paged<T>>;
  onLoaded?: () => void;
}

export function createPagedListLoader<R extends Route["name"], T extends { id: string }>(
  deps: PagedListDeps<R, T>,
) {
  const routeName = deps.routeName;
  const items = signal<T[]>([]);
  const cursor = signal<string | null>(null);
  const loading = signal(false);
  const loadingMore = signal(false);
  const error = signal<string | null>(null);
  const latest = createLatest();

  async function load(reset: boolean, cityOverride?: string | null): Promise<void> {
    const cur = deps.route();
    if (cur.name !== routeName) return;
    if (reset) {
      loading.set(true);
      loadingMore.set(false);
      error.set(null);
      items.set([]);
      cursor.set(null);
    } else {
      loadingMore.set(true);
      error.set(null);
    }
    const result = await latest.run(async (runSignal) => {
      const route = cur as Extract<Route, { name: R }>;
      let cityId = cityOverride !== undefined ? cityOverride : deps.cityId(route);
      if (!cityId) {
        const list = await deps.catalog.ensureCities();
        if (runSignal.aborted) return null;
        cityId = deps.currentCityId() ?? list[0]?.id ?? null;
      } else {
        void deps.catalog.ensureCities().catch(() => undefined);
      }
      if (!cityId) return null;
      return await deps.fetchPage(route, { cityId, cursor: reset ? null : cursor() }, runSignal);
    });
    if (result.status === "superseded") return;
    if (result.status === "error") {
      error.set(deps.errorText(result.error));
    } else if (result.value === null) {
      error.set("暂无可浏览的城市");
    } else if (deps.route().name === routeName) {
      const page = result.value;
      if (reset) {
        items.set(page.items);
      } else {
        const seen = new Set(items().map((item) => item.id));
        items.set([...items(), ...page.items.filter((item) => !seen.has(item.id))]);
      }
      cursor.set(page.next_cursor);
      deps.onLoaded?.();
    }
    loading.set(false);
    loadingMore.set(false);
  }

  return { items, cursor, loading, loadingMore, error, load };
}
