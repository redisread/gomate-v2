import type { z } from "@hono/zod-openapi";
import type { Env } from "../env";
import { ApiError } from "../http/problem";
import type {
  NoticeReadAllResultSchema,
  NoticeReadResultSchema,
  NoticeSchema,
} from "../http/schemas";
import {
  mailFrom,
  renderHtmlParagraphs,
  resolveMailAdapter,
  type MailAdapter,
  type MailMessage,
  type MailSendResult,
} from "../mail";
import { iso } from "./activities";

type Notice = z.infer<typeof NoticeSchema>;
type NoticeReadResult = z.infer<typeof NoticeReadResultSchema>;
type NoticeReadAllResult = z.infer<typeof NoticeReadAllResultSchema>;
type NoticeFacts = Notice["facts"];

interface NoticeRow {
  id: string;
  kind: Notice["kind"];
  occurred_at: number;
  created_at: number;
  read_at: number | null;
  facts: string;
  activity_id: string;
  activity_title: string;
  starts_at: number;
  ends_at: number;
  timezone: string;
  primary_location_name: string;
}

const NOTICE_SELECT = `SELECT e.id, e.kind, e.occurred_at, e.created_at, n.read_at, e.facts,
            a.id AS activity_id, a.title AS activity_title,
            a.starts_at, a.ends_at, a.timezone, l.name AS primary_location_name
       FROM activity_notice n
       JOIN activity_notice_event e ON e.id = n.event_id
       JOIN activity a ON a.id = e.activity_id
       JOIN location l ON l.id = a.primary_location_id`;

function parseFacts(raw: string): NoticeFacts {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
      const result: NoticeFacts = {};
      for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
        if (
          typeof value === "string" ||
          typeof value === "number" ||
          typeof value === "boolean" ||
          value === null
        ) {
          result[key] = value;
        }
      }
      return result;
    }
  } catch {
    // Malformed facts fall back to an empty snapshot.
  }
  return {};
}

function toNoticeDto(row: NoticeRow): Notice {
  return {
    id: row.id,
    kind: row.kind,
    activity: {
      id: row.activity_id,
      title: row.activity_title,
      starts_at: iso(row.starts_at)!,
      ends_at: iso(row.ends_at)!,
      timezone: row.timezone,
      primary_location_name: row.primary_location_name,
    },
    occurred_at: iso(row.occurred_at)!,
    created_at: iso(row.created_at)!,
    read_at: iso(row.read_at),
    facts: parseFacts(row.facts),
  };
}

function encodeNoticeCursor(createdAt: number, id: string): string {
  const bytes = new TextEncoder().encode(JSON.stringify([createdAt, id]));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/gu, "-").replace(/\//gu, "_").replace(/=+$/u, "");
}

function decodeNoticeCursor(cursor: string): { createdAt: number; id: string } {
  try {
    const normalized = cursor.replace(/-/gu, "+").replace(/_/gu, "/");
    const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
    if (
      Array.isArray(parsed) &&
      parsed.length === 2 &&
      typeof parsed[0] === "number" &&
      Number.isSafeInteger(parsed[0]) &&
      typeof parsed[1] === "string" &&
      parsed[1].length > 0
    ) {
      return { createdAt: parsed[0], id: parsed[1] };
    }
  } catch {
    // Fall through to validation_failed.
  }
  throw new ApiError("validation_failed", {
    errors: [{ path: "query.cursor", code: "invalid_value" }],
  });
}

