import type { z } from "@hono/zod-openapi";
import type { Env } from "../env";
import { ApiError } from "../http/problem";
import type { BlockedUserSchema, MessageReportResultSchema, MessageSchema } from "../http/schemas";
import { iso } from "./shared";

type Message = z.infer<typeof MessageSchema>;
type MessageReportResult = z.infer<typeof MessageReportResultSchema>;
type MessageKind = Message["kind"];

type MessageRow = {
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
};

type ConversationRow = {
  id: string;
  kind: "activity_group" | "direct";
  activity_id: string | null;
  dm_low_user_id: string | null;
  dm_high_user_id: string | null;
  announcement_body: string | null;
  announcement_revision: number;
  created_at: number;
  updated_at: number;
};

type ConversationActivityRow = {
  id: string;
  host_user_id: string;
  title: string;
  starts_at: number;
  ends_at: number;
  timezone: string;
  confirmed_at: number | null;
  cancelled_at: number | null;
};

const MESSAGE_SELECT = `SELECT m.id, m.conversation_id, m.sender_user_id, m.body, m.kind,
       m.context_activity_id, m.op_key, m.created_at, m.hidden_at,
       u.nickname AS sender_nickname, u.image AS sender_image
  FROM message m
  LEFT JOIN users u ON u.id = m.sender_user_id`;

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
): Promise<{
  items: Array<z.infer<typeof BlockedUserSchema>>;
}> {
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

async function getMessageById(env: Env, id: number): Promise<MessageRow | null> {
  return env.DB.prepare(`${MESSAGE_SELECT} WHERE m.id = ?`).bind(id).first<MessageRow>();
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
  if (existing) return { status: 200, report: { id: existing.id, status: existing.status } };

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
    if (raced) return { status: 200, report: { id: raced.id, status: raced.status } };
    throw error;
  }
  return { status: 201, report: { id, status: "open" } };
}
