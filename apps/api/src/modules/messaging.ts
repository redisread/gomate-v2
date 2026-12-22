import type { z } from "@hono/zod-openapi";
import type { Env } from "../env";
import { ApiError } from "../http/problem";
import type {
  BlockedUserSchema,
  ConversationSchema,
  MessageReportResultSchema,
  MessageSchema,
  ReadStateSchema,
} from "../http/schemas";
import { consumeThrottle, THROTTLE_POLICIES } from "../throttle";
import { computeLifecycle, iso } from "./activities";

type Conversation = z.infer<typeof ConversationSchema>;
type Message = z.infer<typeof MessageSchema>;
type MessageReportResult = z.infer<typeof MessageReportResultSchema>;
type BlockedUser = z.infer<typeof BlockedUserSchema>;
type ReadState = z.infer<typeof ReadStateSchema>;
type Lifecycle = NonNullable<Conversation["activity"]>["lifecycle"];

type MessageKind = Message["kind"];

interface ConversationRow {
  id: string;
  kind: "activity_group" | "direct";
  activity_id: string | null;
  dm_low_user_id: string | null;
  dm_high_user_id: string | null;
  announcement_body: string | null;
  announcement_revision: number;
  created_at: number;
  updated_at: number;
}

interface ConversationActivityRow {
  id: string;
  host_user_id: string;
  title: string;
  starts_at: number;
  ends_at: number;
  timezone: string;
  confirmed_at: number | null;
  cancelled_at: number | null;
}

interface ConversationAccess {
  conversation: ConversationRow;
  kind: "activity_group" | "direct";
  peerId: string | null;
  activity: ConversationActivityRow | null;
  role: "host" | "member" | null;
  joinNo: number | null;
  afterMessageId: number | null;
}

interface MessageRow {
  id: number;
  conversation_id: string;
  sender_user_id: string | null;
  body: string | null;
  kind: MessageKind;
  context_activity_id: string | null;
  op_key: string;
  created_at: number;
  hidden_at: number | null;
  sender_nickname: string | null;
  sender_image: string | null;
}

const MESSAGE_SELECT = `SELECT m.id, m.conversation_id, m.sender_user_id, m.body, m.kind,
       m.context_activity_id, m.op_key, m.created_at, m.hidden_at,
       u.nickname AS sender_nickname, u.image AS sender_image
  FROM message m
  LEFT JOIN users u ON u.id = m.sender_user_id`;

function isTerminalLifecycle(lifecycle: Lifecycle): boolean {
  return lifecycle === "cancelled" || lifecycle === "unformed" || lifecycle === "ended";
}

function normalizeBody(body: string): string {
  return body.trim();
}

function bodyError(code: "too_small" | "too_big"): ApiError {
  return new ApiError("validation_failed", {
    errors: [{ path: "body.body", code }],
  });
}

function toMessageDto(row: MessageRow): Message {
  const hidden = row.hidden_at != null;
  return {
    id: String(row.id),
    conversation_id: row.conversation_id,
    kind: row.kind,
    sender:
      row.sender_user_id == null
        ? null
        : {
            user_id: row.sender_user_id,
            nickname: row.sender_nickname,
            avatar_url: row.sender_image,
          },
    body: hidden ? null : row.body,
    context_activity_id: row.context_activity_id,
    hidden,
    created_at: iso(row.created_at)!,
  };
}

async function loadConversationRow(env: Env, id: string): Promise<ConversationRow | null> {
  return env.DB.prepare(
    `SELECT id, kind, activity_id, dm_low_user_id, dm_high_user_id,
            announcement_body, announcement_revision, created_at, updated_at
       FROM conversation WHERE id = ?`,
  )
    .bind(id)
    .first<ConversationRow>();
}

async function loadConversationActivity(
  env: Env,
  id: string | null,
): Promise<ConversationActivityRow | null> {
  if (!id) return null;
  return env.DB.prepare(
    `SELECT id, host_user_id, title, starts_at, ends_at, timezone, confirmed_at, cancelled_at
       FROM activity WHERE id = ?`,
  )
    .bind(id)
    .first<ConversationActivityRow>();
}

/**
 * Recomputes current access from the authoritative activity/member rows on
 * every call. Exited, removed or never-eligible viewers get not_found.
 */
async function resolveConversationAccess(
  env: Env,
  conversationId: string,
  viewerId: string,
): Promise<ConversationAccess> {
  const conversation = await loadConversationRow(env, conversationId);
  if (!conversation) throw new ApiError("not_found");

  if (conversation.kind === "direct") {
    const low = conversation.dm_low_user_id;
    const high = conversation.dm_high_user_id;
    if (low !== viewerId && high !== viewerId) throw new ApiError("not_found");
    return {
      conversation,
      kind: "direct",
      peerId: low === viewerId ? high : low,
      activity: null,
      role: null,
      joinNo: null,
      afterMessageId: null,
    };
  }

  const activity = await loadConversationActivity(env, conversation.activity_id);
  if (!activity) throw new ApiError("not_found");
  if (activity.host_user_id === viewerId) {
    return {
      conversation,
      kind: "activity_group",
      peerId: null,
      activity,
      role: "host",
      // Hosts have no activity_member row; generation 1 with no lower bound.
      joinNo: 1,
      afterMessageId: 0,
    };
  }
  const membership = await env.DB.prepare(
    `SELECT join_no, left_at, group_after_message_id
       FROM activity_member WHERE activity_id = ? AND user_id = ?`,
  )
    .bind(activity.id, viewerId)
    .first<{ join_no: number; left_at: number | null; group_after_message_id: number }>();
  if (!membership || membership.left_at != null) throw new ApiError("not_found");
  return {
    conversation,
    kind: "activity_group",
    peerId: null,
    activity,
    role: "member",
    joinNo: membership.join_no,
    afterMessageId: membership.group_after_message_id,
  };
}

async function getLastRead(env: Env, conversationId: string, userId: string): Promise<number> {
  const row = await env.DB.prepare(
    "SELECT last_read_message_id FROM conversation_read WHERE conversation_id = ? AND user_id = ?",
  )
    .bind(conversationId, userId)
    .first<{ last_read_message_id: number }>();
  return row?.last_read_message_id ?? 0;
}