export async function listNotices(
  env: Env,
  userId: string,
  input: { limit: number; cursor: string | null },
): Promise<{ items: Notice[]; next_cursor: string | null; unread_count: number }> {
  const cursor = input.cursor ? decodeNoticeCursor(input.cursor) : null;
  const params: unknown[] = [userId];
  let filter = " WHERE n.user_id = ?";
  if (cursor) {
    filter += " AND (e.created_at < ? OR (e.created_at = ? AND e.id < ?))";
    params.push(cursor.createdAt, cursor.createdAt, cursor.id);
  }
  const results = await env.DB.batch([
    env.DB.prepare(`${NOTICE_SELECT}${filter} ORDER BY e.created_at DESC, e.id DESC LIMIT ?`).bind(
      ...params,
      input.limit + 1,
    ),
    env.DB.prepare(
      "SELECT COUNT(*) AS n FROM activity_notice WHERE user_id = ? AND read_at IS NULL",
    ).bind(userId),
  ]);
  const all = (results[0]?.results ?? []) as NoticeRow[];
  const page = all.slice(0, input.limit);
  const last = page[page.length - 1];
  const unread = (results[1]?.results?.[0] ?? null) as { n: number } | null;
  return {
    items: page.map(toNoticeDto),
    next_cursor:
      all.length > input.limit && last ? encodeNoticeCursor(last.created_at, last.id) : null,
    unread_count: unread?.n ?? 0,
  };
}

export async function getNotice(env: Env, userId: string, noticeId: string): Promise<Notice> {
  const row = await env.DB.prepare(`${NOTICE_SELECT} WHERE n.event_id = ? AND n.user_id = ?`)
    .bind(noticeId, userId)
    .first<NoticeRow>();
  if (!row) throw new ApiError("not_found");
  return toNoticeDto(row);
}

export async function markNoticeRead(
  env: Env,
  userId: string,
  noticeId: string,
): Promise<NoticeReadResult> {
  const now = Date.now();
  const existing = await env.DB.prepare(
    "SELECT read_at FROM activity_notice WHERE event_id = ? AND user_id = ?",
  )
    .bind(noticeId, userId)
    .first<{ read_at: number | null }>();
  if (!existing) throw new ApiError("not_found");
  if (existing.read_at == null) {
    const res = await env.DB.prepare(
      `UPDATE activity_notice SET read_at = ?
        WHERE event_id = ? AND user_id = ? AND read_at IS NULL`,
    )
      .bind(now, noticeId, userId)
      .run();
    if ((res.meta.changes ?? 0) === 1) {
      return { id: noticeId, read_at: iso(now)! };
    }
  }
  const fresh = await env.DB.prepare(
    "SELECT read_at FROM activity_notice WHERE event_id = ? AND user_id = ?",
  )
    .bind(noticeId, userId)
    .first<{ read_at: number | null }>();
  if (!fresh) throw new ApiError("not_found");
  return { id: noticeId, read_at: iso(fresh.read_at)! };
}

export async function markAllNoticesRead(env: Env, userId: string): Promise<NoticeReadAllResult> {
  const res = await env.DB.prepare(
    `UPDATE activity_notice SET read_at = ?
      WHERE user_id = ? AND read_at IS NULL`,
  )
    .bind(Date.now(), userId)
    .run();
  return { updated: res.meta.changes ?? 0 };
}

export interface ReminderStage {
  label: string;
  hours: number;
}

const DEFAULT_REMINDER_HOURS = [2, 24];

/**
 * Parses comma-separated hours into ascending stages. Invalid or empty
 * configuration falls back to the 2h / 24h defaults ("24,2" is accepted).
 */
