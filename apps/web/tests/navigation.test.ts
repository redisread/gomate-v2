import { expect, test } from "nsh/test";
import { createNavigationStore } from "@gomate/app/stores";
import type { Route } from "@gomate/app/navigation";

const discover: Route = { name: "discover", cityId: "sz", type: null, tagIds: [] };

function activity(id: string): Route {
  return { name: "activity", id };
}

test("navigation keeps URL writes injectable and normalizes the initial route", () => {
  const writes: Array<{ path: string; history: "push" | "replace" }> = [];
  const store = createNavigationStore({
    initialRoute: { name: "places", cityId: "sz" },
    writeUrl: (path, history) => writes.push({ path, history }),
  });

  expect(store.route()).toEqual({
    name: "places",
    cityId: "sz",
    q: "",
    type: null,
    tagIds: [],
    hasOpen: false,
    placeId: null,
  });

  store.navigate(activity("a1"));
  expect(writes).toEqual([{ path: "/activities/a1", history: "push" }]);
  store.navigate({ name: "messages" }, true, { history: "replace" });
  expect(writes.at(-1)).toEqual({ path: "/messages", history: "replace" });
});

test("navigation calls the transition hook after committing a route", () => {
  const transitions: Array<{ next: Route; previous: Route }> = [];
  const store = createNavigationStore({
    initialRoute: discover,
    onNavigate: (next, previous) => transitions.push({ next, previous }),
  });

  store.navigate(activity("a1"));

  expect(transitions).toEqual([{ next: activity("a1"), previous: discover }]);
  expect(store.route()).toEqual(activity("a1"));
});

test("navigation preserves the capped back stack rules", () => {
  let context = { activityId: null as string | null, placeId: null as string | null };
  const store = createNavigationStore({ initialRoute: discover, getBackContext: () => context });

  context = { activityId: "a1", placeId: null };
  store.navigate(activity("a1"));
  store.navigate({ name: "conversation", id: "c1" });
  expect(store.backStack()).toEqual([
    { route: discover, activityId: "a1", placeId: null },
    { route: activity("a1"), activityId: "a1", placeId: null },
  ]);

  // A top-level route starts a fresh stack, and browser-style URL changes do too.
  store.navigate({ name: "messages" });
  expect(store.backStack()).toEqual([]);
  store.navigate(activity("a2"), false);
  expect(store.backStack()).toEqual([]);

  // Identity routes also clear the stack. Secondary routes reached from them do
  // not record the identity page as a back destination.
  store.navigate({ name: "login", next: "/activities/a2", mode: "sign-in" });
  store.navigate(activity("a3"));
  expect(store.backStack()).toEqual([]);

  // A repeated path in the stack truncates the loop instead of adding another entry.
  store.navigate({ name: "conversation", id: "c2" });
  store.navigate(activity("a3"));
  expect(store.backStack().map((entry) => entry.route)).toEqual([]);

  const many = createNavigationStore({ initialRoute: discover });
  for (let index = 0; index < 35; index++) many.navigate(activity(`a${index}`));
  expect(many.backStack()).toHaveLength(30);
  expect(many.backStack()[0]?.route).toEqual(activity("a4"));
});

test("goBack uses the latest matching entry, replaces the URL, and returns context", () => {
  const writes: Array<{ path: string; history: "push" | "replace" }> = [];
  const store = createNavigationStore({
    initialRoute: discover,
    getBackContext: () => ({ activityId: "a1", placeId: "p1" }),
    writeUrl: (path, history) => writes.push({ path, history }),
  });

  store.navigate(activity("a1"));
  store.navigate({ name: "conversation", id: "c1" });
  const target = store.goBack(discover);

  expect(target).toEqual({ route: activity("a1"), activityId: "a1", placeId: "p1" });
  expect(store.route()).toEqual(activity("a1"));
  expect(store.backStack()).toEqual([{ route: discover, activityId: "a1", placeId: "p1" }]);
  expect(writes.at(-1)).toEqual({ path: "/activities/a1", history: "replace" });

  const secondTarget = store.goBack({ name: "messages" });
  expect(secondTarget).toEqual({ route: discover, activityId: "a1", placeId: "p1" });
  expect(store.route()).toEqual(discover);
  expect(store.backStack()).toEqual([]);

  const fallback = store.goBack({ name: "messages" });
  expect(fallback).toBe(null);
  expect(store.route()).toEqual({ name: "messages" });
  expect(writes.at(-1)).toEqual({ path: "/messages", history: "replace" });
});

test("navigation resets share and poster coordination on every route change", () => {
  const store = createNavigationStore({ initialRoute: discover });
  store.openShare();
  store.shareError.set("copy failed");
  store.openPlaceShare();
  store.placeShareError.set("share failed");
  const generation = store.beginPoster();
  store.setPosterStatus(generation, "ready");

  store.navigate(activity("a1"));

  expect(store.shareOpen()).toBe(false);
  expect(store.shareError()).toBe(null);
  expect(store.placeShareOpen()).toBe(false);
  expect(store.placeShareError()).toBe(null);
  expect(store.posterOpen()).toBe(false);
  expect(store.posterStatus()).toBe(null);
  expect(store.isCurrentPosterGeneration(generation)).toBe(false);
});

test("poster generations ignore results from canceled previews", () => {
  const store = createNavigationStore({ initialRoute: discover });
  const first = store.beginPoster();
  const second = store.beginPoster();

  expect(store.setPosterStatus(first, "stale")).toBe(false);
  expect(store.setPosterState(first, { kind: "error", message: "stale" })).toBe(false);
  expect(store.setPosterStatus(second, "ready")).toBe(true);
  expect(store.posterStatus()).toBe("ready");

  store.closePoster();
  expect(store.setPosterStatus(second, "late")).toBe(false);
  expect(store.posterOpen()).toBe(false);
});

test("URL adapter failures do not prevent route transitions", () => {
  const store = createNavigationStore({
    initialRoute: discover,
    writeUrl: () => {
      throw new Error("no address bar");
    },
  });

  expect(() => store.navigate(activity("a1"))).not.toThrow();
  expect(store.route()).toEqual(activity("a1"));
});
