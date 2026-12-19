import type { SessionUser } from "../auth";
import type { Env } from "../env";
import { ApiError } from "../http/problem";
import { iso } from "./activities";

export function meDto(user: SessionUser) {
  return {
    user_id: user.id,
    name: user.name,
    nickname: user.nickname,
    email: user.email,
    email_verified: user.emailVerified,
    avatar_url: user.image,
    bio: user.bio,
    gender: (user.gender as "male" | "female" | "other" | null) ?? null,
    role: user.role,
    status: user.status,
    created_at: iso(user.createdAt)!,
  };
}

export async function patchMe(
  env: Env,
  user: SessionUser,
  input: {
    nickname?: string | undefined;
    bio?: string | null | undefined;
    gender?: "male" | "female" | "other" | null | undefined;
  },
): Promise<SessionUser> {
  const nickname = input.nickname === undefined ? user.nickname : input.nickname.trim();
  if (nickname !== null && nickname !== undefined) {
    if (nickname.length < 1 || nickname.length > 30) {
      throw new ApiError("validation_failed", {
        errors: [{ path: "body.nickname", code: "too_small" }],
      });
    }
  }
  const bio = input.bio === undefined ? user.bio : input.bio;
  if (bio !== null && bio.length > 200) {
    throw new ApiError("validation_failed", {
      errors: [{ path: "body.bio", code: "too_big" }],
    });
  }
  const gender = input.gender === undefined ? user.gender : input.gender;
  await env.DB.prepare(
    "UPDATE users SET nickname = ?, bio = ?, gender = ?, updated_at = ? WHERE id = ?",
  )
    .bind(nickname ?? null, bio ?? null, gender ?? null, Date.now(), user.id)
    .run();
  return { ...user, nickname: nickname ?? null, bio: bio ?? null, gender: gender ?? null };
}

export async function getUnread(env: Env, userId: string) {
  const notices = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM activity_notice WHERE user_id = ? AND read_at IS NULL",
  )
    .bind(userId)
    .first<{ n: number }>();
  const direct = await env.DB.prepare(
    `SELECT COUNT(*) AS n
       FROM message m
       JOIN conversation c ON c.id = m.conversation_id AND c.kind = 'direct'
       LEFT JOIN conversation_read r ON r.conversation_id = c.id AND r.user_id = ?
      WHERE (c.dm_low_user_id = ? OR c.dm_high_user_id = ?)
        AND m.sender_user_id IS NOT NULL AND m.sender_user_id <> ?
        AND m.kind IN ('text', 'dm_request')
        AND m.id > COALESCE(r.last_read_message_id, 0)`,
  )
    .bind(userId, userId, userId, userId)
    .first<{ n: number }>();
  const activityGroup = await env.DB.prepare(
    `SELECT COUNT(*) AS n
       FROM message m
       JOIN conversation c ON c.id = m.conversation_id AND c.kind = 'activity_group'
       JOIN activity a ON a.id = c.activity_id
       LEFT JOIN activity_member am ON am.activity_id = a.id AND am.user_id = ?
       LEFT JOIN conversation_read r ON r.conversation_id = c.id AND r.user_id = ?
      WHERE (a.host_user_id = ? OR am.left_at IS NULL)
        AND (a.host_user_id = ? OR am.user_id IS NOT NULL)
        AND (m.sender_user_id IS NULL OR m.sender_user_id <> ?)
        AND m.id > COALESCE(am.group_after_message_id, 0)
        AND m.id > COALESCE(r.last_read_message_id, 0)`,
  )
    .bind(userId, userId, userId, userId, userId)
    .first<{ n: number }>();
  const directCount = direct?.n ?? 0;
  const groupCount = activityGroup?.n ?? 0;
  const noticeCount = notices?.n ?? 0;
  return {
    total: directCount + groupCount + noticeCount,
    direct: directCount,
    activity_group: groupCount,
    notices: noticeCount,
  };
}