export function parseReminderStages(raw: string | undefined): ReminderStage[] {
  const tokens = (raw ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  let hours: number[] = [];
  if (tokens.length > 0) {
    const parsed = tokens.map((token) => Number(token));
    if (parsed.every((value) => Number.isFinite(value) && value > 0)) {
      hours = [...new Set(parsed)].sort((a, b) => a - b);
    }
  }
  if (hours.length === 0) hours = [...DEFAULT_REMINDER_HOURS];
  return hours.map((value) => ({ label: `${value}h`, hours: value }));
}

/** Returns the single stage whose window contains `remainingMs`, if any. */
export function activeReminderStage(
  stages: ReminderStage[],
  remainingMs: number,
): ReminderStage | null {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return null;
  for (let index = 0; index < stages.length; index += 1) {
    const lowerMs = index === 0 ? 0 : stages[index - 1]!.hours * 3600_000;
    const upperMs = stages[index]!.hours * 3600_000;
    if (remainingMs > lowerMs && remainingMs <= upperMs) return stages[index]!;
  }
  return null;
}

export function isReminderStageApplicable(
  stages: ReminderStage[],
  label: string,
  remainingMs: number,
): boolean {
  const active = activeReminderStage(stages, remainingMs);
  return active !== null && active.label === label;
}

const UNFORMED_BATCH_LIMIT = 100;

/**
 * Creates the one-time `unformed` event, notices and pending email rows for
 * activities that reached starts_at without confirmation or cancellation.
 * `occurred_at` is always the planned start time; late catch-up only changes
 * `created_at`. Idempotent under concurrent sweeps.
 */
export async function generateUnformedNotices(env: Env, now: number): Promise<number> {
  const due = await env.DB.prepare(
    `SELECT a.id
       FROM activity a
      WHERE a.confirmed_at IS NULL AND a.cancelled_at IS NULL AND a.starts_at <= ?
        AND NOT EXISTS (SELECT 1 FROM activity_notice_event e
                         WHERE e.activity_id = a.id AND e.kind = 'unformed')
      ORDER BY a.starts_at ASC, a.id ASC
      LIMIT ?`,
  )
    .bind(now, UNFORMED_BATCH_LIMIT)
    .all<{ id: string }>();
  let created = 0;
  for (const activity of due.results ?? []) {
    const eventId = crypto.randomUUID();
    const results = await env.DB.batch([
      env.DB.prepare(
        `INSERT OR IGNORE INTO activity_notice_event
           (id, activity_id, kind, occurrence_key, occurred_at, created_at, facts)
         SELECT ?, a.id, 'unformed', 'unformed', a.starts_at, ?,
                json_object(
                  'starts_at', a.starts_at, 'ends_at', a.ends_at,
                  'timezone', a.timezone, 'location_name', l.name
                )
           FROM activity a
           JOIN location l ON l.id = a.primary_location_id
          WHERE a.id = ? AND a.confirmed_at IS NULL AND a.cancelled_at IS NULL AND a.starts_at <= ?`,
      ).bind(eventId, now, activity.id, now),
      env.DB.prepare(
        `INSERT OR IGNORE INTO activity_notice (event_id, user_id, created_at)
         SELECT ?, x.user_id, ?
           FROM (
             SELECT a.host_user_id AS user_id
               FROM activity a
              WHERE a.id = ? AND a.confirmed_at IS NULL AND a.cancelled_at IS NULL AND a.starts_at <= ?
             UNION
             SELECT m.user_id
               FROM activity_member m JOIN activity a ON a.id = m.activity_id
              WHERE m.activity_id = ? AND m.left_at IS NULL
                AND a.confirmed_at IS NULL AND a.cancelled_at IS NULL AND a.starts_at <= ?
           ) x
          WHERE EXISTS (SELECT 1 FROM activity_notice_event e WHERE e.id = ? AND e.activity_id = ?)`,
      ).bind(eventId, now, activity.id, now, activity.id, now, eventId, activity.id),
      env.DB.prepare(
        `INSERT OR IGNORE INTO activity_notice_email
           (event_id, user_id, state, attempt_count, next_attempt_at)
         SELECT n.event_id, n.user_id, 'pending', 0, ?
           FROM activity_notice n JOIN users u ON u.id = n.user_id
          WHERE n.event_id = ? AND u.email_verified = 1 AND u.status = 'active'
            AND u.deleted_at IS NULL AND length(trim(u.email)) > 0
            AND EXISTS (SELECT 1 FROM activity_notice_event e WHERE e.id = ? AND e.activity_id = ?)`,
      ).bind(now, eventId, eventId, activity.id),
    ]);
    if ((results[0]?.meta.changes ?? 0) === 1) created += 1;
  }
  return created;
}

interface ReminderEmailRow {
  event_id: string;
  user_id: string;
  facts: string;
  plan_revision: number;
  confirmed_at: number | null;
  cancelled_at: number | null;
  starts_at: number;
}

async function cleanupStaleReminderEmails(
  env: Env,
  now: number,
  stages: ReminderStage[],
): Promise<number> {
  const rows = await env.DB.prepare(
    `SELECT em.event_id, em.user_id, e.facts,
            a.plan_revision, a.confirmed_at, a.cancelled_at, a.starts_at
       FROM activity_notice_email em
       JOIN activity_notice_event e ON e.id = em.event_id
       JOIN activity a ON a.id = e.activity_id
      WHERE e.kind = 'host_confirm_reminder' AND em.state IN ('pending', 'failed')
      ORDER BY em.next_attempt_at ASC, em.event_id ASC, em.user_id ASC
      LIMIT 200`,
  ).all<ReminderEmailRow>();
  const stale: { event_id: string; user_id: string }[] = [];
  for (const row of rows.results ?? []) {
    const facts = parseFacts(row.facts);
    const revision = typeof facts.plan_revision === "number" ? facts.plan_revision : null;
    const stage = typeof facts.stage === "string" ? facts.stage : null;
    const applicable =
      revision === row.plan_revision &&
      row.confirmed_at == null &&
      row.cancelled_at == null &&
      row.starts_at > now &&
      stage !== null &&
      isReminderStageApplicable(stages, stage, row.starts_at - now);
    if (!applicable) stale.push({ event_id: row.event_id, user_id: row.user_id });
  }
  if (stale.length === 0) return 0;
  const results = await env.DB.batch(
    stale.map((row) =>
      env.DB.prepare(
        `UPDATE activity_notice_email
            SET state = 'skipped', last_error_code = 'reminder_stale'
          WHERE event_id = ? AND user_id = ? AND state IN ('pending', 'failed')`,
      ).bind(row.event_id, row.user_id),
    ),
  );
  return results.reduce((sum, result) => sum + (result.meta.changes ?? 0), 0);
}

export interface ReminderGenerationResult {
  generated: number;
  cleaned: number;
}

/**
 * Generates at most one reminder stage per activity per sweep and cleans up
 * pending/failed rows that are already stale before delivery can claim them.
 */
export async function generateHostConfirmReminders(
  env: Env,
  now: number,
): Promise<ReminderGenerationResult> {
  const stages = parseReminderStages(env.CONFIRM_REMINDER_STAGES);
  const cleaned = await cleanupStaleReminderEmails(env, now, stages);
  const maxHours = stages[stages.length - 1]?.hours ?? 0;
  const horizon = now + Math.round(maxHours * 3600_000);
  const candidates = await env.DB.prepare(
    `SELECT a.id, a.host_user_id, a.plan_revision, a.starts_at
       FROM activity a
      WHERE a.confirmed_at IS NULL AND a.cancelled_at IS NULL
        AND a.starts_at > ? AND a.starts_at <= ?
      ORDER BY a.starts_at ASC, a.id ASC
      LIMIT 200`,
  )
    .bind(now, horizon)
    .all<{ id: string; host_user_id: string; plan_revision: number; starts_at: number }>();
  let generated = 0;
  for (const activity of candidates.results ?? []) {
    const stage = activeReminderStage(stages, activity.starts_at - now);
    if (!stage) continue;
    const occurrenceKey = `confirm_reminder:${activity.plan_revision}:${stage.label}`;
    const eventId = crypto.randomUUID();
    const results = await env.DB.batch([
      env.DB.prepare(
        `INSERT OR IGNORE INTO activity_notice_event
           (id, activity_id, kind, occurrence_key, occurred_at, created_at, facts)
         SELECT ?, a.id, 'host_confirm_reminder', ?, ?, ?,
                json_object('plan_revision', a.plan_revision, 'stage', ?)
           FROM activity a
          WHERE a.id = ? AND a.plan_revision = ?
            AND a.confirmed_at IS NULL AND a.cancelled_at IS NULL AND a.starts_at > ?`,
      ).bind(
        eventId,
        occurrenceKey,
        now,
        now,
        stage.label,
        activity.id,
        activity.plan_revision,
        now,
      ),
      env.DB.prepare(
        `INSERT OR IGNORE INTO activity_notice (event_id, user_id, created_at)
         SELECT ?, a.host_user_id, ?
           FROM activity a
          WHERE a.id = ?
            AND EXISTS (SELECT 1 FROM activity_notice_event e WHERE e.id = ? AND e.activity_id = ?)`,
      ).bind(eventId, now, activity.id, eventId, activity.id),
      env.DB.prepare(
        `INSERT OR IGNORE INTO activity_notice_email
           (event_id, user_id, state, attempt_count, next_attempt_at)
         SELECT n.event_id, n.user_id, 'pending', 0, ?
           FROM activity_notice n JOIN users u ON u.id = n.user_id
          WHERE n.event_id = ? AND n.user_id = ?
            AND u.email_verified = 1 AND u.status = 'active'
            AND u.deleted_at IS NULL AND length(trim(u.email)) > 0
            AND EXISTS (SELECT 1 FROM activity_notice_event e WHERE e.id = ? AND e.activity_id = ?)`,
      ).bind(now, eventId, activity.host_user_id, eventId, activity.id),
    ]);
    if ((results[0]?.meta.changes ?? 0) === 1) generated += 1;
  }
  return { generated, cleaned };
}

const EMAIL_LEASE_MS = 5 * 60_000;
const EMAIL_MAX_ATTEMPTS = 6;
const EMAIL_BATCH_LIMIT = 50;
const EMAIL_PERMANENT_RETRY_AT = Number.MAX_SAFE_INTEGER;
const STABLE_ERROR_CODE = /^[a-z][a-z0-9_]{0,39}$/u;

/** Never persist provider prose, addresses or bodies into `last_error_code`. */
function stableErrorCode(code: string): string {
  return STABLE_ERROR_CODE.test(code) ? code : "send_failed";
}

interface DeliverableEmailRow {
  event_id: string;
  user_id: string;
  attempt_count: number;
  lease_token: string;
  lease_until: number;
  kind: string;
  facts: string;
  activity_id: string;
  activity_title: string;
  starts_at: number;
  ends_at: number;
  timezone: string;
  plan_revision: number;
  confirmed_at: number | null;
  cancelled_at: number | null;
  location_name: string;
  email: string;
  email_verified: number;
  user_status: string;
  user_deleted_at: number | null;
}

export interface EmailDeliverySummary {
  claimed: number;
  sent: number;
  failed: number;
  skipped: number;
  not_configured: boolean;
  adapter_calls: number;
}

function formatActivityTime(ms: number, timezone: string): string {
  try {
    const formatted = new Intl.DateTimeFormat("zh-CN", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(new Date(ms));
    return `${formatted}（${timezone}）`;
  } catch {
    return `${new Date(ms).toISOString()}（${timezone}）`;
  }
}

function factNumber(facts: NoticeFacts, key: string, fallback: number): number {
  const value = facts[key];
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function factString(facts: NoticeFacts, key: string, fallback: string): string {
  const value = facts[key];
  return typeof value === "string" && value.length > 0 ? value : fallback;
}

function buildNoticeEmail(env: Env, row: DeliverableEmailRow): MailMessage | null {
  const facts = parseFacts(row.facts);
  const origin = new URL(env.APP_URL).origin;
  const link = `${origin}/activities/${encodeURIComponent(row.activity_id)}`;
  const title = row.activity_title;
  const startsAt = factNumber(facts, "starts_at", row.starts_at);
  const endsAt = factNumber(facts, "ends_at", row.ends_at);
  const timezone = factString(facts, "timezone", row.timezone);
  const location = factString(facts, "location_name", row.location_name);
  const timeLine =
    endsAt > startsAt
      ? `时间：${formatActivityTime(startsAt, timezone)} 至 ${formatActivityTime(endsAt, timezone)}`
      : `时间：${formatActivityTime(startsAt, timezone)}`;
  const locationLine = `地点：${location}`;
  let subject: string;
  let paragraphs: string[];
  switch (row.kind) {
    case "confirmed":
      subject = `活动已成行：${title}`;
      paragraphs = [`你好，活动「${title}」已确认成行。`, timeLine, locationLine];
      break;
    case "cancelled":
      subject = `活动已取消：${title}`;
      paragraphs = [`你好，活动「${title}」已取消。`, timeLine, locationLine];
      break;
    case "unformed":
      subject = `活动未成行：${title}`;
      paragraphs = [
        `你好，活动「${title}」到达计划开始时间仍未确认成行，已记为未成行。`,
        timeLine,
        locationLine,
      ];
      break;
    case "host_confirm_reminder":
      subject = `待确认成行提醒：${title}`;
      paragraphs = [
        `你好，你发起的活动「${title}」尚未确认成行。`,
        timeLine,
        locationLine,
        "请尽快确认成行或取消活动。",
      ];
      break;
    case "member_removed":
      subject = `你已被移出活动：${title}`;
      paragraphs = [`你好，发起人已将你移出活动「${title}」。`, timeLine, locationLine];
      break;
    default:
      return null;
  }
  return {
    from: mailFrom(env),
    to: row.email.trim(),
    subject,
    text: [...paragraphs, `查看活动：${link}`].join("\n"),
    html: renderHtmlParagraphs(paragraphs, { href: link, label: "查看活动" }),
    idempotencyKey: `notice:${row.event_id}:${row.user_id}`,
  };
}

/**
 * Claims due email rows atomically, re-checks recipient/staleness, sends via
 * the replaceable adapter, and writes completion or retry state only if the
 * claiming lease still matches and has not expired.
 */
export async function deliverDueNoticeEmails(
  env: Env,
  now: number,
  adapter?: MailAdapter | null,
): Promise<EmailDeliverySummary> {
  const mailer = resolveMailAdapter(env, adapter);
  if (!mailer) {
    return {
      claimed: 0,
      sent: 0,
      failed: 0,
      skipped: 0,
      not_configured: true,
      adapter_calls: 0,
    };
  }

  const candidates = await env.DB.prepare(
    `SELECT event_id, user_id
       FROM activity_notice_email
      WHERE ((state IN ('pending', 'failed') AND next_attempt_at <= ? AND attempt_count < ?)
             OR (state = 'sending' AND lease_until <= ? AND attempt_count < ?))
      ORDER BY next_attempt_at ASC, event_id ASC, user_id ASC
      LIMIT ?`,
  )
    .bind(now, EMAIL_MAX_ATTEMPTS, now, EMAIL_MAX_ATTEMPTS, EMAIL_BATCH_LIMIT)
    .all<{ event_id: string; user_id: string }>();
  const claims = (candidates.results ?? []).map((row) => ({
    ...row,
    token: crypto.randomUUID(),
  }));
  if (claims.length === 0) {
    return {
      claimed: 0,
      sent: 0,
      failed: 0,
      skipped: 0,
      not_configured: false,
      adapter_calls: 0,
    };
  }

  const leaseUntil = now + EMAIL_LEASE_MS;
  const claimResults = await env.DB.batch(
    claims.map((claim) =>
      env.DB.prepare(
        `UPDATE activity_notice_email
            SET state = 'sending', lease_token = ?, lease_until = ?,
                attempt_count = attempt_count + 1
          WHERE event_id = ? AND user_id = ?
            AND ((state IN ('pending', 'failed') AND next_attempt_at <= ? AND attempt_count < ?)
                 OR (state = 'sending' AND lease_until <= ? AND attempt_count < ?))`,
      ).bind(
        claim.token,
        leaseUntil,
        claim.event_id,
        claim.user_id,
        now,
        EMAIL_MAX_ATTEMPTS,
        now,
        EMAIL_MAX_ATTEMPTS,
      ),
    ),
  );
  const tokens = claims
    .filter((_, index) => (claimResults[index]?.meta.changes ?? 0) === 1)
    .map((claim) => claim.token);
  const summary: EmailDeliverySummary = {
    claimed: tokens.length,
    sent: 0,
    failed: 0,
    skipped: 0,
    not_configured: false,
    adapter_calls: 0,
  };
  if (tokens.length === 0) return summary;

  const placeholders = tokens.map(() => "?").join(", ");
  const claimedRows = await env.DB.prepare(
    `SELECT em.event_id, em.user_id, em.attempt_count, em.lease_token, em.lease_until,
            e.kind, e.facts,
            a.id AS activity_id, a.title AS activity_title,
            a.starts_at, a.ends_at, a.timezone, a.plan_revision,
            a.confirmed_at, a.cancelled_at,
            l.name AS location_name,
            u.email, u.email_verified, u.status AS user_status, u.deleted_at AS user_deleted_at
       FROM activity_notice_email em
       JOIN activity_notice_event e ON e.id = em.event_id
       JOIN activity_notice n ON n.event_id = em.event_id AND n.user_id = em.user_id
       JOIN activity a ON a.id = e.activity_id
       JOIN location l ON l.id = a.primary_location_id
       JOIN users u ON u.id = em.user_id
      WHERE em.state = 'sending' AND em.lease_token IN (${placeholders})`,
  )
    .bind(...tokens)
    .all<DeliverableEmailRow>();

  const finish = async (sql: string, bindings: unknown[]): Promise<number> => {
    const res = await env.DB.prepare(sql)
      .bind(...bindings)
      .run();
    return res.meta.changes ?? 0;
  };
  const guard =
    " WHERE event_id = ? AND user_id = ? AND state = 'sending' AND lease_token = ? AND lease_until = ? AND lease_until > ?";
  const skip = async (row: DeliverableEmailRow, code: string): Promise<void> => {
    const changes = await finish(
      `UPDATE activity_notice_email SET state = 'skipped', lease_token = NULL, lease_until = NULL, last_error_code = ?${guard}`,
      [code, row.event_id, row.user_id, row.lease_token, row.lease_until, now],
    );
    if (changes === 1) summary.skipped += 1;
  };

  const stages = parseReminderStages(env.CONFIRM_REMINDER_STAGES);
  for (const row of claimedRows.results ?? []) {
    const recipientUsable =
      row.email.trim().length > 0 &&
      row.email_verified === 1 &&
      row.user_status === "active" &&
      row.user_deleted_at == null;
    if (!recipientUsable) {
      await skip(row, "recipient_unavailable");
      continue;
    }

    if (row.kind === "host_confirm_reminder") {
      const facts = parseFacts(row.facts);
      const revision = typeof facts.plan_revision === "number" ? facts.plan_revision : null;
      const stage = typeof facts.stage === "string" ? facts.stage : null;
      const applicable =
        revision === row.plan_revision &&
        row.confirmed_at == null &&
        row.cancelled_at == null &&
        row.starts_at > now &&
        stage !== null &&
        isReminderStageApplicable(stages, stage, row.starts_at - now);
      if (!applicable) {
        await skip(row, "reminder_stale");
        continue;
      }
    }

    const message = buildNoticeEmail(env, row);
    if (!message) {
      await skip(row, "unsupported_event_kind");
      continue;
    }
    let result: MailSendResult;
    try {
      summary.adapter_calls += 1;
      result = await mailer.send(message);
    } catch {
      result = { ok: false as const, retryable: true, code: "network_error" };
    }
    if (result.ok) {
      const changes = await finish(
        `UPDATE activity_notice_email
            SET state = 'sent', sent_at = ?, lease_token = NULL, lease_until = NULL,
                last_error_code = NULL${guard}`,
        [now, row.event_id, row.user_id, row.lease_token, row.lease_until, now],
      );
      if (changes === 1) summary.sent += 1;
      continue;
    }
    const permanent = !result.retryable || row.attempt_count >= EMAIL_MAX_ATTEMPTS;
    const nextAttemptAt = permanent
      ? EMAIL_PERMANENT_RETRY_AT
      : now + Math.min(3600_000, 60_000 * 2 ** Math.max(0, row.attempt_count - 1));
    const changes = await finish(
      `UPDATE activity_notice_email
          SET state = 'failed', lease_token = NULL, lease_until = NULL,
              last_error_code = ?, next_attempt_at = ?${guard}`,
      [
        stableErrorCode(result.code),
        nextAttemptAt,
        row.event_id,
        row.user_id,
        row.lease_token,
        row.lease_until,
        now,
      ],
    );
    if (changes === 1) summary.failed += 1;
  }
  return summary;
}
