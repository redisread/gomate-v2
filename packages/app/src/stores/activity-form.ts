/** Publish and edit activity form state and request orchestration. */

import { signal } from "nsh";
import type { PatchActivityInput, PublishActivityInput } from "../app/api";
import {
  buildActivityPatch,
  changedFieldLabels,
  draftFromActivity,
  emptyDraft,
  newRequestKey,
  validateActivityDraft,
  type ActivityDraft,
  type DraftError,
} from "../core/activity-form";
import { EDIT_COPY, errorMessage, PUBLISH_COPY } from "../core/messages";
import type { ActivityDetail, City, LocationPublic, Paged } from "../core/types";
import { createRequestSequence } from "./sequence";

export interface ActivityFormStoreOptions {
  ensureCities: () => Promise<City[]>;
  listLocations: (params: {
    cityId: string;
    cursor: string | null;
    limit: number;
  }) => Promise<Paged<LocationPublic>>;
  getActivity: (id: string) => Promise<ActivityDetail>;
  publishActivity: (input: PublishActivityInput) => Promise<ActivityDetail>;
  patchActivity: (id: string, input: PatchActivityInput) => Promise<ActivityDetail>;
  cityName: () => string;
  errorText: (error: unknown) => string;
  errorCode?: (error: unknown) => string | null;
  loadSession?: () => Promise<void>;
  hasSession?: () => boolean;
  ensureTags?: () => Promise<unknown> | void;
  onActivity?: (activity: ActivityDetail) => void;
  onUnauthenticated?: (nextPath: string) => void;
  onEditSaved?: (activity: ActivityDetail) => void;
  now?: () => number;
}

function defaultErrorText(error: unknown): string {
  return error instanceof Error ? error.message : "网络异常，请稍后重试";
}

