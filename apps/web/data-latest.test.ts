import { expect, test } from "nsh/test";
import { createLatest } from "@gomate/app/data/latest";
import { createDiscoverLoader } from "@gomate/app/data/discover";
import { createPlaceLoader, createPlacesLoader } from "@gomate/app/data/places";
import type { Route } from "@gomate/app/routes";
import type { ActivityPublic, City, LocationPublic, Paged } from "@gomate/app/types";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test("latest: out-of-order responses keep only the newest request", async () => {
  const latest = createLatest();
  const first = deferred<string>();
  const second = deferred<string>();
  const firstRun = latest.run(() => first.promise);
  const secondRun = latest.run(() => second.promise);

  second.resolve("new");
  expect(await secondRun).toEqual({ status: "ok", value: "new" });
  first.resolve("old");
  expect(await firstRun).toEqual({ status: "superseded" });
});

test("latest: a newer run aborts the previous signal and rejects silently", async () => {
  const latest = createLatest();
  let aborted = false;
  const first = deferred<string>();
  const firstRun = latest.run((signal) => {
    signal.addEventListener("abort", () => {
      aborted = true;
      first.reject(new Error("aborted"));
    });
    return first.promise;
  });
  const secondRun = latest.run(async () => "fresh");

  expect(await secondRun).toEqual({ status: "ok", value: "fresh" });
  expect(await firstRun).toEqual({ status: "superseded" });
  expect(aborted).toBe(true);
});

test("latest: an aborted request never reports an error", async () => {
  const latest = createLatest();
  const pending = deferred<string>();
  const firstRun = latest.run(
    (signal) =>
      new Promise<string>((resolve, reject) => {
        pending.promise.then(resolve, reject);
        signal.addEventListener("abort", () => reject(new Error("AbortError")));
      }),
  );
  const second = latest.run(async () => "fresh");
  expect(await second).toEqual({ status: "ok", value: "fresh" });
  expect(await firstRun).toEqual({ status: "superseded" });
});

test("latest: errors are reported as-is, and the guard is reusable afterwards", async () => {
  const latest = createLatest();
  const failure = new Error("network down");
  expect(await latest.run(async () => Promise.reject(failure))).toEqual({
    status: "error",
    error: failure,
  });
  expect(await latest.run(async () => 7)).toEqual({ status: "ok", value: 7 });
});

test("latest: synchronous throws are reported as errors", async () => {
  const latest = createLatest();
  const failure = new Error("boom");
  const throwing = (() => {
    throw failure;
  }) as unknown as (signal: AbortSignal) => Promise<never>;
  expect(await latest.run(throwing)).toEqual({ status: "error", error: failure });
});

const discoverRoute: Route = { name: "discover", cityId: "city-1", type: null, tagIds: [] };
const placesRoute: Route = {
  name: "places",
  cityId: "city-1",
  q: "",
  type: null,
  tagIds: [],
  hasOpen: false,
};

function activity(id: string): ActivityPublic {
  return { id } as ActivityPublic;
}

function location(id: string): LocationPublic {
  return { id } as LocationPublic;
}

test("discover loader: a slow earlier page cannot overwrite the newest filter result", async () => {
  const first = deferred<Paged<ActivityPublic>>();
  const second = deferred<Paged<ActivityPublic>>();
  const calls: AbortSignal[] = [];
  const loader = createDiscoverLoader({
    route: () => discoverRoute,
    catalog: {
      ensureCities: async () => [{ id: "city-1" } as City],
      ensureTags: () => undefined,
    },
    currentCityId: () => "city-1",
    listActivities: (_params, signal) => {
      calls.push(signal!);
      return calls.length === 1 ? first.promise : second.promise;
    },
    errorText: () => "failed",
    pageLimit: 20,
  });

  const older = loader.load(true);
  const newer = loader.load(true);
  expect(calls[0]!.aborted).toBe(true);
  second.resolve({ items: [activity("new")], next_cursor: "next" });
  await newer;
  first.resolve({ items: [activity("old")], next_cursor: null });
  await older;

  expect(loader.items().map((item) => item.id)).toEqual(["new"]);
  expect(loader.cursor()).toBe("next");
  expect(loader.loading()).toBe(false);
  expect(loader.error()).toBe(null);
});

test("places loader: errors use the caller message and keep loading flags consistent", async () => {
  const loader = createPlacesLoader({
    route: () => placesRoute,
    catalog: { ensureCities: async () => [] },
    currentCityId: () => null,
    listLocations: async () => Promise.reject(new Error("offline")),
    errorText: () => "网络异常，请稍后重试",
    pageLimit: 20,
  });
  await loader.load(true);
  expect(loader.error()).toBe("网络异常，请稍后重试");
  expect(loader.loading()).toBe(false);
  expect(loader.loadingMore()).toBe(false);
});

test("place loader: detail and activities stop writing once the place is no longer shown", async () => {
  let shown = true;
  const pendingDetail = deferred<LocationPublic>();
  const loader = createPlaceLoader({
    listActivities: async () => ({ items: [], next_cursor: null }),
    getLocation: () => pendingDetail.promise,
    placeShown: () => shown,
    errorText: () => "failed",
    pageLimit: 20,
  });
  const loading = loader.loadPlace("place-1");
  shown = false;
  pendingDetail.resolve(location("place-1"));
  await loading;
  expect(loader.detail()).toBe(null);
  expect(loader.loading()).toBe(true);
});