async function unreadStats(
  env: Env,
  access: ConversationAccess,
  viewerId: string,
  lastRead: number,
): Promise<{ count: number; first: number | null }> {
  if (access.kind === "direct") {
    const row = await env.DB.prepare(
      `SELECT COUNT(*) AS n, MIN(id) AS first
         FROM message
        WHERE conversation_id = ?
          AND sender_user_id IS NOT NULL
          AND sender_user_id <> ?
          AND id > ?`,
    )
      .bind(access.conversation.id, viewerId, lastRead)
      .first<{ n: number; first: number | null }>();
    return { count: row?.n ?? 0, first: row?.first ?? null };
  }
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS n, MIN(id) AS first
       FROM message
      WHERE conversation_id = ?
        AND id > ?
        AND id > ?
        AND (sender_user_id IS NULL OR sender_user_id <> ?)`,
  )
    .bind(access.conversation.id, access.afterMessageId ?? 0, lastRead, viewerId)
    .first<{ n: number; first: number | null }>();
  return { count: row?.n ?? 0, first: row?.first ?? null };
}

interface LastMessageRow {
  id: number;
  kind: MessageKind;
  body: string | null;
  hidden_at: number | null;
  created_at: number;
  sender_nickname: string | null;
}

async function loadLastMessage(
  env: Env,
  conversationId: string,
  lowerBound: number | null,
): Promise<LastMessageRow | null> {
  const base = `SELECT m.id, m.kind, m.body, m.hidden_at, m.created_at, u.nickname AS sender_nickname
                  FROM message m
                  LEFT JOIN users u ON u.id = m.sender_user_id
                 WHERE m.conversation_id = ?`;
  if (lowerBound == null) {
    return env.DB.prepare(`${base} ORDER BY m.id DESC LIMIT 1`)
      .bind(conversationId)
      .first<LastMessageRow>();
  }
  return env.DB.prepare(`${base} AND m.id > ? ORDER BY m.id DESC LIMIT 1`)
    .bind(conversationId, lowerBound)
    .first<LastMessageRow>();
}

async function getBlockFlags(
  env: Env,
  first: string,
  second: string,
): Promise<{ firstBlockedSecond: boolean; secondBlockedFirst: boolean }> {
  const row = await env.DB.prepare(
    `SELECT
       EXISTS (SELECT 1 FROM user_block WHERE blocker_user_id = ? AND blocked_user_id = ?) AS first_blocked_second,
       EXISTS (SELECT 1 FROM user_block WHERE blocker_user_id = ? AND blocked_user_id = ?) AS second_blocked_first`,
  )
    .bind(first, second, second, first)
    .first<{ first_blocked_second: number; second_blocked_first: number }>();
  return {
    firstBlockedSecond: row?.first_blocked_second === 1,
    secondBlockedFirst: row?.second_blocked_first === 1,
  };
}

async function loadDmRequest(
  env: Env,
  conversationId: string,
): Promise<{ id: number; sender_user_id: string } | null> {
  return env.DB.prepare(
    `SELECT id, sender_user_id FROM message
      WHERE conversation_id = ? AND kind = 'dm_request'
      ORDER BY id ASC LIMIT 1`,
  )
    .bind(conversationId)
    .first<{ id: number; sender_user_id: string }>();
}

async function recipientHasReplied(
  env: Env,
  conversationId: string,
  recipientId: string,
): Promise<boolean> {
  const row = await env.DB.prepare(
    `SELECT 1 AS ok FROM message
      WHERE conversation_id = ? AND sender_user_id = ? AND kind = 'text'
      LIMIT 1`,
  )
    .bind(conversationId, recipientId)
    .first<{ ok: number }>();
  return row?.ok === 1;
}

async function loadPeer(env: Env, userId: string) {
  return env.DB.prepare("SELECT id, nickname, image, status, deleted_at FROM users WHERE id = ?")
    .bind(userId)
    .first<{
      id: string;
      nickname: string | null;
      image: string | null;
      status: string;
      deleted_at: number | null;
    }>();
}

async function buildConversation(
  env: Env,
  access: ConversationAccess,
  viewerId: string,
  now: number,
): Promise<Conversation> {
  const conversation = access.conversation;
  const lastRead = await getLastRead(env, conversation.id, viewerId);
  const stats = await unreadStats(env, access, viewerId, lastRead);

  if (access.kind === "direct") {
    const peerId = access.peerId!;
    const [peer, blocks, dmRequest, lastMessage] = await Promise.all([
      loadPeer(env, peerId),
      getBlockFlags(env, viewerId, peerId),
      loadDmRequest(env, conversation.id),
      loadLastMessage(env, conversation.id, null),
    ]);
    let awaitingRequester = false;
    if (dmRequest?.sender_user_id === viewerId) {
      awaitingRequester = !(await recipientHasReplied(env, conversation.id, peerId));
    }
    const peerActive = peer?.status === "active" && peer?.deleted_at == null;
    const blockedByMe = blocks.firstBlockedSecond;
    const blockedMe = blocks.secondBlockedFirst;
    return {
      id: conversation.id,
      kind: "direct",
      activity_id: null,
      activity: null,
      peer: {
        user_id: peerId,
        nickname: peer?.nickname ?? null,
        avatar_url: peer?.image ?? null,
      },
      announcement: null,
      membership: null,
      last_read_message_id: String(lastRead),
      first_unread_message_id: stats.first != null ? String(stats.first) : null,
      unread_count: stats.count,
      last_message: lastMessage
        ? {
            id: String(lastMessage.id),
            kind: lastMessage.kind,
            preview: lastMessage.hidden_at != null ? "" : (lastMessage.body ?? ""),
            sender_nickname: lastMessage.sender_nickname,
            created_at: iso(lastMessage.created_at)!,
          }
        : null,
      can_send: !blockedByMe && !blockedMe && peerActive && !awaitingRequester,
      can_change_announcement: false,
      read_only: false,
      blocked_by_me: blockedByMe,
      blocked_me: blockedMe,
      created_at: iso(conversation.created_at)!,
      updated_at: iso(conversation.updated_at)!,
    };
  }

  const activity = access.activity!;
  const lifecycle = computeLifecycle(activity, now);
  const terminal = isTerminalLifecycle(lifecycle);
  const lowerBound = access.afterMessageId ?? 0;
  const lastMessage = await loadLastMessage(env, conversation.id, lowerBound);
  let announcement: Conversation["announcement"] = null;
  if (conversation.announcement_body != null) {
    const event = await env.DB.prepare(
      `SELECT created_at FROM message
        WHERE conversation_id = ? AND kind = 'announcement_changed' AND op_key = ?
        ORDER BY id DESC LIMIT 1`,
    )
      .bind(conversation.id, `announcement:${conversation.announcement_revision}`)
      .first<{ created_at: number }>();
    announcement = {
      body: conversation.announcement_body,
      revision: conversation.announcement_revision,
      updated_at: iso(event?.created_at ?? conversation.created_at)!,
    };
  }
  return {
    id: conversation.id,
    kind: "activity_group",
    activity_id: conversation.activity_id,
    activity: {
      id: activity.id,
      title: activity.title,
      lifecycle,
      starts_at: iso(activity.starts_at)!,
      timezone: activity.timezone,
    },
    peer: null,
    announcement,
    membership: {
      join_no: access.joinNo!,
      after_message_id: String(lowerBound),
      role: access.role!,
    },
    last_read_message_id: String(lastRead),
    first_unread_message_id: stats.first != null ? String(stats.first) : null,
    unread_count: stats.count,
    last_message: lastMessage
      ? {
          id: String(lastMessage.id),
          kind: lastMessage.kind,
          preview: lastMessage.hidden_at != null ? "" : (lastMessage.body ?? ""),
          sender_nickname: lastMessage.sender_nickname,
          created_at: iso(lastMessage.created_at)!,
        }
      : null,
    can_send: !terminal,
    can_change_announcement: access.role === "host" && !terminal,
    read_only: terminal,
    blocked_by_me: false,
    blocked_me: false,
    created_at: iso(conversation.created_at)!,
    updated_at: iso(conversation.updated_at)!,
  };
}

/**
 * Opaque pagination cursor. `syncedAt` pins the incremental-sync watermark
 * sampled before the first query so every page of one pagination sequence
 * returns the same `synced_at`.
 */
function encodeConversationCursor(sortAt: number, id: string, syncedAt: number): string {
  const bytes = new TextEncoder().encode(JSON.stringify([sortAt, id, syncedAt]));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/gu, "-").replace(/\//gu, "_").replace(/=+$/u, "");
}

function decodeConversationCursor(cursor: string): {
  sortAt: number;
  id: string;
  syncedAt: number | null;
} {
  try {
    const normalized = cursor.replace(/-/gu, "+").replace(/_/gu, "/");
    const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
    if (
      Array.isArray(parsed) &&
      (parsed.length === 2 || parsed.length === 3) &&
      typeof parsed[0] === "number" &&
      Number.isFinite(parsed[0]) &&
      typeof parsed[1] === "string"
    ) {
      let syncedAt: number | null = null;
      if (parsed.length === 3) {
        if (typeof parsed[2] !== "number" || !Number.isFinite(parsed[2]) || parsed[2] <= 0) {
          throw new Error("invalid watermark");
        }
        syncedAt = parsed[2];
      }
      return { sortAt: parsed[0], id: parsed[1], syncedAt };
    }
  } catch {
    // Fall through to validation_failed.
  }
  throw new ApiError("validation_failed", {
    errors: [{ path: "query.cursor", code: "invalid_value" }],
  });
}

interface ConversationPageRow {
  id: string;
  kind: "activity_group" | "direct";
  activity_id: string | null;
  dm_low_user_id: string | null;
  dm_high_user_id: string | null;
  announcement_body: string | null;
  announcement_revision: number;
  created_at: number;
  updated_at: number;
  act_id: string | null;
  act_host_user_id: string | null;
  act_title: string | null;
  act_starts_at: number | null;
  act_ends_at: number | null;
  act_timezone: string | null;
  act_confirmed_at: number | null;
  act_cancelled_at: number | null;
  am_join_no: number | null;
  am_left_at: number | null;
  am_group_after_message_id: number | null;
}

function pageMarks(count: number): string {
  return Array.from({ length: count }, () => "?").join(", ");
}

/**
 * Loads everything listConversations needs for one page of conversation ids in
 * a single D1 batch round trip: conversations + activity + membership, read
 * cursors, per-conversation unread stats, last visible message, direct peers /
 * block flags / dm requests / replies, and announcement timestamps. Access is
 * re-checked from the loaded rows with the same rules as
 * resolveConversationAccess (missing or exited viewers get not_found).
 */
async function loadConversationPage(
  env: Env,
  viewerId: string,
  pageIds: readonly string[],
  now: number,
): Promise<Conversation[]> {
  const marks = pageMarks(pageIds.length);
  const results = await env.DB.batch([
    env.DB.prepare(
      `SELECT c.id, c.kind, c.activity_id, c.dm_low_user_id, c.dm_high_user_id,
              c.announcement_body, c.announcement_revision, c.created_at, c.updated_at,
              a.id AS act_id, a.host_user_id AS act_host_user_id, a.title AS act_title,
              a.starts_at AS act_starts_at, a.ends_at AS act_ends_at, a.timezone AS act_timezone,
              a.confirmed_at AS act_confirmed_at, a.cancelled_at AS act_cancelled_at,
              am.join_no AS am_join_no, am.left_at AS am_left_at,
              am.group_after_message_id AS am_group_after_message_id
         FROM conversation c
         LEFT JOIN activity a ON a.id = c.activity_id AND c.kind = 'activity_group'
         LEFT JOIN activity_member am ON am.activity_id = a.id AND am.user_id = ?
        WHERE c.id IN (${marks})`,
    ).bind(viewerId, ...pageIds),
    env.DB.prepare(
      `SELECT conversation_id, last_read_message_id FROM conversation_read
        WHERE user_id = ? AND conversation_id IN (${marks})`,
    ).bind(viewerId, ...pageIds),
    env.DB.prepare(
      `SELECT m.conversation_id AS conversation_id, COUNT(*) AS n, MIN(m.id) AS first
         FROM message m
         JOIN conversation c ON c.id = m.conversation_id
         LEFT JOIN activity a ON a.id = c.activity_id AND c.kind = 'activity_group'
         LEFT JOIN activity_member am ON am.activity_id = a.id AND am.user_id = ?
         LEFT JOIN conversation_read r ON r.conversation_id = c.id AND r.user_id = ?
        WHERE m.conversation_id IN (${marks})
          AND (
            (c.kind = 'direct' AND m.sender_user_id IS NOT NULL AND m.sender_user_id <> ?
              AND m.id > COALESCE(r.last_read_message_id, 0))
            OR (c.kind = 'activity_group'
              AND m.id > CASE WHEN a.host_user_id = ? THEN 0 ELSE COALESCE(am.group_after_message_id, 0) END
              AND m.id > COALESCE(r.last_read_message_id, 0)
              AND (m.sender_user_id IS NULL OR m.sender_user_id <> ?))
          )
        GROUP BY m.conversation_id`,
    ).bind(viewerId, viewerId, ...pageIds, viewerId, viewerId, viewerId),
    env.DB.prepare(
      `SELECT m.conversation_id, m.id, m.kind, m.body, m.hidden_at, m.created_at,
              u.nickname AS sender_nickname
         FROM message m
         JOIN (
           SELECT m2.conversation_id AS conversation_id, MAX(m2.id) AS max_id
             FROM message m2
             JOIN conversation c ON c.id = m2.conversation_id
             LEFT JOIN activity a ON a.id = c.activity_id AND c.kind = 'activity_group'
             LEFT JOIN activity_member am ON am.activity_id = a.id AND am.user_id = ?
            WHERE m2.conversation_id IN (${marks})
              AND (c.kind = 'direct'
                OR m2.id > CASE WHEN a.host_user_id = ? THEN 0 ELSE COALESCE(am.group_after_message_id, 0) END)
            GROUP BY m2.conversation_id
         ) last ON last.conversation_id = m.conversation_id AND last.max_id = m.id
         LEFT JOIN users u ON u.id = m.sender_user_id`,
    ).bind(viewerId, ...pageIds, viewerId),
    env.DB.prepare(
      `SELECT c.id AS conversation_id, u.id, u.nickname, u.image, u.status, u.deleted_at
         FROM conversation c
         JOIN users u ON u.id = CASE WHEN c.dm_low_user_id = ? THEN c.dm_high_user_id ELSE c.dm_low_user_id END
        WHERE c.kind = 'direct' AND c.id IN (${marks})`,
    ).bind(viewerId, ...pageIds),
    env.DB.prepare(
      `SELECT c.id AS conversation_id,
              EXISTS (SELECT 1 FROM user_block b
                       WHERE b.blocker_user_id = ?
                         AND b.blocked_user_id = CASE WHEN c.dm_low_user_id = ? THEN c.dm_high_user_id ELSE c.dm_low_user_id END) AS blocked_by_me,
              EXISTS (SELECT 1 FROM user_block b
                       WHERE b.blocker_user_id = CASE WHEN c.dm_low_user_id = ? THEN c.dm_high_user_id ELSE c.dm_low_user_id END
                         AND b.blocked_user_id = ?) AS blocked_me
         FROM conversation c
        WHERE c.kind = 'direct' AND c.id IN (${marks})`,
    ).bind(viewerId, viewerId, viewerId, viewerId, ...pageIds),
    env.DB.prepare(
      `SELECT m.conversation_id, m.id, m.sender_user_id
         FROM message m
        WHERE m.kind = 'dm_request' AND m.conversation_id IN (${marks})
          AND m.id = (SELECT MIN(m2.id) FROM message m2
                       WHERE m2.conversation_id = m.conversation_id AND m2.kind = 'dm_request')`,
    ).bind(...pageIds),
    env.DB.prepare(
      `SELECT DISTINCT m.conversation_id
         FROM message m
         JOIN conversation c ON c.id = m.conversation_id AND c.kind = 'direct'
        WHERE m.conversation_id IN (${marks}) AND m.kind = 'text'
          AND m.sender_user_id IS NOT NULL AND m.sender_user_id <> ?`,
    ).bind(...pageIds, viewerId),
    env.DB.prepare(
      `SELECT m.conversation_id, m.created_at
         FROM message m
         JOIN conversation c ON c.id = m.conversation_id
        WHERE c.kind = 'activity_group' AND c.announcement_body IS NOT NULL
          AND m.conversation_id IN (${marks})
          AND m.kind = 'announcement_changed'
          AND m.op_key = 'announcement:' || c.announcement_revision
          AND m.id = (SELECT MAX(m2.id) FROM message m2
                       WHERE m2.conversation_id = m.conversation_id AND m2.kind = 'announcement_changed'
                         AND m2.op_key = 'announcement:' || c.announcement_revision)`,
    ).bind(...pageIds),
  ]);
  const rows = <T>(index: number): T[] => (results[index]?.results ?? []) as T[];
  const conversationById = new Map(rows<ConversationPageRow>(0).map((row) => [row.id, row]));
  const lastReadById = new Map(
    rows<{ conversation_id: string; last_read_message_id: number }>(1).map((row) => [
      row.conversation_id,
      row.last_read_message_id,
    ]),
  );
  const unreadById = new Map(
    rows<{ conversation_id: string; n: number; first: number | null }>(2).map((row) => [
      row.conversation_id,
      row,
    ]),
  );
  const lastMessageById = new Map(
    rows<{
      conversation_id: string;
      id: number;
      kind: MessageKind;
      body: string | null;
      hidden_at: number | null;
      created_at: number;
      sender_nickname: string | null;
    }>(3).map((row) => [row.conversation_id, row]),
  );
  const peerById = new Map(
    rows<{
      conversation_id: string;
      nickname: string | null;
      image: string | null;
      status: string;
      deleted_at: number | null;
    }>(4).map((row) => [row.conversation_id, row]),
  );
  const blockById = new Map(
    rows<{ conversation_id: string; blocked_by_me: number; blocked_me: number }>(5).map((row) => [
      row.conversation_id,
      row,
    ]),
  );
  const dmRequestById = new Map(
    rows<{ conversation_id: string; id: number; sender_user_id: string }>(6).map((row) => [
      row.conversation_id,
      row,
    ]),
  );
  const repliedIds = new Set(
    rows<{ conversation_id: string }>(7).map((row) => row.conversation_id),
  );
  const announcementAtById = new Map(
    rows<{ conversation_id: string; created_at: number }>(8).map((row) => [
      row.conversation_id,
      row.created_at,
    ]),
  );

  const items: Conversation[] = [];
  for (const conversationId of pageIds) {
    const row = conversationById.get(conversationId);
    if (!row) throw new ApiError("not_found");
    const lastRead = lastReadById.get(conversationId) ?? 0;
    const stats = unreadById.get(conversationId) ?? { n: 0, first: null };
    const lastMessage = lastMessageById.get(conversationId) ?? null;
    const lastMessageDto = lastMessage
      ? {
          id: String(lastMessage.id),
          kind: lastMessage.kind,
          preview: lastMessage.hidden_at != null ? "" : (lastMessage.body ?? ""),
          sender_nickname: lastMessage.sender_nickname,
          created_at: iso(lastMessage.created_at)!,
        }
      : null;

    if (row.kind === "direct") {
      if (row.dm_low_user_id !== viewerId && row.dm_high_user_id !== viewerId) {
        throw new ApiError("not_found");
      }
      const peerId = row.dm_low_user_id === viewerId ? row.dm_high_user_id : row.dm_low_user_id;
      if (peerId == null) throw new ApiError("not_found");
      const peer = peerById.get(conversationId);
      const blocks = blockById.get(conversationId);
      const blockedByMe = blocks?.blocked_by_me === 1;
      const blockedMe = blocks?.blocked_me === 1;
      const dmRequest = dmRequestById.get(conversationId);
      const awaitingRequester =
        dmRequest?.sender_user_id === viewerId && !repliedIds.has(conversationId);
      const peerActive = peer?.status === "active" && peer?.deleted_at == null;
      items.push({
        id: row.id,
        kind: "direct",
        activity_id: null,
        activity: null,
        peer: {
          user_id: peerId,
          nickname: peer?.nickname ?? null,
          avatar_url: peer?.image ?? null,
        },
        announcement: null,
        membership: null,
        last_read_message_id: String(lastRead),
        first_unread_message_id: stats.first != null ? String(stats.first) : null,
        unread_count: stats.n,
        last_message: lastMessageDto,
        can_send: !blockedByMe && !blockedMe && peerActive && !awaitingRequester,
        can_change_announcement: false,
        read_only: false,
        blocked_by_me: blockedByMe,
        blocked_me: blockedMe,
        created_at: iso(row.created_at)!,
        updated_at: iso(row.updated_at)!,
      });
      continue;
    }

    if (
      !row.act_id ||
      row.act_host_user_id == null ||
      row.act_title == null ||
      row.act_starts_at == null ||
      row.act_timezone == null
    ) {
      throw new ApiError("not_found");
    }
    const isHost = row.act_host_user_id === viewerId;
    if (!isHost && (row.am_join_no == null || row.am_left_at != null))
      throw new ApiError("not_found");
    const role = isHost ? "host" : "member";
    const joinNo = isHost ? 1 : row.am_join_no!;
    const lowerBound = isHost ? 0 : (row.am_group_after_message_id ?? 0);
    const activity: ConversationActivityRow = {
      id: row.act_id,
      host_user_id: row.act_host_user_id,
      title: row.act_title,
      starts_at: row.act_starts_at,
      ends_at: row.act_ends_at ?? row.act_starts_at,
      timezone: row.act_timezone,
      confirmed_at: row.act_confirmed_at,
      cancelled_at: row.act_cancelled_at,
    };
    const lifecycle = computeLifecycle(activity, now);
    const terminal = isTerminalLifecycle(lifecycle);
    let announcement: Conversation["announcement"] = null;
    if (row.announcement_body != null) {
      announcement = {
        body: row.announcement_body,
        revision: row.announcement_revision,
        updated_at: iso(announcementAtById.get(conversationId) ?? row.created_at)!,
      };
    }
    items.push({
      id: row.id,
      kind: "activity_group",
      activity_id: row.activity_id,
      activity: {
        id: activity.id,
        title: activity.title,
        lifecycle,
        starts_at: iso(activity.starts_at)!,
        timezone: activity.timezone,
      },
      peer: null,
      announcement,
      membership: {
        join_no: joinNo,
        after_message_id: String(lowerBound),
        role,
      },
      last_read_message_id: String(lastRead),
      first_unread_message_id: stats.first != null ? String(stats.first) : null,
      unread_count: stats.n,
      last_message: lastMessageDto,
      can_send: !terminal,
      can_change_announcement: role === "host" && !terminal,
      read_only: terminal,
      blocked_by_me: false,
      blocked_me: false,
      created_at: iso(row.created_at)!,
      updated_at: iso(row.updated_at)!,
    });
  }
  return items;
}

export async function listConversations(
  env: Env,
  viewerId: string,
  input: { limit: number; cursor: string | null; updatedSince?: string | null },
): Promise<{ items: Conversation[]; next_cursor: string | null; synced_at: string }> {
  const cursor = input.cursor ? decodeConversationCursor(input.cursor) : null;
  let updatedSince: number | null = null;
  if (input.updatedSince !== undefined && input.updatedSince !== null) {
    updatedSince = Date.parse(input.updatedSince);
    if (!Number.isFinite(updatedSince)) {
      throw new ApiError("validation_failed", {
        errors: [{ path: "query.updated_since", code: "invalid_value" }],
      });
    }
  }
  // Sample/pin the server watermark before querying: pages of one pagination
  // sequence all report the same synced_at.
  const syncedAt = cursor?.syncedAt ?? Date.now();
  const bindings: unknown[] = [viewerId, viewerId, viewerId, viewerId, viewerId];
  const filters: string[] = [];
  if (updatedSince !== null) {
    filters.push("x.updated_at >= ?");
    bindings.push(updatedSince);
  }
  if (cursor) {
    filters.push("(x.sort_at < ? OR (x.sort_at = ? AND x.id < ?))");
    bindings.push(cursor.sortAt, cursor.sortAt, cursor.id);
  }
  const filterSql = filters.length > 0 ? `WHERE ${filters.join(" AND ")}` : "";
  bindings.push(input.limit + 1);
  const rows = await env.DB.prepare(
    `SELECT x.id, x.sort_at FROM (
       SELECT c.id, c.updated_at,
              COALESCE(
                (SELECT m.created_at
                   FROM message m
                  WHERE m.conversation_id = c.id
                    AND (c.kind = 'direct'
                         OR m.id > CASE WHEN a.host_user_id = ? THEN 0
                                        ELSE COALESCE(am.group_after_message_id, 0) END)
                  ORDER BY m.id DESC LIMIT 1),
                c.created_at
              ) AS sort_at
         FROM conversation c
         LEFT JOIN activity a ON a.id = c.activity_id AND c.kind = 'activity_group'
         LEFT JOIN activity_member am
                ON am.activity_id = a.id AND am.user_id = ? AND am.left_at IS NULL
        WHERE (c.kind = 'direct' AND (c.dm_low_user_id = ? OR c.dm_high_user_id = ?))
           OR (c.kind = 'activity_group' AND a.id IS NOT NULL
               AND (a.host_user_id = ? OR am.user_id IS NOT NULL))
     ) x
     ${filterSql}
     ORDER BY x.sort_at DESC, x.id DESC
     LIMIT ?`,
  )
    .bind(...bindings)
    .all<{ id: string; sort_at: number }>();
  const all = rows.results ?? [];
  const page = all.slice(0, input.limit);
  const now = Date.now();
  const items =
    page.length > 0
      ? await loadConversationPage(
          env,
          viewerId,
          page.map((row) => row.id),
          now,
        )
      : [];
  const last = page[page.length - 1];
  const nextCursor =
    all.length > input.limit && last
      ? encodeConversationCursor(last.sort_at, last.id, syncedAt)
      : null;
  return { items, next_cursor: nextCursor, synced_at: iso(syncedAt)! };
}

export async function getConversation(
  env: Env,
  viewerId: string,
  conversationId: string,
): Promise<Conversation> {
  const access = await resolveConversationAccess(env, conversationId, viewerId);
  return buildConversation(env, access, viewerId, Date.now());
}

export async function updateAnnouncement(
  env: Env,
  userId: string,
  conversationId: string,
  input: { body: string | null },
): Promise<Conversation> {
  const access = await resolveConversationAccess(env, conversationId, userId);
  if (access.kind !== "activity_group") throw new ApiError("not_found");
  // Permission (403) precedes validation and terminal-state checks (§3.2.1).
  if (access.role !== "host") throw new ApiError("forbidden");

  let normalized: string | null;
  if (input.body === null) {
    normalized = null;
  } else {
    normalized = input.body.trim();
    if (normalized.length < 1) {
      throw new ApiError("validation_failed", {
        errors: [{ path: "body.body", code: "too_small" }],
      });
    }
    if (normalized.length > 500) {
      throw new ApiError("validation_failed", {
        errors: [{ path: "body.body", code: "too_big" }],
      });
    }
  }

  const now = Date.now();
  const lifecycle = computeLifecycle(access.activity!, now);
  if (isTerminalLifecycle(lifecycle)) throw new ApiError("group_read_only");

  const eventKind = normalized === null ? "announcement_withdrawn" : "announcement_changed";
  const nonTerminalGuard = `a.cancelled_at IS NULL
     AND ((a.confirmed_at IS NULL AND a.starts_at > ?)
          OR (a.confirmed_at IS NOT NULL AND a.ends_at > ?))`;
  const results = await env.DB.batch([
    env.DB.prepare(
      `UPDATE conversation
          SET announcement_body = ?, announcement_revision = announcement_revision + 1
        WHERE id = ? AND kind = 'activity_group'
          AND EXISTS (SELECT 1 FROM activity a
                       WHERE a.id = conversation.activity_id AND ${nonTerminalGuard})`,
    ).bind(normalized, conversationId, now, now),
    env.DB.prepare(
      `INSERT INTO message
         (conversation_id, sender_user_id, body, kind, context_activity_id, op_key, created_at)
       SELECT c.id, NULL, NULL, ?, NULL, 'announcement:' || c.announcement_revision, ?
         FROM conversation c
        WHERE c.id = ? AND c.kind = 'activity_group' AND c.announcement_revision > 0
          AND EXISTS (SELECT 1 FROM activity a
                       WHERE a.id = c.activity_id AND ${nonTerminalGuard})`,
    ).bind(eventKind, now, conversationId, now, now),
  ]);
  if ((results[0]?.meta.changes ?? 0) !== 1) {
    const fresh = await resolveConversationAccess(env, conversationId, userId);
    if (fresh.kind !== "activity_group" || fresh.role !== "host") {
      throw new ApiError("not_found");
    }
    const freshLifecycle = computeLifecycle(fresh.activity!, Date.now());
    if (isTerminalLifecycle(freshLifecycle)) throw new ApiError("group_read_only");
    throw new ApiError("internal_error");
  }
  return getConversation(env, userId, conversationId);
}

export async function markConversationRead(
  env: Env,
  userId: string,
  conversationId: string,
  input: { last_read_message_id: string; join_no?: number | undefined },
): Promise<ReadState> {
  const access = await resolveConversationAccess(env, conversationId, userId);
  const parsed = Number(input.last_read_message_id);
  if (!/^\d+$/u.test(input.last_read_message_id) || !Number.isSafeInteger(parsed)) {
    throw new ApiError("validation_failed", {
      errors: [{ path: "body.last_read_message_id", code: "invalid_value" }],
    });
  }
  if (access.kind === "activity_group" && input.join_no !== access.joinNo) {
    throw new ApiError("stale_membership", {
      extra: { current_join_no: access.joinNo },
    });
  }

  const now = Date.now();
  const upsertTail = `ON CONFLICT(conversation_id, user_id) DO UPDATE SET
    last_read_message_id = CASE
      WHEN excluded.last_read_message_id > conversation_read.last_read_message_id
      THEN excluded.last_read_message_id ELSE conversation_read.last_read_message_id END,
    updated_at = CASE
      WHEN excluded.last_read_message_id > conversation_read.last_read_message_id
      THEN excluded.updated_at ELSE conversation_read.updated_at END`;

  let statement: D1PreparedStatement;
  if (access.kind === "direct") {
    statement = env.DB.prepare(
      `INSERT INTO conversation_read (conversation_id, user_id, last_read_message_id, updated_at)
       SELECT ?, ?, ?, ?
        WHERE EXISTS (SELECT 1 FROM conversation c
                       WHERE c.id = ? AND c.kind = 'direct'
                         AND (c.dm_low_user_id = ? OR c.dm_high_user_id = ?))
       ${upsertTail}`,
    ).bind(conversationId, userId, parsed, now, conversationId, userId, userId);
  } else if (access.role === "host") {
    statement = env.DB.prepare(
      `INSERT INTO conversation_read (conversation_id, user_id, last_read_message_id, updated_at)
       SELECT ?, ?, ?, ?
        WHERE EXISTS (SELECT 1 FROM conversation c JOIN activity a ON a.id = c.activity_id
                       WHERE c.id = ? AND c.kind = 'activity_group' AND a.host_user_id = ?)
       ${upsertTail}`,
    ).bind(conversationId, userId, parsed, now, conversationId, userId);
  } else {
    statement = env.DB.prepare(
      `INSERT INTO conversation_read (conversation_id, user_id, last_read_message_id, updated_at)
       SELECT ?, ?, ?, ?
        WHERE EXISTS (SELECT 1 FROM conversation c
                        JOIN activity a ON a.id = c.activity_id
                        JOIN activity_member m ON m.activity_id = a.id AND m.user_id = ?
                       WHERE c.id = ? AND c.kind = 'activity_group' AND a.host_user_id <> ?
                         AND m.left_at IS NULL AND m.join_no = ?)
       ${upsertTail}`,
    ).bind(conversationId, userId, parsed, now, userId, conversationId, userId, access.joinNo);
  }
  await statement.run();

  // A leave/remove/rejoin can race the upsert; the SQL guard rejects the old
  // generation, and the fresh read reports the current fact.
  const fresh = await resolveConversationAccess(env, conversationId, userId);
  if (fresh.kind === "activity_group" && fresh.joinNo !== input.join_no) {
    throw new ApiError("stale_membership", {
      extra: { current_join_no: fresh.joinNo },
    });
  }
  const stored = await getLastRead(env, conversationId, userId);
  const stats = await unreadStats(env, fresh, userId, stored);
  return {
    last_read_message_id: String(stored),
    unread_count: stats.count,
  };
}

function parseMessageId(value: string, path: string): number {
  const parsed = Number(value);
  if (!/^\d+$/u.test(value) || !Number.isSafeInteger(parsed)) {
    throw new ApiError("validation_failed", {
      errors: [{ path, code: "invalid_value" }],
    });
  }
  return parsed;
}

export async function listMessages(
  env: Env,
  viewerId: string,
  conversationId: string,
  input: { limit: number; before?: string | undefined; after?: string | undefined },
): Promise<{ items: Message[]; next_cursor: string | null }> {
  const access = await resolveConversationAccess(env, conversationId, viewerId);
  if (input.before !== undefined && input.after !== undefined) {
    throw new ApiError("validation_failed", {
      errors: [{ path: "query.after", code: "invalid_value" }],
    });
  }
  const lowerBound = access.kind === "activity_group" ? (access.afterMessageId ?? 0) : null;

  if (input.after !== undefined) {
    const afterId = parseMessageId(input.after, "query.after");
    const bindings: unknown[] = [conversationId];
    let sql = `${MESSAGE_SELECT} WHERE m.conversation_id = ?`;
    if (lowerBound != null) {
      sql += " AND m.id > ?";
      bindings.push(lowerBound);
    }
    sql += " AND m.id > ? ORDER BY m.id ASC LIMIT ?";
    bindings.push(afterId, input.limit + 1);
    const rows = await env.DB.prepare(sql)
      .bind(...bindings)
      .all<MessageRow>();
    const all = rows.results ?? [];
    const page = all.slice(0, input.limit);
    const last = page[page.length - 1];
    return {
      items: page.map(toMessageDto),
      next_cursor: all.length > input.limit && last ? String(last.id) : null,
    };
  }

  const bindings: unknown[] = [conversationId];
  let sql = `${MESSAGE_SELECT} WHERE m.conversation_id = ?`;
  if (lowerBound != null) {
    sql += " AND m.id > ?";
    bindings.push(lowerBound);
  }
  if (input.before !== undefined) {
    const beforeId = parseMessageId(input.before, "query.before");
    sql += " AND m.id < ?";
    bindings.push(beforeId);
  }
  sql += " ORDER BY m.id DESC LIMIT ?";
  bindings.push(input.limit + 1);
  const rows = await env.DB.prepare(sql)
    .bind(...bindings)
    .all<MessageRow>();
  const all = rows.results ?? [];
  const page = all.slice(0, input.limit).reverse();
  const oldest = page[0];
  return {
    items: page.map(toMessageDto),
    next_cursor: all.length > input.limit && oldest ? String(oldest.id) : null,
  };
}

async function getMessageByOpKey(
  env: Env,
  conversationId: string,
  opKey: string,
): Promise<MessageRow | null> {
  return env.DB.prepare(`${MESSAGE_SELECT} WHERE m.conversation_id = ? AND m.op_key = ?`)
    .bind(conversationId, opKey)
    .first<MessageRow>();
}

async function getMessageById(env: Env, id: number): Promise<MessageRow | null> {
  return env.DB.prepare(`${MESSAGE_SELECT} WHERE m.id = ?`).bind(id).first<MessageRow>();
}

function sameMessageContent(
  row: MessageRow,
  senderUserId: string,
  body: string,
  contextActivityId: string | null,
): boolean {
  return (
    row.sender_user_id === senderUserId &&
    row.body === body &&
    row.context_activity_id === contextActivityId
  );
}

// D1 counts rows touched by triggers in meta.changes too, so inserting a
// message also reports the conversation_touch_on_message_insert update.
// Zero still unambiguously means the guarded INSERT ... SELECT wrote nothing.
function messageInsertSucceeded(result: D1Result): boolean {
  return (result.meta.changes ?? 0) > 0;
}

type InsertOutcome = { status: 200 | 201; row: MessageRow } | { status: "miss" };

async function replayOrConflict(
  env: Env,
  conversationId: string,
  opKey: string,
  senderUserId: string,
  body: string,
  contextActivityId: string | null,
): Promise<InsertOutcome | null> {
  const existing = await getMessageByOpKey(env, conversationId, opKey);
  if (!existing) return null;
  if (!sameMessageContent(existing, senderUserId, body, contextActivityId)) {
    throw new ApiError("op_key_conflict");
  }
  return { status: 200, row: existing };
}

const GROUP_TEXT_INSERT_SQL = `INSERT INTO message
  (conversation_id, sender_user_id, body, kind, context_activity_id, op_key, created_at)
SELECT c.id, ?, ?, 'text', NULL, ?, ?
  FROM conversation c
  JOIN activity a ON a.id = c.activity_id
 WHERE c.id = ? AND c.kind = 'activity_group'
   AND (a.host_user_id = ?
        OR EXISTS (SELECT 1 FROM activity_member am
                    WHERE am.activity_id = a.id AND am.user_id = ? AND am.left_at IS NULL))
   AND a.cancelled_at IS NULL
   AND ((a.confirmed_at IS NULL AND a.starts_at > ?)
        OR (a.confirmed_at IS NOT NULL AND a.ends_at > ?))`;

async function tryInsertGroupText(
  env: Env,
  params: {
    conversationId: string;
    senderUserId: string;
    body: string;
    opKey: string;
    now: number;
  },
): Promise<InsertOutcome> {
  try {
    const res = await env.DB.prepare(GROUP_TEXT_INSERT_SQL)
      .bind(
        params.senderUserId,
        params.body,
        params.opKey,
        params.now,
        params.conversationId,
        params.senderUserId,
        params.senderUserId,
        params.now,
        params.now,
      )
      .run();
    if (!messageInsertSucceeded(res)) return { status: "miss" };
  } catch (error) {
    const replayed = await replayOrConflict(
      env,
      params.conversationId,
      params.opKey,
      params.senderUserId,
      params.body,
      null,
    );
    if (replayed) return replayed;
    throw error;
  }
  const row = await getMessageByOpKey(env, params.conversationId, params.opKey);
  if (!row) throw new ApiError("internal_error");
  return { status: 201, row };
}

const DIRECT_TEXT_INSERT_SQL = `INSERT INTO message
  (conversation_id, sender_user_id, body, kind, context_activity_id, op_key, created_at)
SELECT c.id, ?, ?, 'text', ?, ?, ?
  FROM conversation c
  JOIN users peer ON peer.id = CASE WHEN c.dm_low_user_id = ? THEN c.dm_high_user_id ELSE c.dm_low_user_id END
 WHERE c.id = ? AND c.kind = 'direct'
   AND (c.dm_low_user_id = ? OR c.dm_high_user_id = ?)
   AND peer.status = 'active' AND peer.deleted_at IS NULL
   AND NOT EXISTS (SELECT 1 FROM user_block b
                    WHERE (b.blocker_user_id = ? AND b.blocked_user_id = peer.id)
                       OR (b.blocker_user_id = peer.id AND b.blocked_user_id = ?))
   AND EXISTS (SELECT 1 FROM message d
                WHERE d.conversation_id = c.id AND d.kind = 'dm_request'
                  AND (d.sender_user_id <> ?
                       OR EXISTS (SELECT 1 FROM message r
                                   WHERE r.conversation_id = c.id
                                     AND r.sender_user_id = ?
                                     AND r.kind = 'text')))`;

async function tryInsertDirectText(
  env: Env,
  params: {
    conversationId: string;
    senderUserId: string;
    peerId: string;
    body: string;
    contextActivityId: string | null;
    opKey: string;
    now: number;
  },
): Promise<InsertOutcome> {
  try {
    const res = await env.DB.prepare(DIRECT_TEXT_INSERT_SQL)
      .bind(
        params.senderUserId,
        params.body,
        params.contextActivityId,
        params.opKey,
        params.now,
        params.senderUserId,
        params.conversationId,
        params.senderUserId,
        params.senderUserId,
        params.senderUserId,
        params.senderUserId,
        params.senderUserId,
        params.peerId,
      )
      .run();
    if (!messageInsertSucceeded(res)) return { status: "miss" };
  } catch (error) {
    const replayed = await replayOrConflict(
      env,
      params.conversationId,
      params.opKey,
      params.senderUserId,
      params.body,
      params.contextActivityId,
    );
    if (replayed) return replayed;
    throw error;
  }
  const row = await getMessageByOpKey(env, params.conversationId, params.opKey);
  if (!row) throw new ApiError("internal_error");
  return { status: 201, row };
}

const RESERVED_USER_OP_KEY_PREFIXES = ["announcement:", "event:"];

function isReservedUserOpKey(opKey: string): boolean {
  return RESERVED_USER_OP_KEY_PREFIXES.some((prefix) => opKey.startsWith(prefix));
}

/** Client op_keys are scoped to their sender in storage (contract §0.5). */
function userOpKey(senderUserId: string, clientOpKey: string): string {
  return `u:${senderUserId}:${clientOpKey}`;
}

async function assertDirectReachable(
  env: Env,
  senderUserId: string,
  peerId: string,
): Promise<void> {
  const blocks = await getBlockFlags(env, senderUserId, peerId);
  if (blocks.firstBlockedSecond || blocks.secondBlockedFirst) throw new ApiError("blocked");
  const peer = await loadPeer(env, peerId);
  if (!peer || peer.status !== "active" || peer.deleted_at != null) {
    throw new ApiError("forbidden");
  }
}

async function assertDirectCanSend(
  env: Env,
  access: ConversationAccess,
  senderUserId: string,
): Promise<void> {
  const peerId = access.peerId!;
  await assertDirectReachable(env, senderUserId, peerId);
  const dmRequest = await loadDmRequest(env, access.conversation.id);
  if (!dmRequest) throw new ApiError("dm_request_required");
  if (dmRequest.sender_user_id === senderUserId) {
    const replied = await recipientHasReplied(env, access.conversation.id, peerId);
    if (!replied) throw new ApiError("awaiting_reply");
  }
}

export async function sendMessage(
  env: Env,
  userId: string,
  conversationId: string,
  input: { op_key: string; body: string; context_activity_id?: string | null | undefined },
): Promise<{ status: 200 | 201; message: Message }> {
  const normalizedBody = normalizeBody(input.body);
  const contextActivityId = input.context_activity_id ?? null;

  const access = await resolveConversationAccess(env, conversationId, userId);
  const storedOpKey = userOpKey(userId, input.op_key);
  const existing = await getMessageByOpKey(env, conversationId, storedOpKey);
  if (existing) {
    if (!sameMessageContent(existing, userId, normalizedBody, contextActivityId)) {
      throw new ApiError("op_key_conflict");
    }
    return { status: 200, message: toMessageDto(existing) };
  }

  // 403 (block / unavailable peer) precedes 400 validation (§3.2.1).
  if (access.kind === "direct") {
    await assertDirectReachable(env, userId, access.peerId!);
  }

  if (normalizedBody.length < 1) throw bodyError("too_small");
  if (normalizedBody.length > 2000) throw bodyError("too_big");
  if (isReservedUserOpKey(input.op_key)) {
    throw new ApiError("validation_failed", {
      errors: [{ path: "body.op_key", code: "invalid_value" }],
    });
  }

  if (access.kind === "activity_group") {
    if (contextActivityId !== null) {
      throw new ApiError("validation_failed", {
        errors: [{ path: "body.context_activity_id", code: "invalid_value" }],
      });
    }
    const now = Date.now();
    const lifecycle = computeLifecycle(access.activity!, now);
    if (isTerminalLifecycle(lifecycle)) throw new ApiError("group_read_only");
    const inserted = await tryInsertGroupText(env, {
      conversationId,
      senderUserId: userId,
      body: normalizedBody,
      opKey: storedOpKey,
      now,
    });
    if (inserted.status !== "miss") {
      return { status: inserted.status, message: toMessageDto(inserted.row) };
    }
    const replayed = await replayOrConflict(
      env,
      conversationId,
      storedOpKey,
      userId,
      normalizedBody,
      null,
    );
    if (replayed && replayed.status !== "miss") {
      return { status: replayed.status, message: toMessageDto(replayed.row) };
    }
    const fresh = await resolveConversationAccess(env, conversationId, userId);
    const freshLifecycle = computeLifecycle(fresh.activity!, Date.now());
    if (isTerminalLifecycle(freshLifecycle)) throw new ApiError("group_read_only");
    throw new ApiError("internal_error");
  }

  if (contextActivityId !== null) {
    const activity = await env.DB.prepare("SELECT 1 AS ok FROM activity WHERE id = ?")
      .bind(contextActivityId)
      .first<{ ok: number }>();
    if (!activity) {
      throw new ApiError("validation_failed", {
        errors: [{ path: "body.context_activity_id", code: "invalid_value" }],
      });
    }
  }

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const fresh = await resolveConversationAccess(env, conversationId, userId);
    await assertDirectCanSend(env, fresh, userId);
    const inserted = await tryInsertDirectText(env, {
      conversationId,
      senderUserId: userId,
      peerId: fresh.peerId!,
      body: normalizedBody,
      contextActivityId,
      opKey: storedOpKey,
      now: Date.now(),
    });
    if (inserted.status !== "miss") {
      return { status: inserted.status, message: toMessageDto(inserted.row) };
    }
  }
  throw new ApiError("internal_error");
}

function binaryCompare(a: string, b: string): number {
  const encoder = new TextEncoder();
  const left = encoder.encode(a);
  const right = encoder.encode(b);
  const length = Math.min(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    if (left[index] !== right[index]) return left[index]! - right[index]!;
  }
  return left.length - right.length;
}

function orderDirectPair(first: string, second: string): { low: string; high: string } {
  return binaryCompare(first, second) <= 0
    ? { low: first, high: second }
    : { low: second, high: first };
}

async function findDirectConversation(
  env: Env,
  low: string,
  high: string,
): Promise<{ id: string } | null> {
  return env.DB.prepare(
    `SELECT id FROM conversation
      WHERE kind = 'direct' AND dm_low_user_id = ? AND dm_high_user_id = ?`,
  )
    .bind(low, high)
    .first<{ id: string }>();
}

const DM_REQUEST_BY_CONVERSATION_SQL = `INSERT INTO message
  (conversation_id, sender_user_id, body, kind, context_activity_id, op_key, created_at)
SELECT c.id, ?, ?, 'dm_request', ?, ?, ?
  FROM conversation c
 WHERE c.id = ? AND c.kind = 'direct'
   AND (c.dm_low_user_id = ? OR c.dm_high_user_id = ?)
   AND NOT EXISTS (SELECT 1 FROM message d
                    WHERE d.conversation_id = c.id AND d.kind = 'dm_request')
   AND NOT EXISTS (SELECT 1 FROM user_block b
                    WHERE (b.blocker_user_id = ? AND b.blocked_user_id = ?)
                       OR (b.blocker_user_id = ? AND b.blocked_user_id = ?))`;

const DM_REQUEST_BY_PAIR_SQL = `INSERT INTO message
  (conversation_id, sender_user_id, body, kind, context_activity_id, op_key, created_at)
SELECT c.id, ?, ?, 'dm_request', ?, ?, ?
  FROM conversation c
 WHERE c.kind = 'direct' AND c.dm_low_user_id = ? AND c.dm_high_user_id = ?
   AND NOT EXISTS (SELECT 1 FROM message d
                    WHERE d.conversation_id = c.id AND d.kind = 'dm_request')
   AND NOT EXISTS (SELECT 1 FROM user_block b
                    WHERE (b.blocker_user_id = ? AND b.blocked_user_id = ?)
                       OR (b.blocker_user_id = ? AND b.blocked_user_id = ?))`;

type DmRequestOutcome =
  { status: 200 | 201; row: MessageRow; conversationId: string } | { status: "miss" };

async function tryInsertDmRequest(
  env: Env,
  params: {
    conversationId: string | null;
    low: string;
    high: string;
    senderUserId: string;
    peerId: string;
    activityId: string;
    body: string;
    opKey: string;
    now: number;
  },
): Promise<DmRequestOutcome> {
  if (params.conversationId) {
    const conversationId = params.conversationId;
    try {
      const res = await env.DB.prepare(DM_REQUEST_BY_CONVERSATION_SQL)
        .bind(
          params.senderUserId,
          params.body,
          params.activityId,
          params.opKey,
          params.now,
          conversationId,
          params.senderUserId,
          params.senderUserId,
          params.senderUserId,
          params.peerId,
          params.peerId,
          params.senderUserId,
        )
        .run();
      if (!messageInsertSucceeded(res)) return { status: "miss" };
    } catch (error) {
      const replayed = await replayOrConflict(
        env,
        conversationId,
        params.opKey,
        params.senderUserId,
        params.body,
        params.activityId,
      );
      if (replayed && replayed.status !== "miss") {
        return { status: replayed.status, row: replayed.row, conversationId };
      }
      throw error;
    }
    const row = await getMessageByOpKey(env, conversationId, params.opKey);
    if (!row) throw new ApiError("internal_error");
    return { status: 201, row, conversationId };
  }

  const newId = crypto.randomUUID();
  let results: D1Result[];
  try {
    results = await env.DB.batch([
      env.DB.prepare(
        `INSERT OR IGNORE INTO conversation
           (id, kind, dm_low_user_id, dm_high_user_id, created_at, updated_at)
         VALUES (?, 'direct', ?, ?, ?, ?)`,
      ).bind(newId, params.low, params.high, params.now, params.now),
      env.DB.prepare(DM_REQUEST_BY_PAIR_SQL).bind(
        params.senderUserId,
        params.body,
        params.activityId,
        params.opKey,
        params.now,
        params.low,
        params.high,
        params.senderUserId,
        params.peerId,
        params.peerId,
        params.senderUserId,
      ),
    ]);
  } catch (error) {
    const conversation = await findDirectConversation(env, params.low, params.high);
    if (conversation) {
      const replayed = await replayOrConflict(
        env,
        conversation.id,
        params.opKey,
        params.senderUserId,
        params.body,
        params.activityId,
      );
      if (replayed && replayed.status !== "miss") {
        return { status: replayed.status, row: replayed.row, conversationId: conversation.id };
      }
      return { status: "miss" };
    }
    throw error;
  }
  const conversation = await findDirectConversation(env, params.low, params.high);
  if (!conversation) throw new ApiError("internal_error");
  if (results[1] && messageInsertSucceeded(results[1])) {
    const row = await getMessageByOpKey(env, conversation.id, params.opKey);
    if (!row) throw new ApiError("internal_error");
    return { status: 201, row, conversationId: conversation.id };
  }
  if ((results[0]?.meta.changes ?? 0) === 1) {
    // The conversation we just created has no message: drop the empty shell.
    await env.DB.prepare(
      `DELETE FROM conversation
        WHERE id = ? AND NOT EXISTS (SELECT 1 FROM message WHERE conversation_id = ?)`,
    )
      .bind(newId, newId)
      .run();
  }
  return { status: "miss" };
}

export async function askHost(
  env: Env,
  userId: string,
  activityId: string,
  input: { op_key: string; body: string },
): Promise<{ status: 200 | 201; conversation_id: string; message: Message }> {
  const normalizedBody = normalizeBody(input.body);
  const storedOpKey = userOpKey(userId, input.op_key);
  let throttleConsumed = false;

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const activity = await env.DB.prepare(
      `SELECT a.id, a.host_user_id, a.cancelled_at,
              u.status AS host_status, u.deleted_at AS host_deleted_at
         FROM activity a JOIN users u ON u.id = a.host_user_id
        WHERE a.id = ?`,
    )
      .bind(activityId)
      .first<{
        id: string;
        host_user_id: string;
        cancelled_at: number | null;
        host_status: string;
        host_deleted_at: number | null;
      }>();
    if (!activity) throw new ApiError("not_found");
    const hostId = activity.host_user_id;
    if (hostId === userId) throw new ApiError("cannot_ask_self");

    const pair = orderDirectPair(userId, hostId);
    const conversation = await findDirectConversation(env, pair.low, pair.high);
    if (conversation) {
      const existing = await getMessageByOpKey(env, conversation.id, storedOpKey);
      if (existing) {
        if (sameMessageContent(existing, userId, normalizedBody, activityId)) {
          return { status: 200, conversation_id: conversation.id, message: toMessageDto(existing) };
        }
        throw new ApiError("op_key_conflict");
      }
    }

    const blocks = await getBlockFlags(env, userId, hostId);
    if (blocks.firstBlockedSecond || blocks.secondBlockedFirst) {
      throw new ApiError("blocked");
    }
    if (normalizedBody.length < 1) throw bodyError("too_small");
    if (normalizedBody.length > 2000) throw bodyError("too_big");
    if (isReservedUserOpKey(input.op_key)) {
      throw new ApiError("validation_failed", {
        errors: [{ path: "body.op_key", code: "invalid_value" }],
      });
    }
    if (activity.cancelled_at != null) throw new ApiError("activity_cancelled");
    if (activity.host_status !== "active" || activity.host_deleted_at != null) {
      throw new ApiError("not_found");
    }

    if (conversation) {
      const dmRequest = await loadDmRequest(env, conversation.id);
      if (dmRequest) {
        if (
          dmRequest.sender_user_id === userId &&
          !(await recipientHasReplied(env, conversation.id, hostId))
        ) {
          throw new ApiError("awaiting_reply");
        }
        const inserted = await tryInsertDirectText(env, {
          conversationId: conversation.id,
          senderUserId: userId,
          peerId: hostId,
          body: normalizedBody,
          contextActivityId: activityId,
          opKey: storedOpKey,
          now: Date.now(),
        });
        if (inserted.status !== "miss") {
          return {
            status: inserted.status,
            conversation_id: conversation.id,
            message: toMessageDto(inserted.row),
          };
        }
        continue;
      }
    }

    if (!throttleConsumed) {
      const throttle = await consumeThrottle(
        env,
        THROTTLE_POLICIES.askHost,
        { sender: userId },
        Date.now(),
      );
      if (!throttle.allowed) {
        throw new ApiError("rate_limited", {
          headers: { "Retry-After": String(throttle.retryAfterSeconds) },
        });
      }
      throttleConsumed = true;
    }

    const inserted = await tryInsertDmRequest(env, {
      conversationId: conversation?.id ?? null,
      low: pair.low,
      high: pair.high,
      senderUserId: userId,
      peerId: hostId,
      activityId,
      body: normalizedBody,
      opKey: storedOpKey,
      now: Date.now(),
    });
    if (inserted.status !== "miss") {
      return {
        status: inserted.status,
        conversation_id: inserted.conversationId,
        message: toMessageDto(inserted.row),
      };
    }
  }
  throw new ApiError("internal_error");
}

export async function createBlock(
  env: Env,
  blockerUserId: string,
  targetUserId: string,
): Promise<void> {
  if (targetUserId === blockerUserId) {
    throw new ApiError("validation_failed", {
      errors: [{ path: "body.user_id", code: "invalid_value" }],
    });
  }
  const target = await env.DB.prepare("SELECT 1 AS ok FROM users WHERE id = ?")
    .bind(targetUserId)
    .first<{ ok: number }>();
  if (!target) throw new ApiError("not_found");
  await env.DB.prepare(
    `INSERT OR IGNORE INTO user_block (blocker_user_id, blocked_user_id, created_at)
     VALUES (?, ?, ?)`,
  )
    .bind(blockerUserId, targetUserId, Date.now())
    .run();
}

export async function removeBlock(
  env: Env,
  blockerUserId: string,
  targetUserId: string,
): Promise<void> {
  await env.DB.prepare("DELETE FROM user_block WHERE blocker_user_id = ? AND blocked_user_id = ?")
    .bind(blockerUserId, targetUserId)
    .run();
}

export async function listBlocks(
  env: Env,
  blockerUserId: string,
): Promise<{ items: BlockedUser[] }> {
  const rows = await env.DB.prepare(
    `SELECT ub.blocked_user_id, u.nickname, u.image, ub.created_at
       FROM user_block ub
       JOIN users u ON u.id = ub.blocked_user_id
      WHERE ub.blocker_user_id = ?
      ORDER BY ub.created_at DESC, ub.blocked_user_id ASC`,
  )
    .bind(blockerUserId)
    .all<{
      blocked_user_id: string;
      nickname: string | null;
      image: string | null;
      created_at: number;
    }>();
  return {
    items: (rows.results ?? []).map((row) => ({
      user_id: row.blocked_user_id,
      nickname: row.nickname,
      avatar_url: row.image,
      created_at: iso(row.created_at)!,
    })),
  };
}

async function isMessageReadable(
  env: Env,
  message: MessageRow,
  viewerId: string,
): Promise<boolean> {
  if (message.hidden_at != null) return false;
  const conversation = await loadConversationRow(env, message.conversation_id);
  if (!conversation) return false;
  if (conversation.kind === "direct") {
    return conversation.dm_low_user_id === viewerId || conversation.dm_high_user_id === viewerId;
  }
  const activity = await loadConversationActivity(env, conversation.activity_id);
  if (!activity) return false;
  if (activity.host_user_id === viewerId) return true;
  const membership = await env.DB.prepare(
    `SELECT 1 AS ok FROM activity_member
      WHERE activity_id = ? AND user_id = ? AND left_at IS NULL
        AND group_after_message_id < ?
      LIMIT 1`,
  )
    .bind(activity.id, viewerId, message.id)
    .first<{ ok: number }>();
  return membership?.ok === 1;
}

export async function reportMessage(
  env: Env,
  reporterId: string,
  messageIdRaw: string,
  input: { message_reason: string; note?: string | undefined },
): Promise<{ status: 200 | 201; report: MessageReportResult }> {
  if (!/^\d+$/u.test(messageIdRaw)) throw new ApiError("message_not_readable");
  const messageId = Number(messageIdRaw);
  if (!Number.isSafeInteger(messageId)) throw new ApiError("message_not_readable");
  const message = await getMessageById(env, messageId);
  if (!message || message.sender_user_id == null || message.sender_user_id === reporterId) {
    throw new ApiError("message_not_readable");
  }
  if (!(await isMessageReadable(env, message, reporterId))) {
    throw new ApiError("message_not_readable");
  }

  const existing = await env.DB.prepare(
    `SELECT id, status FROM message_report
      WHERE message_id = ? AND reporter_user_id = ?`,
  )
    .bind(messageId, reporterId)
    .first<{ id: string; status: MessageReportResult["status"] }>();
  if (existing) {
    return { status: 200, report: { id: existing.id, status: existing.status } };
  }

  const id = crypto.randomUUID();
  const trimmedNote = input.note?.trim();
  const note = trimmedNote ? trimmedNote : null;
  try {
    await env.DB.prepare(
      `INSERT INTO message_report
         (id, reporter_user_id, message_id, message_reason, note, status, created_at)
       VALUES (?, ?, ?, ?, ?, 'open', ?)`,
    )
      .bind(id, reporterId, messageId, input.message_reason, note, Date.now())
      .run();
  } catch (error) {
    const raced = await env.DB.prepare(
      `SELECT id, status FROM message_report
        WHERE message_id = ? AND reporter_user_id = ?`,
    )
      .bind(messageId, reporterId)
      .first<{ id: string; status: MessageReportResult["status"] }>();
    if (raced) {
      return { status: 200, report: { id: raced.id, status: raced.status } };
    }
    throw error;
  }
  return { status: 201, report: { id, status: "open" } };
}