export function createActivityFormStore(options: ActivityFormStoreOptions) {
  const draftTitle = signal("");
  const draftDescription = signal("");
  const draftLocationId = signal<string | null>(null);
  const draftType = signal("");
  const draftTagIds = signal<string[]>([]);
  const draftStartDate = signal("");
  const draftStartTime = signal("");
  const draftEndDate = signal("");
  const draftEndTime = signal("");
  const draftCapacity = signal("");
  const draftMultiStop = signal(false);

  const publishLocations = signal<LocationPublic[]>([]);
  const publishLocationsLoading = signal(false);
  const publishLocationsError = signal<string | null>(null);
  const publishLocationsLoaded = signal(false);
  const locationDialogOpen = signal(false);
  const locationDraft = signal<string | null>(null);
  const publishStep = signal<"form" | "review" | "done">("form");
  const publishBusy = signal(false);
  const publishError = signal<DraftError | null>(null);
  const publishResult = signal<ActivityDetail | null>(null);

  const editId = signal<string | null>(null);
  const editOriginal = signal<ActivityDetail | null>(null);
  const editLoading = signal(false);
  const editLoadError = signal<string | null>(null);
  const editStep = signal<"form" | "review">("form");
  const editBusy = signal(false);
  const editError = signal<DraftError | null>(null);
  const editErrorReload = signal(false);

  const locationsSequence = createRequestSequence();
  let publishRequest: { key: string; fingerprint: string } | null = null;

  function currentDraft(): ActivityDraft {
    return {
      title: draftTitle(),
      description: draftDescription(),
      locationId: draftLocationId(),
      type: draftType(),
      tagIds: draftTagIds(),
      startDate: draftStartDate(),
      startTime: draftStartTime(),
      endDate: draftEndDate(),
      endTime: draftEndTime(),
      capacity: draftCapacity(),
      isMultiStop: draftMultiStop(),
    };
  }

  function resetDraft(draft: ActivityDraft): void {
    draftTitle.set(draft.title);
    draftDescription.set(draft.description);
    draftLocationId.set(draft.locationId);
    draftType.set(draft.type);
    draftTagIds.set(draft.tagIds);
    draftStartDate.set(draft.startDate);
    draftStartTime.set(draft.startTime);
    draftEndDate.set(draft.endDate);
    draftEndTime.set(draft.endTime);
    draftCapacity.set(draft.capacity);
    draftMultiStop.set(draft.isMultiStop);
  }

  function toggleDraftTag(id: string): void {
    const current = draftTagIds();
    draftTagIds.set(
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  }

  function draftLocationLabel(): string {
    const id = draftLocationId();
    if (id === null) return PUBLISH_COPY.locationPlaceholder;
    const fromList = publishLocations().find((item) => item.id === id);
    if (fromList) return `${options.cityName()} · ${fromList.name}`;
    const original = editOriginal();
    if (original && original.primary_location.id === id) {
      return `${options.cityName()} · ${original.primary_location.name}`;
    }
    return id;
  }

  function errorCode(error: unknown): string | null {
    const provided = options.errorCode?.(error);
    if (provided !== undefined) return provided;
    const code = (error as { code?: unknown } | null)?.code;
    return typeof code === "string" ? code : null;
  }

  function errorText(error: unknown): string {
    return options.errorText?.(error) ?? defaultErrorText(error);
  }

  function isUnauthenticated(error: unknown): boolean {
    return errorCode(error) === "unauthenticated";
  }

  function isCurrentEdit(id: string): boolean {
    return editId() === id;
  }

  function editLockError(activity: ActivityDetail): string {
    if (activity.confirmed_at !== null) return EDIT_COPY.confirmedLocked;
    if (
      activity.lifecycle === "cancelled" ||
      activity.lifecycle === "ended" ||
      activity.lifecycle === "unformed"
    ) {
      return EDIT_COPY.terminalLocked;
    }
    return EDIT_COPY.notEditable;
  }

  async function ensurePublishedLocations(): Promise<void> {
    if (publishLocationsLoaded() || publishLocationsLoading()) return;
    const sequence = locationsSequence.next();
    publishLocationsLoading.set(true);
    publishLocationsError.set(null);
    try {
      const cities = await options.ensureCities();
      const cityId = cities[0]?.id ?? null;
      if (!cityId) throw new Error("no-city");
      const items: LocationPublic[] = [];
      let cursor: string | null = null;
      for (let page = 0; page < 5; page += 1) {
        const result = await options.listLocations({ cityId, cursor, limit: 50 });
        items.push(...result.items);
        cursor = result.next_cursor;
        if (cursor === null) break;
      }
      if (!locationsSequence.isCurrent(sequence)) return;
      publishLocations.set(items);
      publishLocationsLoaded.set(true);
    } catch (error) {
      if (locationsSequence.isCurrent(sequence)) publishLocationsError.set(errorText(error));
    } finally {
      if (locationsSequence.isCurrent(sequence)) publishLocationsLoading.set(false);
    }
  }

  function openLocationPicker(): void {
    if (editKeyLocked()) return;
    locationDraft.set(draftLocationId());
    locationDialogOpen.set(true);
    if (!publishLocationsLoaded()) void ensurePublishedLocations();
  }

  function applyLocationPicker(): void {
    const id = locationDraft();
    if (id === null) return;
    draftLocationId.set(id);
    locationDialogOpen.set(false);
  }

  function startPublish(): void {
    publishStep.set("form");
    publishBusy.set(false);
    publishError.set(null);
    publishResult.set(null);
    publishRequest = null;
    locationDialogOpen.set(false);
    editOriginal.set(null);
    resetDraft(emptyDraft());
    void ensurePublishedLocations();
    void options.ensureTags?.();
  }

  function nextPublishStep(): void {
    const checked = validateActivityDraft(currentDraft(), "Asia/Shanghai", options.now?.());
    if (!checked.ok) {
      publishError.set(checked.error);
      return;
    }
    publishError.set(null);
    publishStep.set("review");
  }

  function publishFailureCopy(code: string): DraftError {
    if (code === "invalid_schedule") {
      return { title: "活动时间设置不正确", hint: PUBLISH_COPY.scheduleHint };
    }
    if (code === "location_not_available") {
      return { title: errorMessage(code), hint: "主地点当前不可发布，请重新选择。" };
    }
    if (code === "unknown_tag") {
      return { title: errorMessage(code), hint: "请返回修改标签后再发布。" };
    }
    if (code === "validation_failed") {
      return { title: errorMessage(code), hint: "请返回修改后再发布。" };
    }
    if (code === "request_key_conflict") {
      return { title: errorMessage(code), hint: "请重试发布。" };
    }
    return { title: errorMessage(code), hint: "" };
  }

  async function submitPublish(): Promise<void> {
    if (publishBusy()) return;
    const checked = validateActivityDraft(currentDraft(), "Asia/Shanghai", options.now?.());
    if (!checked.ok) {
      publishError.set(checked.error);
      publishStep.set("form");
      return;
    }
    const value = checked.value;
    const fingerprint = JSON.stringify(value);
    if (publishRequest === null || publishRequest.fingerprint !== fingerprint) {
      publishRequest = { key: newRequestKey(), fingerprint };
    }
    publishBusy.set(true);
    publishError.set(null);
    try {
      const created = await options.publishActivity({
        request_key: publishRequest.key,
        title: value.title,
        description: value.description,
        primary_location_id: value.primary_location_id,
        type: value.type,
        tag_ids: value.tag_ids,
        starts_at: value.starts_at,
        ends_at: value.ends_at,
        capacity: value.capacity,
        is_multi_stop: value.is_multi_stop,
      });
      options.onActivity?.(created);
      publishResult.set(created);
      publishRequest = null;
      publishStep.set("done");
    } catch (error) {
      if (isUnauthenticated(error)) {
        options.onUnauthenticated?.("/activities/new");
        return;
      }
      if (errorCode(error) !== null) {
        const code = errorCode(error)!;
        publishError.set(publishFailureCopy(code));
        if (code === "request_key_conflict") publishRequest = null;
      } else {
        publishError.set({ title: PUBLISH_COPY.networkTitle, hint: PUBLISH_COPY.networkHint });
      }
    } finally {
      publishBusy.set(false);
    }
  }

  async function loadEdit(id: string): Promise<void> {
    editId.set(id);
    editStep.set("form");
    editLoading.set(true);
    editLoadError.set(null);
    editError.set(null);
    editErrorReload.set(false);
    editBusy.set(false);
    editOriginal.set(null);
    resetDraft(emptyDraft());
    try {
      const current = await options.getActivity(id);
      if (!isCurrentEdit(id)) return;
      options.onActivity?.(current);
      const viewer = current.viewer;
      if (viewer === null || viewer.role !== "host") {
        if (viewer === null) {
          await options.loadSession?.();
          if (!isCurrentEdit(id)) return;
          if (options.hasSession?.() ?? true) editLoadError.set(EDIT_COPY.notHost);
        } else {
          editLoadError.set(EDIT_COPY.notHost);
        }
        return;
      }
      if (viewer.can_edit !== true) {
        editLoadError.set(editLockError(current));
        return;
      }
      editOriginal.set(current);
      resetDraft(draftFromActivity(current));
      void ensurePublishedLocations();
      void options.ensureTags?.();
    } catch (error) {
      if (!isCurrentEdit(id)) return;
      editLoadError.set(errorCode(error) === "not_found" ? EDIT_COPY.notFound : errorText(error));
    } finally {
      if (isCurrentEdit(id)) editLoading.set(false);
    }
  }

  function editTimezone(): string {
    return editOriginal()?.timezone || "Asia/Shanghai";
  }

  function editKeyLocked(): boolean {
    const original = editOriginal();
    return original !== null && original.going_count > 1;
  }

  function nextEditStep(): void {
    const original = editOriginal();
    if (original === null) return;
    const checked = validateActivityDraft(currentDraft(), editTimezone(), options.now?.());
    if (!checked.ok) {
      editError.set(checked.error);
      editErrorReload.set(false);
      return;
    }
    if (changedFieldLabels(original, checked.value).length === 0) {
      editError.set({ title: EDIT_COPY.noChanges, hint: EDIT_COPY.noChangesHint });
      editErrorReload.set(false);
      return;
    }
    editError.set(null);
    editErrorReload.set(false);
    editStep.set("review");
  }

  async function reloadEdit(): Promise<void> {
    const id = editId();
    if (id === null) return;
    try {
      const fresh = await options.getActivity(id);
      if (!isCurrentEdit(id)) return;
      options.onActivity?.(fresh);
      if (fresh.viewer?.role !== "host") {
        editOriginal.set(null);
        editLoadError.set(EDIT_COPY.notHost);
        return;
      }
      if (fresh.viewer.can_edit !== true) {
        editOriginal.set(null);
        editLoadError.set(editLockError(fresh));
        return;
      }
      editOriginal.set(fresh);
      editError.set(null);
      editErrorReload.set(false);
    } catch (error) {
      editError.set({
        title: errorCode(error) !== null ? errorMessage(errorCode(error)!) : EDIT_COPY.networkTitle,
        hint: errorCode(error) !== null ? "" : EDIT_COPY.networkHint,
      });
    }
  }

  async function handleEditFailure(error: unknown, original: ActivityDetail): Promise<void> {
    const code = errorCode(error);
    if (code === "unauthenticated") {
      options.onUnauthenticated?.(`/activities/${encodeURIComponent(original.id)}/edit`);
      return;
    }
    if (code === "plan_changed") {
      editError.set({ title: EDIT_COPY.planChangedTitle, hint: EDIT_COPY.planChangedHint });
      editErrorReload.set(true);
      try {
        const fresh = await options.getActivity(original.id);
        if (!isCurrentEdit(original.id)) return;
        options.onActivity?.(fresh);
        if (fresh.viewer?.role === "host" && fresh.viewer.can_edit === true) {
          editOriginal.set(fresh);
        } else {
          editOriginal.set(null);
          if (fresh.viewer?.role !== "host") editLoadError.set(EDIT_COPY.notHost);
          else editLoadError.set(editLockError(fresh));
        }
      } catch {
        // The user can still press 重新核对 to reload.
      }
      return;
    }
    if (code === "activity_locked") {
      editError.set({ title: EDIT_COPY.lockedTitle, hint: EDIT_COPY.lockedHint });
      editErrorReload.set(true);
      return;
    }
    if (code === "capacity_below_going") {
      const going = original.going_count;
      editError.set({ title: EDIT_COPY.capacityTitle(going), hint: EDIT_COPY.capacityHint(going) });
      editErrorReload.set(true);
      return;
    }
    if (code === "activity_terminal") {
      editError.set({ title: EDIT_COPY.lockedTitle, hint: EDIT_COPY.terminalLocked });
      editErrorReload.set(true);
      return;
    }
    if (code === "invalid_schedule") {
      editError.set({ title: errorMessage(code), hint: PUBLISH_COPY.scheduleHint });
      editErrorReload.set(false);
      return;
    }
    editError.set({ title: errorMessage(code ?? ""), hint: "" });
    editErrorReload.set(code === "not_found");
  }

  async function submitEdit(): Promise<void> {
    const original = editOriginal();
    if (original === null || editBusy()) return;
    const checked = validateActivityDraft(currentDraft(), editTimezone(), options.now?.());
    if (!checked.ok) {
      editError.set(checked.error);
      editErrorReload.set(false);
      editStep.set("form");
      return;
    }
    const patch = buildActivityPatch(original, checked.value);
    if (Object.keys(patch).length <= 1) {
      editError.set({ title: EDIT_COPY.noChanges, hint: EDIT_COPY.noChangesHint });
      editStep.set("form");
      return;
    }
    editBusy.set(true);
    editError.set(null);
    editErrorReload.set(false);
    try {
      const updated = await options.patchActivity(original.id, patch);
      options.onActivity?.(updated);
      options.onEditSaved?.(updated);
    } catch (error) {
      if (errorCode(error) !== null) await handleEditFailure(error, original);
      else editError.set({ title: EDIT_COPY.networkTitle, hint: EDIT_COPY.networkHint });
    } finally {
      editBusy.set(false);
    }
  }

  return {
    draftTitle,
    draftDescription,
    draftLocationId,
    draftType,
    draftTagIds,
    draftStartDate,
    draftStartTime,
    draftEndDate,
    draftEndTime,
    draftCapacity,
    draftMultiStop,
    publishLocations,
    publishLocationsLoading,
    publishLocationsError,
    publishLocationsLoaded,
    locationDialogOpen,
    locationDraft,
    publishStep,
    publishBusy,
    publishError,
    publishResult,
    editId,
    editOriginal,
    editLoading,
    editLoadError,
    editStep,
    editBusy,
    editError,
    editErrorReload,
    locationsSequence,
    currentDraft,
    resetDraft,
    toggleDraftTag,
    draftLocationLabel,
    ensurePublishedLocations,
    openLocationPicker,
    applyLocationPicker,
    startPublish,
    nextPublishStep,
    submitPublish,
    loadEdit,
    editTimezone,
    editKeyLocked,
    nextEditStep,
    reloadEdit,
    handleEditFailure,
    submitEdit,
  };
}

export type ActivityFormStore = ReturnType<typeof createActivityFormStore>;
