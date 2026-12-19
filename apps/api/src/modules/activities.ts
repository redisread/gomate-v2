import type { Env } from "../env";
import { ApiError } from "../http/problem";
import type { ActivityDetailSchema, ActivityPublicSchema } from "../http/schemas";
import type { z } from "@hono/zod-openapi";

type ActivityPublic = z.infer<typeof ActivityPublicSchema>;
type ActivityDetail = z.infer<typeof ActivityDetailSchema>;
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
  location_region_id: string;
  location_name: string;
  location_address: string | null;
  host_nickname: string | null;
  host_image: string | null;
}

export function iso(ms: number | null): string | null {
  return ms == null ? null : new Date(ms).toISOString();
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
  return env.DB.prepare(
    `SELECT a.id, a.host_user_id, a.primary_location_id, a.is_multi_stop, a.type, a.title,
            a.description, a.starts_at, a.ends_at, a.timezone, a.capacity, a.recruitment_open,
            a.confirmed_at, a.cancelled_at, a.plan_revision, a.created_at, a.updated_at,
            l.region_id AS location_region_id, l.name AS location_name, l.address AS location_address,
            u.nickname AS host_nickname, u.image AS host_image
       FROM activity a
       JOIN location l ON l.id = a.primary_location_id
       JOIN users u ON u.id = a.host_user_id
      WHERE a.id = ?`,
  )
    .bind(id)
    .first<ActivityRow>();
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

async function getMembership(env: Env, activityId: string, userId: string): Promise<MembershipRow | null> {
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

export async function buildActivityPublic(env: Env, row: ActivityRow): Promise<ActivityPublic> {
  const now = Date.now();
  const going = 1 + (await activeMemberCount(env, row.id));
  const tagsResult = await env.DB.prepare(
    `SELECT t.id, t.name FROM activity_tag at JOIN tag t ON t.id = at.tag_id
      WHERE at.activity_id = ? ORDER BY t.name COLLATE NOCASE, t.id`,
  )
    .bind(row.id)
    .all<{ id: string; name: string }>();
  const lifecycle = computeLifecycle(row, now);
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    type: row.type as ActivityPublic["type"],
    tags: tagsResult.results ?? [],
    primary_location: {
      id: row.primary_location_id,
      region_id: row.location_region_id,
      name: row.location_name,
      address: row.location_address,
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

export async function getActivityDetail(
  env: Env,
  id: string,
  viewerId: string | null,
): Promise<ActivityDetail> {
  const row = await getActivityRow(env, id);
  if (!row) throw new ApiError("not_found");
  const base = await buildActivityPublic(env, row);
  if (!viewerId) return { ...base, viewer: null };

  const now = Date.now();
  const lifecycle = base.lifecycle;
  const terminal = isTerminal(lifecycle);
  const membership = await getMembership(env, id, viewerId);
  const isHost = row.host_user_id === viewerId;
  const isActiveMember = membership != null && membership.left_at == null;
  const conversationId = await groupConversationId(env, id);
  const locationAvailable = await locationIsAvailable(env, row.primary_location_id);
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
  if (title.length < 1 || title.length > 60) {
    throw new ApiError("validation_failed", {
      errors: [{ path: "body.title", code: "too_small" }],
    });
  }
  const description = normalizeDescription(input.description);
  if (description.length > 2000) {
    throw new ApiError("validation_failed", {
      errors: [{ path: "body.description", code: "too_big" }],
    });
  }
  const startsAt = Date.parse(input.starts_at);
  const endsAt = Date.parse(input.ends_at);
  if (!Number.isFinite(startsAt) || !Number.isFinite(endsAt) || endsAt <= startsAt || startsAt <= now) {
    throw new ApiError("invalid_schedule");
  }
  if (!Number.isInteger(input.capacity) || input.capacity < 2 || input.capacity > 100) {
    throw new ApiError("validation_failed", {
      errors: [{ path: "body.capacity", code: "invalid_value" }],
    });
  }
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

  const existing = await env.DB.prepare(
    "SELECT payload_hash, activity_id FROM activity_publish_request WHERE host_user_id = ? AND request_key = ?",
  )
    .bind(hostUserId, input.request_key)
    .first<{ payload_hash: string; activity_id: string }>();
  if (existing) {
    if (existing.payload_hash !== payloadHash) throw new ApiError("request_key_conflict");
    return { status: 200, detail: await getActivityDetail(env, existing.activity_id, hostUserId) };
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
    const found = await env.DB.prepare(`SELECT COUNT(*) AS n FROM tag WHERE id IN (${placeholders})`)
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
      `INSERT OR IGNORE INTO conversation (id, kind, activity_id, created_at)
       SELECT ?, 'activity_group', ?, ?
        WHERE EXISTS (SELECT 1 FROM activity WHERE id = ?)`,
    ).bind(conversationId, activityId, now, activityId),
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
  if (row.plan_revision !== input.plan_revision) {
    throw new ApiError("plan_changed", { extra: { current_plan_revision: row.plan_revision } });
  }
  const lifecycle = computeLifecycle(row, now);
  if (isTerminal(lifecycle)) {
    throw new ApiError(row.cancelled_at != null ? "activity_terminal" : "activity_terminal");
  }
  if (row.confirmed_at != null || lifecycle === "in_progress") {
    throw new ApiError("activity_locked");
  }

  const title = input.title === undefined ? row.title : normalizeTitle(input.title);
  if (title.length < 1 || title.length > 60) {
    throw new ApiError("validation_failed", {
      errors: [{ path: "body.title", code: "too_small" }],
    });
  }
  const description =
    input.description === undefined ? row.description : normalizeDescription(input.description);
  const type = input.type ?? row.type;
  const capacity = input.capacity ?? row.capacity;
  const isMultiStop = input.is_multi_stop === undefined ? row.is_multi_stop === 1 : input.is_multi_stop;
  const startsAt = input.starts_at === undefined ? row.starts_at : Date.parse(input.starts_at);
  const endsAt = input.ends_at === undefined ? row.ends_at : Date.parse(input.ends_at);
  if (!Number.isFinite(startsAt) || !Number.isFinite(endsAt) || endsAt <= startsAt || startsAt <= now) {
    throw new ApiError("invalid_schedule");
  }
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
  const tagIds = input.tag_ids === undefined ? null : normalizeTagIds(input.tag_ids);
  if (tagIds) {
    if (tagIds.length > 0) {
      const placeholders = tagIds.map(() => "?").join(", ");
      const found = await env.DB.prepare(`SELECT COUNT(*) AS n FROM tag WHERE id IN (${placeholders})`)
        .bind(...tagIds)
        .first<{ n: number }>();
      if ((found?.n ?? 0) !== tagIds.length) throw new ApiError("unknown_tag");
    }
  }

  const going = 1 + (await activeMemberCount(env, activityId));
  if (capacity < going) throw new ApiError("capacity_below_going");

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
  const results = await env.DB.batch(statements);
  if ((results[0]?.meta.changes ?? 0) !== 1) {
    const fresh = await getActivityRow(env, activityId);
    if (fresh && fresh.plan_revision !== input.plan_revision) {
      throw new ApiError("plan_changed", { extra: { current_plan_revision: fresh.plan_revision } });
    }
    const freshLifecycle = fresh ? computeLifecycle(fresh, Date.now()) : "ended";
    throw new ApiError(isTerminal(freshLifecycle) ? "activity_terminal" : "activity_locked");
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
  if (existing?.left_reason === "removed") throw new ApiError("removed_cannot_rejoin");
  if (row.plan_revision !== planRevision) {
    throw new ApiError("plan_changed", { extra: { current_plan_revision: row.plan_revision } });
  }
  const lifecycle = computeLifecycle(row, now);
  if (lifecycle === "cancelled") throw new ApiError("activity_cancelled");
  if (now >= row.starts_at) throw new ApiError("activity_started");
  if (row.confirmed_at != null || row.recruitment_open !== 1) throw new ApiError("recruitment_closed");
  if (!(await locationIsAvailable(env, row.primary_location_id))) {
    throw new ApiError("location_not_available");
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

  const results = await env.DB.batch([insert, diagnose]);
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
  if (state.member_left_reason === "removed") throw new ApiError("removed_cannot_rejoin");
  if (state.cancelled_at != null) throw new ApiError("activity_cancelled");
  if (now >= state.starts_at) throw new ApiError("activity_started");
  if (state.confirmed_at != null || state.recruitment_open !== 1) throw new ApiError("recruitment_closed");
  if (state.plan_revision !== planRevision) {
    throw new ApiError("plan_changed", { extra: { current_plan_revision: state.plan_revision } });
  }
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
  throw new ApiError("activity_full", {
    extra: { capacity: state.capacity, going_count: state.going_count },
  });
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
  if (lifecycle === "cancelled") throw new ApiError("activity_cancelled");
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
  ]);
  if ((results[0]?.meta.changes ?? 0) !== 1) {
    return getActivityDetail(env, activityId, userId);
  }
  return getActivityDetail(env, activityId, userId);
}

export async function listPublicLocations(
  env: Env,
  input: { cityId: string | undefined; tagIds: string[]; limit: number; cursor: string | null },
) {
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
  const now = Date.now();
  const params: unknown[] = [now, input.cityId];
  let tagFilter = "";
  for (const tagId of input.tagIds) {
    tagFilter += ` AND EXISTS (SELECT 1 FROM location_tag lt WHERE lt.location_id = l.id AND lt.tag_id = ?)`;
    params.push(tagId);
  }
  let cursorFilter = "";
  if (input.cursor) {
    cursorFilter = " AND l.id > ?";
    params.push(input.cursor);
  }
  const rows = await env.DB.prepare(
    `SELECT l.id, l.region_id, l.name, l.description, l.address, l.suitable_activity_types, l.images,
            (SELECT COUNT(*) FROM activity a
              WHERE a.primary_location_id = l.id AND a.cancelled_at IS NULL AND a.confirmed_at IS NULL
                AND a.recruitment_open = 1 AND a.starts_at > ?
                AND (1 + (SELECT COUNT(*) FROM activity_member m WHERE m.activity_id = a.id AND m.left_at IS NULL)) < a.capacity
            ) AS open_activity_count
       FROM location l
      WHERE l.region_id = ? AND l.status = 'published'${tagFilter}${cursorFilter}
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
  const items = all.slice(0, input.limit).map((r) => ({
    id: r.id,
    region_id: r.region_id,
    name: r.name,
    description: r.description,
    address: r.address,
    suitable_activity_types: JSON.parse(r.suitable_activity_types) as string[],
    images: JSON.parse(r.images) as string[],
    open_activity_count: r.open_activity_count,
  }));
  const nextCursor = all.length > input.limit ? (all[input.limit - 1]?.id ?? null) : null;
  return { items, next_cursor: nextCursor };
}

export async function getPublicLocation(env: Env, id: string) {
  const now = Date.now();
  const row = await env.DB.prepare(
    `SELECT l.id, l.region_id, l.name, l.description, l.address, l.suitable_activity_types, l.images,
            l.status,
            (SELECT COUNT(*) FROM activity a
              WHERE a.primary_location_id = l.id AND a.cancelled_at IS NULL AND a.confirmed_at IS NULL
                AND a.recruitment_open = 1 AND a.starts_at > ?
                AND (1 + (SELECT COUNT(*) FROM activity_member m WHERE m.activity_id = a.id AND m.left_at IS NULL)) < a.capacity
            ) AS open_activity_count,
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
  return {
    id: row.id,
    region_id: row.region_id,
    name: row.name,
    description: row.description,
    address: row.address,
    suitable_activity_types: JSON.parse(row.suitable_activity_types) as string[],
    images: JSON.parse(row.images) as string[],
    open_activity_count: row.open_activity_count,
  };
}
