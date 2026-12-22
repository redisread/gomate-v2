import type { Env } from "../env";
import { ApiError } from "../http/problem";
import type {
  ActivityDetailSchema,
  ActivityMemberSchema,
  ActivityPublicSchema,
  RemoveMemberResultSchema,
} from "../http/schemas";
import type { z } from "@hono/zod-openapi";

type ActivityPublic = z.infer<typeof ActivityPublicSchema>;
type ActivityDetail = z.infer<typeof ActivityDetailSchema>;
type ActivityMember = z.infer<typeof ActivityMemberSchema>;
type RemoveMemberResult = z.infer<typeof RemoveMemberResultSchema>;
type Lifecycle = ActivityDetail["lifecycle"];

interface ActivityRow {
  id: string;
  host_user_id: string;
  primary_location_id: string;
  is_multi_stop: number;
  type: string;
  title: string;
  description: string;
  starts_at: number;
  ends_at: number;
  timezone: string;
  capacity: number;
  recruitment_open: number;
  confirmed_at: number | null;
  cancelled_at: number | null;
  plan_revision: number;
  created_at: number;
  updated_at: number;
  location_name: string;
  location_address: string | null;
  location_images: string;
  host_nickname: string | null;
  host_image: string | null;
}

const ACTIVITY_SELECT = `SELECT a.id, a.host_user_id, a.primary_location_id, a.is_multi_stop, a.type, a.title,
            a.description, a.starts_at, a.ends_at, a.timezone, a.capacity, a.recruitment_open,
            a.confirmed_at, a.cancelled_at, a.plan_revision, a.created_at, a.updated_at,
            l.name AS location_name, l.address AS location_address, l.images AS location_images,
            u.nickname AS host_nickname, u.image AS host_image
       FROM activity a
       JOIN location l ON l.id = a.primary_location_id
       JOIN users u ON u.id = a.host_user_id`;

export function iso(ms: number | null): string | null {
  return ms == null ? null : new Date(ms).toISOString();
}

