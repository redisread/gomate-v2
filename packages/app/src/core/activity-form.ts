/**
 * Activity publish/edit draft rules (contract §3.2, H01/H04/H11/H12):
 * form state -> validated payload, edit diff, and idempotency keys.
 */

import type { PatchActivityInput } from "../app/api";
import { localDateTimeInput, localDateTimeToIso } from "./format";
import { PUBLISH_COPY } from "./messages";
import type { ActivityDetail } from "./types";

export interface ActivityDraft {
  title: string;
  description: string;
  locationId: string | null;
  type: string;
  tagIds: string[];
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  capacity: string;
  isMultiStop: boolean;
}

export interface DraftError {
  title: string;
  hint: string;
}

export interface ValidDraft {
  title: string;
  description: string;
  primary_location_id: string;
  type: string;
  tag_ids: string[];
  starts_at: string;
  ends_at: string;
  capacity: number;
  is_multi_stop: boolean;
}

export function emptyDraft(): ActivityDraft {
  return {
    title: "",
    description: "",
    locationId: null,
    type: "",
    tagIds: [],
    startDate: "",
    startTime: "",
    endDate: "",
    endTime: "",
    capacity: "",
    isMultiStop: false,
  };
}

export function draftFromActivity(activity: ActivityDetail): ActivityDraft {
  const timezone = activity.timezone || "Asia/Shanghai";
  const start = localDateTimeInput(activity.starts_at, timezone);
  const end = localDateTimeInput(activity.ends_at, timezone);
  return {
    title: activity.title,
    description: activity.description,
    locationId: activity.primary_location.id,
    type: activity.type,
    tagIds: activity.tags.map((tag) => tag.id),
    startDate: start.date,
    startTime: start.time,
    endDate: end.date,
    endTime: end.time,
    capacity: String(activity.capacity),
    isMultiStop: activity.is_multi_stop,
  };
}

function normalizeTitle(value: string): string {
  return value.trim().normalize("NFC");
}

function normalizeDescription(value: string): string {
  return value.replace(/\s+$/u, "");
}

export function validateActivityDraft(
  draft: ActivityDraft,
  timezone: string,
  nowMs: number = Date.now(),
): { ok: true; value: ValidDraft } | { ok: false; error: DraftError } {
  const title = normalizeTitle(draft.title);
  if (title.length === 0) {
    return {
      ok: false,
      error: { title: "请填写活动标题", hint: "起个标题，让别人一眼知道要去玩什么。" },
    };
  }
  if (title.length > 60) {
    return {
      ok: false,
      error: { title: "活动标题不能超过 60 字", hint: "标题控制在 60 字以内，简短一点更醒目。" },
    };
  }

  const description = normalizeDescription(draft.description);
  if (description.length > 2000) {
    return {
      ok: false,
      error: {
        title: `${PUBLISH_COPY.descriptionLabel}不能超过 2000 字`,
        hint: `${PUBLISH_COPY.descriptionLabel}超过 2000 字啦，稍微精简一下吧。`,
      },
    };
  }

  if (draft.locationId === null || draft.locationId.length === 0) {
    return {
      ok: false,
      error: { title: "请选择主地点", hint: "先选最核心的那一处，其他地点写在活动说明里。" },
    };
  }

  if (draft.type.length === 0) {
    return { ok: false, error: { title: "请选择主要玩法", hint: "挑一个最贴近的玩法吧。" } };
  }

  const startsAt = localDateTimeToIso(draft.startDate, draft.startTime, timezone);
  const endsAt = localDateTimeToIso(draft.endDate, draft.endTime, timezone);
  if (startsAt === null || endsAt === null) {
    return {
      ok: false,
      error: {
        title: "请填写正确的起止时间",
        hint: "日期按 2026-12-12、时间按 16:30 的格式填写。",
      },
    };
  }
  if (Date.parse(endsAt) <= Date.parse(startsAt)) {
    return { ok: false, error: { title: "结束时间要比开始晚", hint: "检查一下结束时间吧。" } };
  }
  if (Date.parse(startsAt) <= nowMs) {
    return {
      ok: false,
      error: { title: "开始时间得是未来的时间", hint: "没法穿越回过去出发，换个以后的时间吧。" },
    };
  }

  const capacityText = draft.capacity.trim();
  const capacity = Number(capacityText);
  if (
    !/^\d+$/.test(capacityText) ||
    !Number.isInteger(capacity) ||
    capacity < 2 ||
    capacity > 100
  ) {
    return {
      ok: false,
      error: { title: "人数需在 2–100 人之间", hint: "算上你自己，至少 2 个人才成团哦。" },
    };
  }

  return {
    ok: true,
    value: {
      title,
      description,
      primary_location_id: draft.locationId,
      type: draft.type,
      tag_ids: [...new Set(draft.tagIds)],
      starts_at: startsAt,
      ends_at: endsAt,
      capacity,
      is_multi_stop: draft.isMultiStop,
    },
  };
}

