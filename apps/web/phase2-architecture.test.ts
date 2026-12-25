import { expect, test } from "nsh/test";
import { createLifecycleScheduler } from "@gomate/app/lifecycle-scheduler";
import {
  createDiscoverStore,
  createMeStore,
  createPlacesStore,
  createRequestSequence,
  createSessionStore,
  createTripsStore,
} from "@gomate/app/stores";

test("request sequences invalidate older async work and reset advances the guard", () => {
  const sequence = createRequestSequence();
  const first = sequence.next();
  const second = sequence.next();
  expect(sequence.isCurrent(first)).toBe(false);
  expect(sequence.isCurrent(second)).toBe(true);
  sequence.reset();
  expect(sequence.isCurrent(second)).toBe(false);
});

test("session store shares its in-flight load and marks readiness once", async () => {
  const store = createSessionStore();
  let calls = 0;
  let resolve!: (value: { id: string } | null) => void;
  const getSession = () => {
    calls += 1;
    return new Promise<{ id: string } | null>((done) => {
      resolve = done;
    });
  };
  const first = store.load({ getSession });
  const second = store.load({ getSession });
  expect(first).toBe(second);
  expect(calls).toBe(1);
  resolve({ id: "user-1" });
  await first;
  expect(store.user()?.id).toBe("user-1");
  expect(store.ready()).toBe(true);
});

test("domain stores reset their owned state and invalidate pending work", () => {
  const trips = createTripsStore();
  const tripRequest = trips.sequence.next();
  trips.items.set([{ id: "trip-1" } as never]);
  trips.reset();
  expect(trips.items()).toEqual([]);
  expect(trips.sequence.isCurrent(tripRequest)).toBe(false);

  const places = createPlacesStore("shenzhen");
  places.selectedPlaceId.set("place-1");
  places.detail.set({ id: "place-1" } as never);
  places.resetDetail();
  expect(places.selectedPlaceId()).toBe(null);
  expect(places.detail()).toBe(null);

  const me = createMeStore("shenzhen");
  me.profile.set({ user_id: "user-1" } as never);
  me.draftNickname.set("Draft");
  me.reset();
  expect(me.profile()).toBe(null);
  expect(me.draftNickname()).toBe("");
  expect(me.cityId()).toBe(null);
});

test("me store owns profile save and verification workflows", async () => {
  const store = createMeStore("shenzhen");
  store.profile.set({ user_id: "user-1", nickname: "Old", bio: "" } as never);
  store.beginEdit();
  store.draftNickname.set("New");
  let patched = false;
  await store.saveProfile({
    getProfile: store.profile,
    uploadAvatar: async () => store.profile() as never,
    saveGeneratedAvatar: async () => store.profile() as never,
    deleteAvatar: async () => store.profile() as never,
    patchProfile: async (input) => {
      patched = input.nickname === "New";
      return { user_id: "user-1", nickname: input.nickname, bio: input.bio } as never;
    },
    onProfile: (next) => store.profile.set(next),
    isUnauthenticated: () => false,
    onUnauthenticated: () => undefined,
    errorText: () => "failed",
    savedText: "saved",
  });
  expect(patched).toBe(true);
  expect(store.editing()).toBe(false);
  expect(store.notice()).toBe("saved");

  let sends = 0;
  await store.sendVerification({
    send: async () => {
      sends += 1;
    },
    isAlreadyVerified: () => false,
    reloadProfile: async () => store.profile() as never,
    onProfile: (next) => store.profile.set(next),
    isRateLimited: () => null,
  });
  expect(sends).toBe(1);
  expect(store.verificationSent()).toBe(true);
  expect(store.verificationCooldown()).toBe(60);
});

test("discover store owns detail actions and guards their result", async () => {
  const store = createDiscoverStore();
  store.detail.set({ id: "activity-1" } as never);
  let refreshed = false;
  await store.runAction({
    kind: "join",
    run: async () => ({ id: "activity-1", going_count: 2 }) as never,
    isCurrent: (id) => id === "activity-1",
    errorText: () => "failed",
    isUnauthenticated: () => false,
    onUnauthenticated: () => undefined,
    shouldRefresh: () => false,
    refresh: async () => {
      refreshed = true;
    },
  });
  expect(store.detail()?.going_count).toBe(2);
  expect(refreshed).toBe(false);
  expect(store.busy()).toBe(false);
});

test("lifecycle scheduler emits transitions, recovery, and stops after disposal", () => {
  let state = "background";
  let online = false;
  const events: string[] = [];
  const scheduler = createLifecycleScheduler({
    readState: () => state,
    readNetworkOnline: () => online,
    onForeground: () => events.push("foreground"),
    onBackground: () => events.push("background"),
    onNetworkRecovery: () => events.push("recovery"),
    onState: (next) => events.push(`state:${next}`),
    intervalMs: undefined,
  });

  scheduler.update();
  state = "active";
  online = true;
  scheduler.update();
  state = "background";
  scheduler.update();
  scheduler.dispose();
  state = "active";
  scheduler.update();

  expect(events).toEqual([
    "state:background",
    "state:active",
    "foreground",
    "recovery",
    "state:background",
    "background",
  ]);
});