function parseStringArray(json: string): string[] {
  try {
    const parsed = JSON.parse(json) as unknown;
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

export function computeLifecycle(
  row: Pick<ActivityRow, "starts_at" | "ends_at" | "confirmed_at" | "cancelled_at">,
  now: number,
): Lifecycle {
  if (row.cancelled_at != null) return "cancelled";
  if (row.confirmed_at == null) {
    return now < row.starts_at ? "pending_confirmation" : "unformed";
  }
  if (now < row.starts_at) return "confirmed";
  if (now < row.ends_at) return "in_progress";
  return "ended";
}

function isTerminal(lifecycle: Lifecycle): boolean {
  return lifecycle === "cancelled" || lifecycle === "unformed" || lifecycle === "ended";
}

async function getActivityRow(env: Env, id: string): Promise<ActivityRow | null> {
  return env.DB.prepare(`${ACTIVITY_SELECT} WHERE a.id = ?`).bind(id).first<ActivityRow>();
}

async function activeMemberCount(env: Env, activityId: string): Promise<number> {
  const row = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM activity_member WHERE activity_id = ? AND left_at IS NULL",
  )
    .bind(activityId)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

async function groupConversationId(env: Env, activityId: string): Promise<string | null> {
  const row = await env.DB.prepare(
    "SELECT id FROM conversation WHERE kind = 'activity_group' AND activity_id = ?",
  )
    .bind(activityId)
    .first<{ id: string }>();
  return row?.id ?? null;
}

interface MembershipRow {
  joined_at: number;
  join_no: number;
  left_at: number | null;
  left_reason: "withdrawn" | "removed" | null;
  group_after_message_id: number;
}

async function getMembership(
  env: Env,
  activityId: string,
  userId: string,
): Promise<MembershipRow | null> {
  return env.DB.prepare(
    `SELECT joined_at, join_no, left_at, left_reason, group_after_message_id
       FROM activity_member WHERE activity_id = ? AND user_id = ?`,
  )
    .bind(activityId, userId)
    .first<MembershipRow>();
}

async function locationIsAvailable(env: Env, locationId: string): Promise<boolean> {
  const row = await env.DB.prepare(
    `SELECT 1 AS ok FROM location l JOIN region r ON r.id = l.region_id
      WHERE l.id = ? AND l.status = 'published' AND r.level = 'city' AND r.service_enabled = 1`,
  )
    .bind(locationId)
    .first<{ ok: number }>();
  return row?.ok === 1;
}

interface ActivityTag {
  id: string;
  name: string;
}

type BatchResult = { results?: unknown[] };

function batchRows<T>(result: BatchResult | undefined): T[] {
  return (result?.results ?? []) as T[];
}

function buildActivityPublicFrom(
  row: ActivityRow,
  goingCount: number,
  tags: ActivityTag[],
  now: number,
): ActivityPublic {
  const going = 1 + goingCount;
  const lifecycle = computeLifecycle(row, now);
  const images = parseStringArray(row.location_images);
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    type: row.type as ActivityPublic["type"],
    tags,
    primary_location: {
      id: row.primary_location_id,
      name: row.location_name,
      address: row.location_address,
      cover_image: images[0] ?? null,
    },
    is_multi_stop: row.is_multi_stop === 1,
    starts_at: iso(row.starts_at)!,
    ends_at: iso(row.ends_at)!,
    timezone: row.timezone,
    capacity: row.capacity,
    going_count: going,
    spots_left: Math.max(0, row.capacity - going),
    recruitment_open: row.recruitment_open === 1,
    lifecycle,
    plan_revision: row.plan_revision,
    confirmed_at: iso(row.confirmed_at),
    cancelled_at: iso(row.cancelled_at),
    host: { nickname: row.host_nickname, avatar_url: row.host_image },
    created_at: iso(row.created_at)!,
    updated_at: iso(row.updated_at)!,
  };
}

function placeholders(count: number): string {
  return Array.from({ length: count }, () => "?").join(", ");
}

/**
 * Loads the activity rows and their members/tags (plus the viewer-dependent
 * membership, group conversation and location availability when a viewer is
 * given) in a single D1 batch round trip, assembled in the shape of
 * getActivityDetail. Rows missing from the result are omitted from the map.
 */
async function loadActivityDetails(
  env: Env,
  ids: readonly string[],
  viewerId: string | null,
): Promise<Map<string, ActivityDetail>> {
  const details = new Map<string, ActivityDetail>();
  if (ids.length === 0) return details;
  const now = Date.now();
  const marks = placeholders(ids.length);
  const statements: D1PreparedStatement[] = [
    env.DB.prepare(`${ACTIVITY_SELECT} WHERE a.id IN (${marks})`).bind(...ids),
    env.DB.prepare(
      `SELECT activity_id, COUNT(*) AS n FROM activity_member
        WHERE left_at IS NULL AND activity_id IN (${marks})
        GROUP BY activity_id`,
    ).bind(...ids),
    env.DB.prepare(
      `SELECT at.activity_id, t.id, t.name FROM activity_tag at JOIN tag t ON t.id = at.tag_id
        WHERE at.activity_id IN (${marks}) ORDER BY t.name COLLATE NOCASE, t.id`,
    ).bind(...ids),
  ];
  if (viewerId !== null) {
    statements.push(
      env.DB.prepare(
        `SELECT activity_id, joined_at, join_no, left_at, left_reason, group_after_message_id
           FROM activity_member WHERE user_id = ? AND activity_id IN (${marks})`,
      ).bind(viewerId, ...ids),
      env.DB.prepare(
        `SELECT c.id, c.activity_id FROM conversation c
          WHERE c.kind = 'activity_group' AND c.activity_id IN (${marks})`,
      ).bind(...ids),
      env.DB.prepare(
        `SELECT a.id, l.status AS location_status, r.level AS region_level, r.service_enabled AS region_enabled
           FROM activity a
           JOIN location l ON l.id = a.primary_location_id
           JOIN region r ON r.id = l.region_id
          WHERE a.id IN (${marks})`,
      ).bind(...ids),
    );
  }
  const results = await env.DB.batch(statements);

  const rows = batchRows<ActivityRow>(results[0]);
  const goingById = new Map<string, number>();
  for (const item of batchRows<{ activity_id: string; n: number }>(results[1])) {
    goingById.set(item.activity_id, item.n);
  }
  const tagsById = new Map<string, ActivityTag[]>();
  for (const item of batchRows<ActivityTag & { activity_id: string }>(results[2])) {
    const tag = { id: item.id, name: item.name };
    const list = tagsById.get(item.activity_id);
    if (list) list.push(tag);
    else tagsById.set(item.activity_id, [tag]);
  }

  const membershipById = new Map<string, MembershipRow>();
  const conversationByActivity = new Map<string, string>();
  const locationAvailableById = new Map<string, boolean>();
  if (viewerId !== null) {
    for (const item of batchRows<MembershipRow & { activity_id: string }>(results[3])) {
      membershipById.set(item.activity_id, item);
    }
    for (const item of batchRows<{ id: string; activity_id: string }>(results[4])) {
      conversationByActivity.set(item.activity_id, item.id);
    }
    for (const item of batchRows<{
      id: string;
      location_status: string;
      region_level: string;
      region_enabled: number;
    }>(results[5])) {
      locationAvailableById.set(
        item.id,
        item.location_status === "published" &&
          item.region_level === "city" &&
          item.region_enabled === 1,
      );
    }
  }

  for (const row of rows) {
    const base = buildActivityPublicFrom(
      row,
      goingById.get(row.id) ?? 0,
      tagsById.get(row.id) ?? [],
      now,
    );
    if (viewerId === null) {
      details.set(row.id, { ...base, viewer: null });
      continue;
    }
    const lifecycle = base.lifecycle;
    const terminal = isTerminal(lifecycle);
    const membership = membershipById.get(row.id) ?? null;
    const isHost = row.host_user_id === viewerId;
    const isActiveMember = membership != null && membership.left_at == null;
    const conversationId = conversationByActivity.get(row.id) ?? null;
    const locationAvailable = locationAvailableById.get(row.id) === true;
    details.set(
      row.id,
      assembleActivityDetail({
        base,
        row,
        viewerId,
        lifecycle,
        terminal,
        membership,
        isHost,
        isActiveMember,
        conversationId,
        locationAvailable,
        now,
      }),
    );
  }
  return details;
}

export async function getActivityDetail(
  env: Env,
  id: string,
  viewerId: string | null,
): Promise<ActivityDetail> {
  const details = await loadActivityDetails(env, [id], viewerId);
  const detail = details.get(id);
  if (!detail) throw new ApiError("not_found");
  return detail;
}

function assembleActivityDetail(input: {
  base: ActivityPublic;
  row: ActivityRow;
  viewerId: string;
  lifecycle: Lifecycle;
  terminal: boolean;
  membership: MembershipRow | null;
  isHost: boolean;
  isActiveMember: boolean;
  conversationId: string | null;
  locationAvailable: boolean;
  now: number;
}): ActivityDetail {
  const {
    base,
    row,
    membership,
    isHost,
    isActiveMember,
    conversationId,
    locationAvailable,
    lifecycle,
    terminal,
    now,
  } = input;
  const canJoinByState =
    !isHost &&
    !isActiveMember &&
    lifecycle === "pending_confirmation" &&
    row.recruitment_open === 1 &&
    base.spots_left > 0 &&
    locationAvailable &&
    membership?.left_reason !== "removed";

  if (isHost) {
    return {
      ...base,
      viewer: {
        role: "host",
        joined: true,
        membership: null,
        conversation_id: conversationId,
        left_reason: null,
        can_join: false,
        can_leave: false,
        can_confirm: !terminal && row.confirmed_at == null && now < row.starts_at,
        can_edit: lifecycle === "pending_confirmation",
        can_cancel: !terminal && lifecycle !== "cancelled",
        can_remove_members: !terminal && row.cancelled_at == null,
        can_read_group: true,
        can_ask_host: false,
        can_view_members: true,
      },
    };
  }
  if (isActiveMember && membership) {
    return {
      ...base,
      viewer: {
        role: "member",
        joined: true,
        membership: { joined_at: iso(membership.joined_at)!, join_no: membership.join_no },
        conversation_id: conversationId,
        left_reason: null,
        can_join: false,
        can_leave: lifecycle === "pending_confirmation" || lifecycle === "confirmed",
        can_confirm: false,
        can_edit: false,
        can_cancel: false,
        can_remove_members: false,
        can_read_group: true,
        can_ask_host: false,
        can_view_members: true,
      },
    };
  }
  if (membership) {
    return {
      ...base,
      viewer: {
        role: "former_member",
        joined: false,
        membership: null,
        conversation_id: null,
        left_reason: membership.left_reason,
        can_join: canJoinByState,
        can_leave: false,
        can_confirm: false,
        can_edit: false,
        can_cancel: false,
        can_remove_members: false,
        can_read_group: false,
        can_ask_host: lifecycle !== "cancelled",
        can_view_members: false,
      },
    };
  }
  return {
    ...base,
    viewer: {
      role: "none",
      joined: false,
      membership: null,
      conversation_id: null,
      left_reason: null,
      can_join: canJoinByState,
      can_leave: false,
      can_confirm: false,
      can_edit: false,
      can_cancel: false,
      can_remove_members: false,
      can_read_group: false,
      can_ask_host: lifecycle !== "cancelled",
      can_view_members: false,
    },
  };
}

function normalizeTitle(value: string): string {
  return value.trim().normalize("NFC");
}

function normalizeDescription(value: string): string {
  return value.replace(/\s+$/u, "");
}

function normalizeTagIds(ids: string[]): string[] {
  return [...new Set(ids)].sort();
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export interface PublishInput {
  request_key: string;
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

export async function publishActivity(
  env: Env,
  hostUserId: string,
  input: PublishInput,
): Promise<{ status: 200 | 201; detail: ActivityDetail }> {
  const now = Date.now();
  const title = normalizeTitle(input.title);
  const description = normalizeDescription(input.description);
  const startsAt = Date.parse(input.starts_at);
  const endsAt = Date.parse(input.ends_at);
  const tagIds = normalizeTagIds(input.tag_ids);
  const payloadHash = await sha256Hex(
    JSON.stringify({
      title,
      description,
      primary_location_id: input.primary_location_id,
      type: input.type,
      starts_at: startsAt,
      ends_at: endsAt,
      capacity: input.capacity,
      is_multi_stop: input.is_multi_stop,
      tag_ids: tagIds,
    }),
  );

  // Idempotency lookup precedes semantic validation (§0.5): a same-key replay
  // returns 200 even after the original starts_at has passed.
  const existing = await env.DB.prepare(
    "SELECT payload_hash, activity_id FROM activity_publish_request WHERE host_user_id = ? AND request_key = ?",
  )
    .bind(hostUserId, input.request_key)
    .first<{ payload_hash: string; activity_id: string }>();
  if (existing) {
    if (existing.payload_hash !== payloadHash) throw new ApiError("request_key_conflict");
    return { status: 200, detail: await getActivityDetail(env, existing.activity_id, hostUserId) };
  }

  if (title.length < 1 || title.length > 60) {
    throw new ApiError("validation_failed", {
      errors: [{ path: "body.title", code: "too_small" }],
    });
  }
  if (description.length > 2000) {
    throw new ApiError("validation_failed", {
      errors: [{ path: "body.description", code: "too_big" }],
    });
  }
  if (
    !Number.isFinite(startsAt) ||
    !Number.isFinite(endsAt) ||
    endsAt <= startsAt ||
    startsAt <= now
  ) {
    throw new ApiError("invalid_schedule");
  }
  if (!Number.isInteger(input.capacity) || input.capacity < 2 || input.capacity > 100) {
    throw new ApiError("validation_failed", {
      errors: [{ path: "body.capacity", code: "invalid_value" }],
    });
  }

  const location = await env.DB.prepare(
    `SELECT l.id, r.timezone FROM location l JOIN region r ON r.id = l.region_id
      WHERE l.id = ? AND l.status = 'published' AND r.level = 'city' AND r.service_enabled = 1`,
  )
    .bind(input.primary_location_id)
    .first<{ id: string; timezone: string | null }>();
  if (!location || !location.timezone) throw new ApiError("location_not_available");

  if (tagIds.length > 0) {
    const placeholders = tagIds.map(() => "?").join(", ");
    const found = await env.DB.prepare(
      `SELECT COUNT(*) AS n FROM tag WHERE id IN (${placeholders})`,
    )
      .bind(...tagIds)
      .first<{ n: number }>();
    if ((found?.n ?? 0) !== tagIds.length) throw new ApiError("unknown_tag");
  }

  const activityId = crypto.randomUUID();
  const conversationId = crypto.randomUUID();
  const statements: D1PreparedStatement[] = [
    env.DB.prepare(
      `INSERT OR IGNORE INTO activity
         (id, host_user_id, primary_location_id, is_multi_stop, type, title, description,
          starts_at, ends_at, timezone, capacity, recruitment_open, plan_revision, created_at, updated_at)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, r.timezone, ?, 1, 1, ?, ?
         FROM location l JOIN region r ON r.id = l.region_id
        WHERE l.id = ? AND l.status = 'published' AND r.level = 'city' AND r.service_enabled = 1 AND r.timezone IS NOT NULL`,
    ).bind(
      activityId,
      hostUserId,
      input.primary_location_id,
      input.is_multi_stop ? 1 : 0,
      input.type,
      title,
      description,
      startsAt,
      endsAt,
      input.capacity,
      now,
      now,
      input.primary_location_id,
    ),
    env.DB.prepare(
      `INSERT OR IGNORE INTO conversation (id, kind, activity_id, created_at, updated_at)
       SELECT ?, 'activity_group', ?, ?, ?
        WHERE EXISTS (SELECT 1 FROM activity WHERE id = ?)`,
    ).bind(conversationId, activityId, now, now, activityId),
    env.DB.prepare(
      `INSERT INTO activity_publish_request (host_user_id, request_key, payload_hash, activity_id)
       SELECT ?, ?, ?, ?
        WHERE EXISTS (SELECT 1 FROM activity WHERE id = ?)`,
    ).bind(hostUserId, input.request_key, payloadHash, activityId, activityId),
  ];
  if (tagIds.length > 0) {
    const placeholders = tagIds.map(() => "?").join(", ");
    statements.splice(
      1,
      0,
      env.DB.prepare(
        `INSERT OR IGNORE INTO activity_tag (activity_id, tag_id)
         SELECT ?, id FROM tag WHERE id IN (${placeholders})
           AND EXISTS (SELECT 1 FROM activity WHERE id = ?)`,
      ).bind(activityId, ...tagIds, activityId),
    );
  }

  try {
    const results = await env.DB.batch(statements);
    if ((results[0]?.meta.changes ?? 0) !== 1) {
      throw new ApiError("location_not_available");
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    // A concurrent publish with the same request_key hits the PK/UNIQUE
    // constraint and rolls the whole batch back; re-read for replay/conflict.
    const raced = await env.DB.prepare(
      "SELECT payload_hash, activity_id FROM activity_publish_request WHERE host_user_id = ? AND request_key = ?",
    )
      .bind(hostUserId, input.request_key)
      .first<{ payload_hash: string; activity_id: string }>();
    if (raced) {
      if (raced.payload_hash !== payloadHash) throw new ApiError("request_key_conflict");
      return { status: 200, detail: await getActivityDetail(env, raced.activity_id, hostUserId) };
    }
    throw error;
  }
  return { status: 201, detail: await getActivityDetail(env, activityId, hostUserId) };
}

export interface PatchInput {
  plan_revision: number;
  title?: string | undefined;
  description?: string | undefined;
  type?: string | undefined;
  tag_ids?: string[] | undefined;
  capacity?: number | undefined;
  is_multi_stop?: boolean | undefined;
  starts_at?: string | undefined;
  ends_at?: string | undefined;
  primary_location_id?: string | undefined;
}

export async function editActivity(
  env: Env,
  userId: string,
  activityId: string,
  input: PatchInput,
): Promise<ActivityDetail> {
  const now = Date.now();
  const row = await getActivityRow(env, activityId);
  if (!row) throw new ApiError("not_found");
  if (row.host_user_id !== userId) throw new ApiError("forbidden");

  // 400 validation runs before plan_revision/state (§3.2.1). Only supplied
  // fields are re-validated, so a title-only edit of an ended activity reaches
  // the state check below.
  const title = input.title === undefined ? row.title : normalizeTitle(input.title);
  if (input.title !== undefined && (title.length < 1 || title.length > 60)) {
    throw new ApiError("validation_failed", {
      errors: [{ path: "body.title", code: "too_small" }],
    });
  }
  const description =
    input.description === undefined ? row.description : normalizeDescription(input.description);
  if (description.length > 2000) {
    throw new ApiError("validation_failed", {
      errors: [{ path: "body.description", code: "too_big" }],
    });
  }
  const type = input.type ?? row.type;
  const capacity = input.capacity ?? row.capacity;
  const isMultiStop =
    input.is_multi_stop === undefined ? row.is_multi_stop === 1 : input.is_multi_stop;
  const startsAt = input.starts_at === undefined ? row.starts_at : Date.parse(input.starts_at);
  const endsAt = input.ends_at === undefined ? row.ends_at : Date.parse(input.ends_at);
  if (input.starts_at !== undefined || input.ends_at !== undefined) {
    if (
      !Number.isFinite(startsAt) ||
      !Number.isFinite(endsAt) ||
      endsAt <= startsAt ||
      startsAt <= now
    ) {
      throw new ApiError("invalid_schedule");
    }
  }
  const tagIds = input.tag_ids === undefined ? null : normalizeTagIds(input.tag_ids);
  if (tagIds && tagIds.length > 0) {
    const placeholders = tagIds.map(() => "?").join(", ");
    const found = await env.DB.prepare(
      `SELECT COUNT(*) AS n FROM tag WHERE id IN (${placeholders})`,
    )
      .bind(...tagIds)
      .first<{ n: number }>();
    if ((found?.n ?? 0) !== tagIds.length) throw new ApiError("unknown_tag");
  }

  if (row.plan_revision !== input.plan_revision) {
    throw new ApiError("plan_changed", { extra: { current_plan_revision: row.plan_revision } });
  }
  const lifecycle = computeLifecycle(row, now);
  if (isTerminal(lifecycle)) throw new ApiError("activity_terminal");
  if (row.confirmed_at != null || lifecycle === "in_progress")
    throw new ApiError("activity_locked");

  const primaryLocationId = input.primary_location_id ?? row.primary_location_id;
  let timezone = row.timezone;
  if (primaryLocationId !== row.primary_location_id) {
    const location = await env.DB.prepare(
      `SELECT r.timezone FROM location l JOIN region r ON r.id = l.region_id
        WHERE l.id = ? AND l.status = 'published' AND r.level = 'city' AND r.service_enabled = 1`,
    )
      .bind(primaryLocationId)
      .first<{ timezone: string | null }>();
    if (!location || !location.timezone) throw new ApiError("location_not_available");
    timezone = location.timezone;
  } else if (!timezone) {
    throw new ApiError("location_not_available");
  }
  const keyChanged =
    startsAt !== row.starts_at ||
    endsAt !== row.ends_at ||
    primaryLocationId !== row.primary_location_id ||
    timezone !== row.timezone;
  if (keyChanged) {
    const memberRow = await env.DB.prepare(
      "SELECT 1 AS ok FROM activity_member WHERE activity_id = ? LIMIT 1",
    )
      .bind(activityId)
      .first<{ ok: number }>();
    if (memberRow) throw new ApiError("activity_locked");
  }
  const going = 1 + (await activeMemberCount(env, activityId));
  if (capacity < going) throw new ApiError("capacity_below_going");

  const nextRevision = row.plan_revision + (keyChanged ? 1 : 0);
  const stamp = now;
  const statements: D1PreparedStatement[] = [
    env.DB.prepare(
      `UPDATE activity
          SET title = ?, description = ?, type = ?, capacity = ?, is_multi_stop = ?,
              starts_at = ?, ends_at = ?, primary_location_id = ?, timezone = ?,
              plan_revision = ?, updated_at = ?
        WHERE id = ? AND host_user_id = ? AND plan_revision = ?
          AND confirmed_at IS NULL AND cancelled_at IS NULL AND starts_at > ?
          AND capacity >= ?
          AND (? = 0 OR NOT EXISTS (SELECT 1 FROM activity_member WHERE activity_id = ?))`,
    ).bind(
      title,
      description,
      type,
      capacity,
      isMultiStop ? 1 : 0,
      startsAt,
      endsAt,
      primaryLocationId,
      timezone,
      nextRevision,
      stamp,
      activityId,
      userId,
      input.plan_revision,
      now,
      going,
      keyChanged ? 1 : 0,
      activityId,
    ),
  ];
  if (tagIds) {
    statements.push(
      env.DB.prepare(
        `DELETE FROM activity_tag WHERE activity_id = ?
           AND EXISTS (SELECT 1 FROM activity WHERE id = ? AND plan_revision = ? AND updated_at = ?)`,
      ).bind(activityId, activityId, nextRevision, stamp),
    );
    if (tagIds.length > 0) {
      const placeholders = tagIds.map(() => "?").join(", ");
      statements.push(
        env.DB.prepare(
          `INSERT OR IGNORE INTO activity_tag (activity_id, tag_id)
           SELECT ?, id FROM tag WHERE id IN (${placeholders})
             AND EXISTS (SELECT 1 FROM activity WHERE id = ? AND plan_revision = ? AND updated_at = ?)`,
        ).bind(activityId, ...tagIds, activityId, nextRevision, stamp),
      );
    }
  }
  statements.push(
    env.DB.prepare(
      `UPDATE conversation SET updated_at = MAX(updated_at, ?)
        WHERE kind = 'activity_group' AND activity_id = ?
          AND EXISTS (SELECT 1 FROM activity a
                       WHERE a.id = ? AND a.plan_revision = ? AND a.updated_at = ?)`,
    ).bind(stamp, activityId, activityId, nextRevision, stamp),
  );
  const results = await env.DB.batch(statements);
  if ((results[0]?.meta.changes ?? 0) !== 1) {
    const fresh = await getActivityRow(env, activityId);
    if (fresh && fresh.plan_revision !== input.plan_revision) {
      throw new ApiError("plan_changed", { extra: { current_plan_revision: fresh.plan_revision } });
    }
    const freshLifecycle = fresh ? computeLifecycle(fresh, Date.now()) : "ended";
    if (isTerminal(freshLifecycle)) throw new ApiError("activity_terminal");
    if (fresh && fresh.confirmed_at != null) throw new ApiError("activity_locked");
    if (fresh && keyChanged) {
      const memberRow = await env.DB.prepare(
        "SELECT 1 AS ok FROM activity_member WHERE activity_id = ? LIMIT 1",
      )
        .bind(activityId)
        .first<{ ok: number }>();
      if (memberRow) throw new ApiError("activity_locked");
    }
    if (fresh) {
      const freshGoing = 1 + (await activeMemberCount(env, activityId));
      if (fresh.capacity < freshGoing) throw new ApiError("capacity_below_going");
    }
    throw new ApiError("activity_locked");
  }
  return getActivityDetail(env, activityId, userId);
}

export async function joinActivity(
  env: Env,
  userId: string,
  activityId: string,
  planRevision: number,
): Promise<{ status: 200 | 201; detail: ActivityDetail }> {
  const now = Date.now();
  const row = await getActivityRow(env, activityId);
  if (!row) throw new ApiError("not_found");
  if (row.host_user_id === userId) throw new ApiError("host_cannot_join");
  const existing = await getMembership(env, activityId, userId);
  if (existing && existing.left_at == null) {
    return { status: 200, detail: await getActivityDetail(env, activityId, userId) };
  }
  if (row.plan_revision !== planRevision) {
    throw new ApiError("plan_changed", { extra: { current_plan_revision: row.plan_revision } });
  }
  const lifecycle = computeLifecycle(row, now);
  if (lifecycle === "cancelled") throw new ApiError("activity_cancelled");
  if (now >= row.starts_at) throw new ApiError("activity_started");
  if (row.confirmed_at != null || row.recruitment_open !== 1)
    throw new ApiError("recruitment_closed");
  if (existing?.left_reason === "removed") throw new ApiError("removed_cannot_rejoin");
  if (!(await locationIsAvailable(env, row.primary_location_id))) {
    throw new ApiError("location_not_available");
  }
  const going = 1 + (await activeMemberCount(env, activityId));
  if (going >= row.capacity) {
    throw new ApiError("activity_full", {
      extra: { capacity: row.capacity, going_count: going },
    });
  }

  const insert = env.DB.prepare(
    `INSERT INTO activity_member
       (activity_id, user_id, joined_at, join_no, left_at, left_reason, group_after_message_id)
     SELECT a.id, ?, ?, 1, NULL, NULL,
            COALESCE((SELECT MAX(m.id) FROM message m JOIN conversation c ON c.id = m.conversation_id
                       WHERE c.kind = 'activity_group' AND c.activity_id = a.id), 0)
       FROM activity a
       JOIN location l ON l.id = a.primary_location_id
       JOIN region r ON r.id = l.region_id
       JOIN users u ON u.id = ?
      WHERE a.id = ?
        AND a.plan_revision = ?
        AND a.host_user_id <> ?
        AND a.confirmed_at IS NULL
        AND a.cancelled_at IS NULL
        AND a.recruitment_open = 1
        AND a.starts_at > ?
        AND l.status = 'published'
        AND r.level = 'city' AND r.service_enabled = 1
        AND u.status = 'active' AND u.deleted_at IS NULL
        AND (1 + (SELECT COUNT(*) FROM activity_member m2 WHERE m2.activity_id = a.id AND m2.left_at IS NULL)) < a.capacity
        AND NOT EXISTS (SELECT 1 FROM activity_member m3 WHERE m3.activity_id = a.id AND m3.user_id = ? AND m3.left_reason = 'removed')
     ON CONFLICT(activity_id, user_id) DO UPDATE SET
       joined_at = excluded.joined_at,
       join_no = activity_member.join_no + 1,
       left_at = NULL,
       left_reason = NULL,
       group_after_message_id = excluded.group_after_message_id
     WHERE activity_member.left_at IS NOT NULL AND activity_member.left_reason = 'withdrawn'`,
  ).bind(userId, now, userId, activityId, planRevision, userId, now, userId);

  const diagnose = env.DB.prepare(
    `SELECT a.id, a.plan_revision, a.confirmed_at, a.cancelled_at, a.recruitment_open, a.starts_at,
            a.host_user_id, a.capacity,
            l.status AS location_status, r.level AS region_level, r.service_enabled AS region_enabled,
            u.status AS user_status,
            (1 + (SELECT COUNT(*) FROM activity_member m2 WHERE m2.activity_id = a.id AND m2.left_at IS NULL)) AS going_count,
            m.left_at AS member_left_at, m.left_reason AS member_left_reason, m.join_no AS member_join_no
       FROM activity a
       JOIN location l ON l.id = a.primary_location_id
       JOIN region r ON r.id = l.region_id
       JOIN users u ON u.id = ?
       LEFT JOIN activity_member m ON m.activity_id = a.id AND m.user_id = ?
      WHERE a.id = ?`,
  ).bind(userId, userId, activityId);

  const results = await env.DB.batch([
    insert,
    diagnose,
    env.DB.prepare(
      `UPDATE activity SET updated_at = ?
        WHERE id = ?
          AND EXISTS (SELECT 1 FROM activity_member m
                       WHERE m.activity_id = activity.id AND m.user_id = ?
                         AND m.left_at IS NULL AND m.joined_at = ?)`,
    ).bind(now, activityId, userId, now),
    env.DB.prepare(
      `UPDATE conversation SET updated_at = MAX(updated_at, ?)
        WHERE kind = 'activity_group' AND activity_id = ?
          AND EXISTS (SELECT 1 FROM activity_member m
                       WHERE m.activity_id = conversation.activity_id AND m.user_id = ?
                         AND m.left_at IS NULL AND m.joined_at = ?)`,
    ).bind(now, activityId, userId, now),
  ]);
  const changed = results[0]?.meta.changes ?? 0;
  if (changed === 1) {
    return { status: 201, detail: await getActivityDetail(env, activityId, userId) };
  }
  const state = (results[1]?.results?.[0] ?? null) as {
    plan_revision: number;
    confirmed_at: number | null;
    cancelled_at: number | null;
    recruitment_open: number;
    starts_at: number;
    host_user_id: string;
    capacity: number;
    location_status: string;
    region_level: string;
    region_enabled: number;
    user_status: string;
    going_count: number;
    member_left_at: number | null;
    member_left_reason: string | null;
    member_join_no: number | null;
  } | null;
  if (!state) throw new ApiError("not_found");
  if (state.member_left_at == null && state.member_join_no != null) {
    return { status: 200, detail: await getActivityDetail(env, activityId, userId) };
  }
  if (state.plan_revision !== planRevision) {
    throw new ApiError("plan_changed", { extra: { current_plan_revision: state.plan_revision } });
  }
  if (state.cancelled_at != null) throw new ApiError("activity_cancelled");
  if (now >= state.starts_at) throw new ApiError("activity_started");
  if (state.confirmed_at != null || state.recruitment_open !== 1)
    throw new ApiError("recruitment_closed");
  if (state.member_left_reason === "removed") throw new ApiError("removed_cannot_rejoin");
  if (
    state.location_status !== "published" ||
    state.region_level !== "city" ||
    state.region_enabled !== 1
  ) {
    throw new ApiError("location_not_available");
  }
  if (state.going_count >= state.capacity) {
    throw new ApiError("activity_full", {
      extra: { capacity: state.capacity, going_count: state.going_count },
    });
  }
  throw new ApiError("internal_error");
}

export async function confirmActivity(
  env: Env,
  userId: string,
  activityId: string,
  planRevision: number,
): Promise<ActivityDetail> {
  const now = Date.now();
  const row = await getActivityRow(env, activityId);
  if (!row) throw new ApiError("not_found");
  if (row.host_user_id !== userId) throw new ApiError("forbidden");
  if (row.plan_revision !== planRevision) {
    throw new ApiError("plan_changed", { extra: { current_plan_revision: row.plan_revision } });
  }
  if (row.cancelled_at != null) throw new ApiError("activity_cancelled");
  if (row.confirmed_at != null) return getActivityDetail(env, activityId, userId);
  if (now >= row.starts_at) throw new ApiError("activity_started");

  const eventId = crypto.randomUUID();
  const facts = JSON.stringify({
    plan_revision: row.plan_revision,
    starts_at: row.starts_at,
    ends_at: row.ends_at,
    timezone: row.timezone,
    location_name: row.location_name,
  });
  const statements: D1PreparedStatement[] = [
    env.DB.prepare(
      `UPDATE activity SET confirmed_at = ?, recruitment_open = 0, updated_at = ?
        WHERE id = ? AND host_user_id = ? AND plan_revision = ?
          AND confirmed_at IS NULL AND cancelled_at IS NULL AND starts_at > ?`,
    ).bind(now, now, activityId, userId, planRevision, now),
    env.DB.prepare(
      `INSERT OR IGNORE INTO message
         (conversation_id, sender_user_id, body, kind, context_activity_id, op_key, created_at)
       SELECT c.id, NULL, NULL, 'activity_confirmed', NULL, 'event:confirmed', ?
         FROM conversation c
        WHERE c.kind = 'activity_group' AND c.activity_id = ?
          AND EXISTS (SELECT 1 FROM activity a WHERE a.id = ? AND a.confirmed_at = ? AND a.host_user_id = ? AND a.plan_revision = ?)`,
    ).bind(now, activityId, activityId, now, userId, planRevision),
    env.DB.prepare(
      `INSERT OR IGNORE INTO activity_notice_event
         (id, activity_id, kind, occurrence_key, occurred_at, created_at, facts)
       SELECT ?, ?, 'confirmed', 'confirmed', ?, ?, ?
        WHERE EXISTS (SELECT 1 FROM activity a WHERE a.id = ? AND a.confirmed_at = ? AND a.host_user_id = ? AND a.plan_revision = ?)`,
    ).bind(eventId, activityId, now, now, facts, activityId, now, userId, planRevision),
    env.DB.prepare(
      `INSERT OR IGNORE INTO activity_notice (event_id, user_id, created_at)
       SELECT ?, x.user_id, ?
         FROM (
           SELECT a.host_user_id AS user_id FROM activity a WHERE a.id = ? AND a.confirmed_at = ? AND a.host_user_id = ?
           UNION
           SELECT m.user_id FROM activity_member m JOIN activity a ON a.id = m.activity_id
            WHERE m.activity_id = ? AND m.left_at IS NULL AND a.confirmed_at = ? AND a.host_user_id = ?
         ) x
        WHERE EXISTS (SELECT 1 FROM activity_notice_event e WHERE e.id = ? AND e.activity_id = ?)`,
    ).bind(eventId, now, activityId, now, userId, activityId, now, userId, eventId, activityId),
    env.DB.prepare(
      `INSERT OR IGNORE INTO activity_notice_email
         (event_id, user_id, state, attempt_count, next_attempt_at)
       SELECT n.event_id, n.user_id, 'pending', 0, ?
         FROM activity_notice n JOIN users u ON u.id = n.user_id
        WHERE n.event_id = ? AND u.email_verified = 1 AND u.status = 'active'
          AND EXISTS (SELECT 1 FROM activity_notice_event e WHERE e.id = ? AND e.activity_id = ?)`,
    ).bind(now, eventId, eventId, activityId),
  ];
  const diagnose = env.DB.prepare(
    `SELECT plan_revision, confirmed_at, cancelled_at, starts_at FROM activity WHERE id = ?`,
  ).bind(activityId);
  statements.push(diagnose);
  // If the batch throws, the whole transaction rolled back and onError maps it to internal_error.
  const results = await env.DB.batch(statements);
  if ((results[0]?.meta.changes ?? 0) === 1) {
    return getActivityDetail(env, activityId, userId);
  }
  const state = (results[results.length - 1]?.results?.[0] ?? null) as {
    plan_revision: number;
    confirmed_at: number | null;
    cancelled_at: number | null;
    starts_at: number;
  } | null;
  if (!state) throw new ApiError("not_found");
  if (state.plan_revision !== planRevision) {
    throw new ApiError("plan_changed", { extra: { current_plan_revision: state.plan_revision } });
  }
  if (state.cancelled_at != null) throw new ApiError("activity_cancelled");
  if (state.confirmed_at != null) return getActivityDetail(env, activityId, userId);
  if (now >= state.starts_at) throw new ApiError("activity_started");
  throw new ApiError("internal_error");
}

export async function cancelActivity(
  env: Env,
  userId: string,
  activityId: string,
): Promise<ActivityDetail> {
  const now = Date.now();
  const row = await getActivityRow(env, activityId);
  if (!row) throw new ApiError("not_found");
  if (row.host_user_id !== userId) throw new ApiError("forbidden");
  if (row.cancelled_at != null) return getActivityDetail(env, activityId, userId);
  const lifecycle = computeLifecycle(row, now);
  if (lifecycle === "unformed" || lifecycle === "ended") throw new ApiError("activity_terminal");
  const eventId = crypto.randomUUID();
  const facts = JSON.stringify({
    plan_revision: row.plan_revision,
    starts_at: row.starts_at,
    ends_at: row.ends_at,
    timezone: row.timezone,
    location_name: row.location_name,
  });
  // Cancellation is allowed in pending_confirmation, confirmed and in_progress.
  const statements: D1PreparedStatement[] = [
    env.DB.prepare(
      `UPDATE activity SET cancelled_at = ?, recruitment_open = 0, updated_at = ?
        WHERE id = ? AND host_user_id = ? AND cancelled_at IS NULL
          AND (confirmed_at IS NOT NULL OR starts_at > ?)
          AND (confirmed_at IS NULL OR ends_at > ?)`,
    ).bind(now, now, activityId, userId, now, now),
    env.DB.prepare(
      `INSERT OR IGNORE INTO activity_notice_event
         (id, activity_id, kind, occurrence_key, occurred_at, created_at, facts)
       SELECT ?, ?, 'cancelled', 'cancelled', ?, ?, ?
        WHERE EXISTS (SELECT 1 FROM activity a WHERE a.id = ? AND a.cancelled_at = ? AND a.host_user_id = ?)`,
    ).bind(eventId, activityId, now, now, facts, activityId, now, userId),
    env.DB.prepare(
      `INSERT OR IGNORE INTO activity_notice (event_id, user_id, created_at)
       SELECT ?, x.user_id, ?
         FROM (
           SELECT a.host_user_id AS user_id FROM activity a WHERE a.id = ? AND a.cancelled_at = ? AND a.host_user_id = ?
           UNION
           SELECT m.user_id FROM activity_member m JOIN activity a ON a.id = m.activity_id
            WHERE m.activity_id = ? AND m.left_at IS NULL AND a.cancelled_at = ? AND a.host_user_id = ?
         ) x
        WHERE EXISTS (SELECT 1 FROM activity_notice_event e WHERE e.id = ? AND e.activity_id = ?)`,
    ).bind(eventId, now, activityId, now, userId, activityId, now, userId, eventId, activityId),
    env.DB.prepare(
      `INSERT OR IGNORE INTO activity_notice_email
         (event_id, user_id, state, attempt_count, next_attempt_at)
       SELECT n.event_id, n.user_id, 'pending', 0, ?
         FROM activity_notice n JOIN users u ON u.id = n.user_id
        WHERE n.event_id = ? AND u.email_verified = 1 AND u.status = 'active'
          AND EXISTS (SELECT 1 FROM activity_notice_event e WHERE e.id = ? AND e.activity_id = ?)`,
    ).bind(now, eventId, eventId, activityId),
    env.DB.prepare(
      `UPDATE conversation SET updated_at = MAX(updated_at, ?)
        WHERE kind = 'activity_group' AND activity_id = ?
          AND EXISTS (SELECT 1 FROM activity a
                       WHERE a.id = ? AND a.cancelled_at = ? AND a.host_user_id = ?)`,
    ).bind(now, activityId, activityId, now, userId),
  ];
  await env.DB.batch(statements);
  return getActivityDetail(env, activityId, userId);
}

export async function leaveActivity(
  env: Env,
  userId: string,
  activityId: string,
): Promise<ActivityDetail> {
  const now = Date.now();
  const row = await getActivityRow(env, activityId);
  if (!row) throw new ApiError("not_found");
  if (row.host_user_id === userId) throw new ApiError("forbidden");
  const membership = await getMembership(env, activityId, userId);
  if (!membership || membership.left_at != null) {
    return getActivityDetail(env, activityId, userId);
  }
  const lifecycle = computeLifecycle(row, now);
  if (lifecycle === "in_progress") throw new ApiError("activity_not_leaveable");
  if (isTerminal(lifecycle)) throw new ApiError("activity_terminal");
  const conversationId = await groupConversationId(env, activityId);
  const results = await env.DB.batch([
    env.DB.prepare(
      `UPDATE activity_member SET left_at = ?, left_reason = 'withdrawn'
        WHERE activity_id = ? AND user_id = ? AND left_at IS NULL`,
    ).bind(now, activityId, userId),
    env.DB.prepare(
      `DELETE FROM conversation_read
        WHERE user_id = ? AND conversation_id = ?
          AND EXISTS (SELECT 1 FROM activity_member WHERE activity_id = ? AND user_id = ? AND left_at = ? AND left_reason = 'withdrawn')`,
    ).bind(userId, conversationId ?? "", activityId, userId, now),
    env.DB.prepare(
      `UPDATE activity SET updated_at = ?
        WHERE id = ?
          AND EXISTS (SELECT 1 FROM activity_member m
                       WHERE m.activity_id = activity.id AND m.user_id = ?
                         AND m.left_at = ? AND m.left_reason = 'withdrawn')`,
    ).bind(now, activityId, userId, now),
    env.DB.prepare(
      `UPDATE conversation SET updated_at = MAX(updated_at, ?)
        WHERE kind = 'activity_group' AND activity_id = ?
          AND EXISTS (SELECT 1 FROM activity_member m
                       WHERE m.activity_id = conversation.activity_id AND m.user_id = ?
                         AND m.left_at = ? AND m.left_reason = 'withdrawn')`,
    ).bind(now, activityId, userId, now),
  ]);
  if ((results[0]?.meta.changes ?? 0) !== 1) {
    return getActivityDetail(env, activityId, userId);
  }
  return getActivityDetail(env, activityId, userId);
}

export async function removeActivityMember(
  env: Env,
  hostUserId: string,
  activityId: string,
  targetUserId: string,
): Promise<RemoveMemberResult> {
  const now = Date.now();
  const row = await getActivityRow(env, activityId);
  if (!row) throw new ApiError("not_found");
  if (row.host_user_id !== hostUserId) throw new ApiError("forbidden");
  // Non-effective targets get member_not_active before any state check (§3.2.1 note).
  const targetMembership =
    targetUserId === row.host_user_id ? null : await getMembership(env, activityId, targetUserId);
  if (!targetMembership || targetMembership.left_at != null)
    throw new ApiError("member_not_active");
  const lifecycle = computeLifecycle(row, now);
  if (isTerminal(lifecycle)) throw new ApiError("activity_terminal");

  const conversationId = await groupConversationId(env, activityId);
  const eventId = crypto.randomUUID();
  // One batch: remove the member, clear their group read position, and record
  // the member_removed notice event + in-app notice + pending email row.
  // The event key/facts read m.join_no from the updated row inside the batch:
  // a concurrent leave+rejoin before this batch can bump join_no, and the
  // occurrence must match the generation that was actually removed.
  const results = await env.DB.batch([
    env.DB.prepare(
      `UPDATE activity_member SET left_at = ?, left_reason = 'removed'
        WHERE activity_id = ? AND user_id = ? AND left_at IS NULL
          AND EXISTS (SELECT 1 FROM activity a
                       WHERE a.id = ? AND a.host_user_id = ? AND a.cancelled_at IS NULL
                         AND ((a.confirmed_at IS NULL AND a.starts_at > ?)
                              OR (a.confirmed_at IS NOT NULL AND a.ends_at > ?)))`,
    ).bind(now, activityId, targetUserId, activityId, hostUserId, now, now),
    env.DB.prepare(
      `DELETE FROM conversation_read
        WHERE user_id = ? AND conversation_id = ?
          AND EXISTS (SELECT 1 FROM activity_member m
                       WHERE m.activity_id = ? AND m.user_id = ? AND m.left_at = ? AND m.left_reason = 'removed')`,
    ).bind(targetUserId, conversationId ?? "", activityId, targetUserId, now),
    env.DB.prepare(
      `INSERT OR IGNORE INTO activity_notice_event
         (id, activity_id, kind, occurrence_key, occurred_at, created_at, facts)
       SELECT ?, ?, 'member_removed',
              'removed:' || m.user_id || ':' || m.join_no,
              ?, ?,
              json_object(
                'plan_revision', ?, 'starts_at', ?, 'ends_at', ?, 'timezone', ?, 'location_name', ?, 'join_no', m.join_no
              )
         FROM activity_member m
        WHERE m.activity_id = ? AND m.user_id = ? AND m.left_at = ? AND m.left_reason = 'removed'`,
    ).bind(
      eventId,
      activityId,
      now,
      now,
      row.plan_revision,
      row.starts_at,
      row.ends_at,
      row.timezone,
      row.location_name,
      activityId,
      targetUserId,
      now,
    ),
    env.DB.prepare(
      `INSERT OR IGNORE INTO activity_notice (event_id, user_id, created_at)
       SELECT ?, ?, ?
        WHERE EXISTS (SELECT 1 FROM activity_notice_event e WHERE e.id = ? AND e.activity_id = ?)`,
    ).bind(eventId, targetUserId, now, eventId, activityId),
    env.DB.prepare(
      `INSERT OR IGNORE INTO activity_notice_email
         (event_id, user_id, state, attempt_count, next_attempt_at)
       SELECT n.event_id, n.user_id, 'pending', 0, ?
         FROM activity_notice n JOIN users u ON u.id = n.user_id
        WHERE n.event_id = ? AND n.user_id = ? AND u.email_verified = 1 AND u.status = 'active'
          AND EXISTS (SELECT 1 FROM activity_notice_event e WHERE e.id = ? AND e.activity_id = ?)`,
    ).bind(now, eventId, targetUserId, eventId, activityId),
    env.DB.prepare(
      `UPDATE activity SET updated_at = ?
        WHERE id = ?
          AND EXISTS (SELECT 1 FROM activity_member m
                       WHERE m.activity_id = activity.id AND m.user_id = ?
                         AND m.left_at = ? AND m.left_reason = 'removed')`,
    ).bind(now, activityId, targetUserId, now),
    env.DB.prepare(
      `UPDATE conversation SET updated_at = MAX(updated_at, ?)
        WHERE kind = 'activity_group' AND activity_id = ?
          AND EXISTS (SELECT 1 FROM activity_member m
                       WHERE m.activity_id = conversation.activity_id AND m.user_id = ?
                         AND m.left_at = ? AND m.left_reason = 'removed')`,
    ).bind(now, activityId, targetUserId, now),
  ]);
  if ((results[0]?.meta.changes ?? 0) !== 1) {
    const fresh = await getActivityRow(env, activityId);
    if (!fresh) throw new ApiError("not_found");
    const freshTarget =
      targetUserId === fresh.host_user_id
        ? null
        : await getMembership(env, activityId, targetUserId);
    if (!freshTarget || freshTarget.left_at != null) throw new ApiError("member_not_active");
    const freshLifecycle = computeLifecycle(fresh, Date.now());
    if (isTerminal(freshLifecycle)) throw new ApiError("activity_terminal");
    throw new ApiError("internal_error");
  }
  return { removed: true, user_id: targetUserId };
}

function encodeActivityCursor(startsAt: number, id: string): string {
  const bytes = new TextEncoder().encode(JSON.stringify([startsAt, id]));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/gu, "-").replace(/\//gu, "_").replace(/=+$/u, "");
}

function decodeActivityCursor(cursor: string): { startsAt: number; id: string } {
  try {
    const normalized = cursor.replace(/-/gu, "+").replace(/_/gu, "/");
    const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
    if (
      Array.isArray(parsed) &&
      parsed.length === 2 &&
      typeof parsed[0] === "number" &&
      Number.isFinite(parsed[0]) &&
      typeof parsed[1] === "string"
    ) {
      return { startsAt: parsed[0], id: parsed[1] };
    }
  } catch {
    // Fall through to validation_failed.
  }
  throw new ApiError("validation_failed", {
    errors: [{ path: "query.cursor", code: "invalid_value" }],
  });
}

export interface ListActivitiesInput {
  cityId: string | undefined;
  locationId: string | undefined;
  type: string | undefined;
  tagIds: string[];
  limit: number;
  cursor: string | null;
}

export async function listPublicActivities(
  env: Env,
  input: ListActivitiesInput,
): Promise<{ items: ActivityPublic[]; next_cursor: string | null }> {
  if (!input.cityId && !input.locationId) {
    throw new ApiError("validation_failed", {
      errors: [{ path: "query.city_id", code: "invalid_type" }],
    });
  }
  // The cursor error is reported after the city checks (same order as
  // resolving the city first) but must not stop the batched queries.
  let cursor: { startsAt: number; id: string } | null = null;
  let cursorError: ApiError | null = null;
  if (input.cursor) {
    try {
      cursor = decodeActivityCursor(input.cursor);
    } catch (error) {
      cursorError = error instanceof ApiError ? error : new ApiError("validation_failed");
    }
  }
  const now = Date.now();
  const cityStatement = input.locationId
    ? env.DB.prepare(
        `SELECT l.region_id, r.level, r.service_enabled
         FROM location l JOIN region r ON r.id = l.region_id
        WHERE l.id = ?`,
      ).bind(input.locationId)
    : env.DB.prepare(
        "SELECT id FROM region WHERE id = ? AND level = 'city' AND service_enabled = 1",
      ).bind(input.cityId ?? "");
  const params: unknown[] = [input.locationId ?? input.cityId ?? "", now];
  let filters = "";
  if (input.locationId) {
    filters += " AND a.primary_location_id = ?";
    params.push(input.locationId);
  }
  if (input.type) {
    filters += " AND a.type = ?";
    params.push(input.type);
  }
  for (const tagId of input.tagIds) {
    filters +=
      " AND EXISTS (SELECT 1 FROM activity_tag at WHERE at.activity_id = a.id AND at.tag_id = ?)";
    params.push(tagId);
  }
  if (cursor) {
    filters += " AND (a.starts_at > ? OR (a.starts_at = ? AND a.id > ?))";
    params.push(cursor.startsAt, cursor.startsAt, cursor.id);
  }
  const cityRegionExpr = input.locationId ? "(SELECT region_id FROM location WHERE id = ?)" : "?";
  const listStatement = env.DB.prepare(
    `${ACTIVITY_SELECT}
      WHERE l.region_id = ${cityRegionExpr}
        AND a.cancelled_at IS NULL
        AND a.recruitment_open = 1
        AND a.starts_at > ?
        AND (1 + (SELECT COUNT(*) FROM activity_member m
                   WHERE m.activity_id = a.id AND m.left_at IS NULL)) < a.capacity
        ${filters}
      ORDER BY a.starts_at ASC, a.id ASC
      LIMIT ?`,
  ).bind(...params, input.limit + 1);
  const results = await env.DB.batch([cityStatement, listStatement]);

  if (input.locationId) {
    const location = batchRows<{
      region_id: string;
      level: string;
      service_enabled: number;
    }>(results[0])[0];
    if (!location) throw new ApiError("not_found");
    if (input.cityId && input.cityId !== location.region_id) {
      throw new ApiError("validation_failed", {
        errors: [{ path: "query.city_id", code: "invalid_value" }],
      });
    }
    if (location.level !== "city" || location.service_enabled !== 1) {
      throw new ApiError("city_not_open");
    }
  } else if (!batchRows<{ id: string }>(results[0])[0]) {
    throw new ApiError("city_not_open");
  }
  if (cursorError) throw cursorError;

  const all = batchRows<ActivityRow>(results[1]);
  const page = all.slice(0, input.limit);
  let goingById = new Map<string, number>();
  let tagsById = new Map<string, ActivityTag[]>();
  if (page.length > 0) {
    const pageIds = page.map((row) => row.id);
    const marks = placeholders(pageIds.length);
    const [countsResult, tagsResult] = await env.DB.batch([
      env.DB.prepare(
        `SELECT activity_id, COUNT(*) AS n FROM activity_member
          WHERE left_at IS NULL AND activity_id IN (${marks})
          GROUP BY activity_id`,
      ).bind(...pageIds),
      env.DB.prepare(
        `SELECT at.activity_id, t.id, t.name FROM activity_tag at JOIN tag t ON t.id = at.tag_id
          WHERE at.activity_id IN (${marks}) ORDER BY t.name COLLATE NOCASE, t.id`,
      ).bind(...pageIds),
    ]);
    goingById = new Map(
      batchRows<{ activity_id: string; n: number }>(countsResult).map((item) => [
        item.activity_id,
        item.n,
      ]),
    );
    tagsById = new Map();
    for (const item of batchRows<ActivityTag & { activity_id: string }>(tagsResult)) {
      const tag = { id: item.id, name: item.name };
      const list = tagsById.get(item.activity_id);
      if (list) list.push(tag);
      else tagsById.set(item.activity_id, [tag]);
    }
  }
  const items = page.map((row) =>
    buildActivityPublicFrom(row, goingById.get(row.id) ?? 0, tagsById.get(row.id) ?? [], now),
  );
  const last = page[page.length - 1];
  const nextCursor =
    all.length > input.limit && last ? encodeActivityCursor(last.starts_at, last.id) : null;
  return { items, next_cursor: nextCursor };
}

export async function listActivityMembers(
  env: Env,
  userId: string,
  activityId: string,
): Promise<{ items: ActivityMember[] }> {
  const results = await env.DB.batch([
    env.DB.prepare(`${ACTIVITY_SELECT} WHERE a.id = ?`).bind(activityId),
    env.DB.prepare(
      `SELECT joined_at, join_no, left_at, left_reason, group_after_message_id
         FROM activity_member WHERE activity_id = ? AND user_id = ?`,
    ).bind(activityId, userId),
    env.DB.prepare(
      `SELECT m.user_id, u.nickname, u.image AS avatar_url, m.joined_at
         FROM activity_member m JOIN users u ON u.id = m.user_id
        WHERE m.activity_id = ? AND m.left_at IS NULL
        ORDER BY m.joined_at ASC, m.user_id ASC`,
    ).bind(activityId),
  ]);
  const row = batchRows<ActivityRow>(results[0])[0];
  if (!row) throw new ApiError("not_found");
  if (row.host_user_id !== userId) {
    const membership = batchRows<MembershipRow>(results[1])[0];
    if (!membership || membership.left_at != null) throw new ApiError("not_found");
  }
  const members = batchRows<{
    user_id: string;
    nickname: string | null;
    avatar_url: string | null;
    joined_at: number;
  }>(results[2]);
  const items: ActivityMember[] = [
    {
      user_id: row.host_user_id,
      nickname: row.host_nickname,
      avatar_url: row.host_image,
      role: "host",
      joined_at: iso(row.created_at)!,
      left_at: null,
      left_reason: null,
    },
    ...members.map((member) => ({
      user_id: member.user_id,
      nickname: member.nickname,
      avatar_url: member.avatar_url,
      role: "member" as const,
      joined_at: iso(member.joined_at)!,
      left_at: null,
      left_reason: null,
    })),
  ];
  return { items };
}

export interface MyActivitiesInput {
  role: "joined" | "hosted" | undefined;
  when: "upcoming" | "past" | undefined;
  limit: number;
  cursor: string | null;
}

export async function listMyActivities(
  env: Env,
  userId: string,
  input: MyActivitiesInput,
): Promise<{ items: ActivityDetail[]; next_cursor: string | null }> {
  const now = Date.now();
  const cursor = input.cursor ? decodeActivityCursor(input.cursor) : null;
  const params: unknown[] = [];
  let filters = "";
  if (input.role === "joined") {
    filters += ` AND a.host_user_id <> ? AND EXISTS (SELECT 1 FROM activity_member m
                 WHERE m.activity_id = a.id AND m.user_id = ? AND m.left_at IS NULL)`;
    params.push(userId, userId);
  } else if (input.role === "hosted") {
    filters += " AND a.host_user_id = ?";
    params.push(userId);
  } else {
    filters += ` AND (a.host_user_id = ? OR EXISTS (SELECT 1 FROM activity_member m
                 WHERE m.activity_id = a.id AND m.user_id = ? AND m.left_at IS NULL))`;
    params.push(userId, userId);
  }
  if (input.when === "upcoming") {
    filters += ` AND a.cancelled_at IS NULL
      AND ((a.confirmed_at IS NULL AND a.starts_at > ?) OR (a.confirmed_at IS NOT NULL AND a.ends_at > ?))`;
    params.push(now, now);
  } else if (input.when === "past") {
    filters += ` AND (a.cancelled_at IS NOT NULL
      OR (a.confirmed_at IS NULL AND a.starts_at <= ?) OR (a.confirmed_at IS NOT NULL AND a.ends_at <= ?))`;
    params.push(now, now);
  }
  if (cursor) {
    filters += " AND (a.starts_at < ? OR (a.starts_at = ? AND a.id < ?))";
    params.push(cursor.startsAt, cursor.startsAt, cursor.id);
  }
  const rows = await env.DB.prepare(
    `SELECT a.id, a.starts_at FROM activity a WHERE 1 = 1 ${filters}
      ORDER BY a.starts_at DESC, a.id DESC
      LIMIT ?`,
  )
    .bind(...params, input.limit + 1)
    .all<{ id: string; starts_at: number }>();
  const all = rows.results ?? [];
  const page = all.slice(0, input.limit);
  const details = await loadActivityDetails(
    env,
    page.map((row) => row.id),
    userId,
  );
  const items: ActivityDetail[] = [];
  for (const row of page) {
    const detail = details.get(row.id);
    if (!detail) throw new ApiError("not_found");
    items.push(detail);
  }
  const last = page[page.length - 1];
  const nextCursor =
    all.length > input.limit && last ? encodeActivityCursor(last.starts_at, last.id) : null;
  return { items, next_cursor: nextCursor };
}

const LOCATION_QUERY_MAX_LENGTH = 50;
const LOCATION_QUERY_MAX_TERMS = 5;

function locationQueryTerms(raw: string | undefined): string[] {
  const trimmed = (raw ?? "").trim();
  if (trimmed.length === 0) return [];
  if (trimmed.length > LOCATION_QUERY_MAX_LENGTH) {
    throw new ApiError("validation_failed", {
      errors: [{ path: "query.q", code: "too_big" }],
    });
  }
  const terms = trimmed.split(/\s+/).filter((term) => term.length > 0);
  if (terms.length > LOCATION_QUERY_MAX_TERMS) {
    throw new ApiError("validation_failed", {
      errors: [{ path: "query.q", code: "too_many" }],
    });
  }
  return terms;
}

async function loadLocationTags(
  env: Env,
  locationIds: readonly string[],
): Promise<Map<string, { id: string; name: string }[]>> {
  const byLocation = new Map<string, { id: string; name: string }[]>();
  if (locationIds.length === 0) return byLocation;
  const placeholders = locationIds.map(() => "?").join(", ");
  const rows = await env.DB.prepare(
    `SELECT lt.location_id, t.id, t.name
       FROM location_tag lt JOIN tag t ON t.id = lt.tag_id
      WHERE lt.location_id IN (${placeholders})
      ORDER BY t.name COLLATE NOCASE, t.id`,
  )
    .bind(...locationIds)
    .all<{ location_id: string; id: string; name: string }>();
  for (const row of rows.results ?? []) {
    const list = byLocation.get(row.location_id);
    const tag = { id: row.id, name: row.name };
    if (list) list.push(tag);
    else byLocation.set(row.location_id, [tag]);
  }
  return byLocation;
}

const OPEN_ACTIVITY_COUNT_SQL = `(SELECT COUNT(*) FROM activity a
              WHERE a.primary_location_id = l.id AND a.cancelled_at IS NULL AND a.confirmed_at IS NULL
                AND a.recruitment_open = 1 AND a.starts_at > ?
                AND (1 + (SELECT COUNT(*) FROM activity_member m WHERE m.activity_id = a.id AND m.left_at IS NULL)) < a.capacity)`;

export async function listPublicLocations(
  env: Env,
  input: {
    cityId: string | undefined;
    q?: string | undefined;
    type?: string | undefined;
    hasOpen?: boolean | undefined;
    tagIds: string[];
    limit: number;
    cursor: string | null;
  },
) {
  const terms = locationQueryTerms(input.q);
  if (!input.cityId) {
    throw new ApiError("validation_failed", {
      errors: [{ path: "query.city_id", code: "invalid_type" }],
    });
  }
  const city = await env.DB.prepare(
    "SELECT id FROM region WHERE id = ? AND level = 'city' AND service_enabled = 1",
  )
    .bind(input.cityId)
    .first<{ id: string }>();
  if (!city) throw new ApiError("city_not_open");
  if (input.type === "other") return { items: [], next_cursor: null };
  const now = Date.now();
  const params: unknown[] = [now, input.cityId];
  let filters = "";
  for (const tagId of [...new Set(input.tagIds.filter((id) => id.length > 0))]) {
    filters += ` AND EXISTS (SELECT 1 FROM location_tag lt WHERE lt.location_id = l.id AND lt.tag_id = ?)`;
    params.push(tagId);
  }
  for (const term of terms) {
    // D1's SQLite rejects LIKE patterns longer than 50 bytes, but q allows 50-char terms.
    // instr(lower(...), lower(?)) is the same literal ASCII-insensitive substring match.
    filters += ` AND (instr(lower(l.name), lower(?)) > 0 OR instr(lower(l.description), lower(?)) > 0 OR instr(lower(coalesce(l.address, '')), lower(?)) > 0)`;
    params.push(term, term, term);
  }
  if (input.type !== undefined) {
    filters += ` AND EXISTS (SELECT 1 FROM json_each(l.suitable_activity_types) WHERE json_each.value = ?)`;
    params.push(input.type);
  }
  if (input.hasOpen === true) {
    filters += ` AND ${OPEN_ACTIVITY_COUNT_SQL} > 0`;
    params.push(now);
  }
  if (input.cursor) {
    filters += " AND l.id > ?";
    params.push(input.cursor);
  }
  const rows = await env.DB.prepare(
    `SELECT l.id, l.region_id, l.name, l.description, l.address, l.suitable_activity_types, l.images,
            ${OPEN_ACTIVITY_COUNT_SQL} AS open_activity_count
       FROM location l
      WHERE l.region_id = ? AND l.status = 'published'${filters}
      ORDER BY l.id ASC
      LIMIT ?`,
  )
    .bind(...params, input.limit + 1)
    .all<{
      id: string;
      region_id: string;
      name: string;
      description: string;
      address: string | null;
      suitable_activity_types: string;
      images: string;
      open_activity_count: number;
    }>();
  const all = rows.results ?? [];
  const page = all.slice(0, input.limit);
  const tagsByLocation = await loadLocationTags(
    env,
    page.map((row) => row.id),
  );
  const items = page.map((r) => ({
    id: r.id,
    region_id: r.region_id,
    name: r.name,
    description: r.description,
    address: r.address,
    suitable_activity_types: JSON.parse(r.suitable_activity_types) as string[],
    tags: tagsByLocation.get(r.id) ?? [],
    images: JSON.parse(r.images) as string[],
    open_activity_count: r.open_activity_count,
  }));
  const nextCursor = all.length > input.limit ? (page[page.length - 1]?.id ?? null) : null;
  return { items, next_cursor: nextCursor };
}

export async function getPublicLocation(env: Env, id: string) {
  const now = Date.now();
  const row = await env.DB.prepare(
    `SELECT l.id, l.region_id, l.name, l.description, l.address, l.suitable_activity_types, l.images,
            l.status,
            ${OPEN_ACTIVITY_COUNT_SQL} AS open_activity_count,
            EXISTS (SELECT 1 FROM activity a2 WHERE a2.primary_location_id = l.id) AS referenced
       FROM location l WHERE l.id = ?`,
  )
    .bind(now, id)
    .first<{
      id: string;
      region_id: string;
      name: string;
      description: string;
      address: string | null;
      suitable_activity_types: string;
      images: string;
      status: string;
      open_activity_count: number;
      referenced: number;
    }>();
  if (!row) throw new ApiError("not_found");
  if (row.status === "draft") throw new ApiError("not_found");
  if (row.status === "archived" && row.referenced !== 1) throw new ApiError("not_found");
  const tagsByLocation = await loadLocationTags(env, [row.id]);
  return {
    id: row.id,
    region_id: row.region_id,
    name: row.name,
    description: row.description,
    address: row.address,
    suitable_activity_types: JSON.parse(row.suitable_activity_types) as string[],
    tags: tagsByLocation.get(row.id) ?? [],
    images: JSON.parse(row.images) as string[],
    open_activity_count: row.open_activity_count,
  };
}
