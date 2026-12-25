import { expect, test } from "nsh/test";
import { createLifecycleScheduler } from "@gomate/app/lifecycle-scheduler";
import {
  createActivityFormStore,
  createDiscoverStore,
  createMeStore,
  createPlacesStore,
  createRequestSequence,
  createSessionStore,
  createTripsStore,
} from "@gomate/app/stores";
import { emptyDraft } from "@gomate/app/activity-form";
import type { ActivityDetail } from "@gomate/app/types";
import type { ActivityFormStoreOptions } from "@gomate/app/stores";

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

function activityFormOptions(
  overrides: Partial<ActivityFormStoreOptions> = {},
): ActivityFormStoreOptions {
  return {
    ensureCities: async () => [{ id: "city-1" }] as never,
    listLocations: async () => ({ items: [], next_cursor: null }),
    getActivity: async () => ({}) as never,
    publishActivity: async () => ({}) as never,
    patchActivity: async () => ({}) as never,
    cityName: () => "深圳",
    errorText: () => "网络异常，请稍后重试",
    now: () => Date.parse("2026-12-01T00:00:00.000Z"),
    ...overrides,
  };
}

function editableActivity(overrides: Partial<ActivityDetail> = {}): ActivityDetail {
  return {
    id: "activity-1",
    title: "旧标题",
    description: "旧说明",
    primary_location: { id: "location-1", name: "旧地点" },
    type: "travel",
    tags: [],
    starts_at: "2099-12-01T08:00:00.000Z",
    ends_at: "2099-12-01T10:00:00.000Z",
    capacity: 4,
    is_multi_stop: false,
    timezone: "Asia/Shanghai",
    plan_revision: 1,
    going_count: 1,
    confirmed_at: null,
    lifecycle: "pending_confirmation",
    viewer: { role: "host", can_edit: true } as never,
    ...overrides,
  } as ActivityDetail;
}

test("activity form store owns location picker state and paged location loading", async () => {
  const cursors: (string | null)[] = [];
  const store = createActivityFormStore(
    activityFormOptions({
      listLocations: async ({ cursor }) => {
        cursors.push(cursor);
        return cursor === null
          ? { items: [{ id: "location-1", name: "南头古城" }] as never, next_cursor: "next" }
          : { items: [{ id: "location-2", name: "中山公园" }] as never, next_cursor: null };
      },
    }),
  );

  await store.ensurePublishedLocations();
  expect(cursors).toEqual([null, "next"]);
  expect(store.publishLocations()).toHaveLength(2);
  store.draftLocationId.set("location-1");
  expect(store.draftLocationLabel()).toBe("深圳 · 南头古城");

  store.openLocationPicker();
  expect(store.locationDialogOpen()).toBe(true);
  store.locationDraft.set("location-2");
  store.applyLocationPicker();
  expect(store.draftLocationId()).toBe("location-2");
  expect(store.locationDialogOpen()).toBe(false);

  store.editOriginal.set(editableActivity({ going_count: 2 }));
  store.openLocationPicker();
  expect(store.locationDialogOpen()).toBe(false);
});

test("activity form store validates publish drafts and reuses request keys for retries", async () => {
  const keys: string[] = [];
  let attempts = 0;
  const created = editableActivity({ id: "created-1" });
  const store = createActivityFormStore(
    activityFormOptions({
      publishActivity: async (input) => {
        keys.push(input.request_key);
        attempts += 1;
        if (attempts === 1) throw new Error("offline");
        return created;
      },
    }),
  );
  store.resetDraft({
    ...emptyDraft(),
    title: "  周末散步  ",
    locationId: "location-1",
    type: "travel",
    startDate: "2099-12-01",
    startTime: "16:00",
    endDate: "2099-12-01",
    endTime: "18:00",
    capacity: "4",
  });

  store.nextPublishStep();
  expect(store.publishStep()).toBe("review");
  await store.submitPublish();
  expect(store.publishError()?.title).toBe("网络异常");
  await store.submitPublish();

  expect(keys).toHaveLength(2);
  expect(keys[0]).toBe(keys[1]);
  expect(store.publishStep()).toBe("done");
  expect(store.publishResult()?.id).toBe("created-1");
});

test("activity form store reloads optimistic-lock edits and submits a minimal patch", async () => {
  const original = editableActivity();
  const fresh = editableActivity({ plan_revision: 2, description: "服务器说明" });
  let reads = 0;
  let submittedPatch: { plan_revision: number; title?: string } | null = null;
  const saved = editableActivity({ title: "新标题", plan_revision: 3 });
  const store = createActivityFormStore(
    activityFormOptions({
      getActivity: async () => {
        reads += 1;
        return reads === 1 ? original : fresh;
      },
      patchActivity: async (_id, patch) => {
        submittedPatch = patch;
        if (reads === 1) throw { code: "plan_changed" };
        return saved;
      },
    }),
  );

  await store.loadEdit(original.id);
  store.draftTitle.set("新标题");
  await store.submitEdit();

  expect(submittedPatch).toMatchObject({ plan_revision: 1, title: "新标题" });
  expect(store.editErrorReload()).toBe(true);
  expect(store.editOriginal()?.plan_revision).toBe(2);

  await store.submitEdit();
  expect(submittedPatch).toMatchObject({ plan_revision: 2, title: "新标题" });
  expect(store.editError()).toBe(null);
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