function normalizedInstant(iso: string): string {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : iso;
}

function sortedIds(ids: string[]): string[] {
  return [...new Set(ids)].sort();
}

export function changedFieldLabels(original: ActivityDetail, value: ValidDraft): string[] {
  const labels: string[] = [];
  if (value.title !== original.title) labels.push("活动标题");
  if (value.description !== original.description) labels.push(PUBLISH_COPY.descriptionLabel);
  if (value.type !== original.type) labels.push("主要玩法");
  if (
    JSON.stringify(sortedIds(value.tag_ids)) !==
    JSON.stringify(sortedIds(original.tags.map((tag) => tag.id)))
  ) {
    labels.push("标签");
  }
  if (value.capacity !== original.capacity) labels.push("计划人数");
  if (value.is_multi_stop !== original.is_multi_stop) labels.push("多站路线");
  if (value.primary_location_id !== original.primary_location.id) labels.push("主地点");
  if (
    normalizedInstant(value.starts_at) !== normalizedInstant(original.starts_at) ||
    normalizedInstant(value.ends_at) !== normalizedInstant(original.ends_at)
  ) {
    labels.push("起止时间");
  }
  return labels;
}

/** Only changed fields travel in the PATCH body; `plan_revision` is always sent. */
export function buildActivityPatch(
  original: ActivityDetail,
  value: ValidDraft,
): PatchActivityInput {
  const patch: PatchActivityInput = { plan_revision: original.plan_revision };
  if (value.title !== original.title) patch.title = value.title;
  if (value.description !== original.description) patch.description = value.description;
  if (value.type !== original.type) patch.type = value.type;
  const nextTags = sortedIds(value.tag_ids);
  if (JSON.stringify(nextTags) !== JSON.stringify(sortedIds(original.tags.map((tag) => tag.id)))) {
    patch.tag_ids = nextTags;
  }
  if (value.capacity !== original.capacity) patch.capacity = value.capacity;
  if (value.is_multi_stop !== original.is_multi_stop) patch.is_multi_stop = value.is_multi_stop;
  if (value.primary_location_id !== original.primary_location.id) {
    patch.primary_location_id = value.primary_location_id;
  }
  if (normalizedInstant(value.starts_at) !== normalizedInstant(original.starts_at)) {
    patch.starts_at = value.starts_at;
  }
  if (normalizedInstant(value.ends_at) !== normalizedInstant(original.ends_at)) {
    patch.ends_at = value.ends_at;
  }
  return patch;
}

/** Stable per-draft idempotency key (contract §0.5): retries reuse it. */
export function newRequestKey(): string {
  try {
    const scope = globalThis as unknown as { crypto?: { randomUUID?: () => string } };
    if (typeof scope.crypto?.randomUUID === "function") return scope.crypto.randomUUID();
  } catch {
    // Fall through to the time-based key.
  }
  const random = Math.random().toString(36).slice(2, 12);
  return `rk-${Date.now().toString(36)}-${random}`.slice(0, 64);
}
