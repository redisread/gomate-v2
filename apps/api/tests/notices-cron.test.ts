/// <reference types="@cloudflare/vitest-plugin/types" />
import { describe, expect, it } from "vitest";
import { runCron } from "../src/cron";
import type { MailAdapter, MailMessage, MailSendResult } from "../src/mail";
import {
  activeReminderStage,
  deliverDueNoticeEmails,
  parseReminderStages,
} from "../src/modules/notices";
import { createBearerUser, seedCatalog, testEnv, type BearerUser } from "./helpers";

async function insertActivity(
  host: BearerUser,
  locationId: string,
  overrides: Partial<{
    id: string;
    title: string;
    startsAt: number;
    endsAt: number;
    planRevision: number;
    confirmedAt: number | null;
    cancelledAt: number | null;
  }> = {},
): Promise<string> {
  const id = overrides.id ?? crypto.randomUUID();
  const startsAt = overrides.startsAt ?? Date.now() + 48 * 3600_000;
  const endsAt = overrides.endsAt ?? startsAt + 3600_000;
  await testEnv.DB.prepare(
    `INSERT INTO activity
       (id, host_user_id, primary_location_id, is_multi_stop, type, title, description,
        starts_at, ends_at, timezone, capacity, recruitment_open, confirmed_at, cancelled_at,
        plan_revision, created_at, updated_at)
     VALUES (?, ?, ?, 0, 'citywalk', ?, '', ?, ?, 'Asia/Shanghai', 4, 1, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      host.userId,
      locationId,
      overrides.title ?? "周末老城漫步",
      startsAt,
      endsAt,
      overrides.confirmedAt ?? null,
      overrides.cancelledAt ?? null,
      overrides.planRevision ?? 1,
      startsAt - 100_000,
      startsAt - 100_000,
    )
    .run();
  return id;
}

async function insertMember(
  activityId: string,
  user: BearerUser,
  joinedAt: number,
  leftAt: number | null = null,
): Promise<void> {
  await testEnv.DB.prepare(
    `INSERT INTO activity_member
       (activity_id, user_id, joined_at, join_no, left_at, left_reason, group_after_message_id)
     VALUES (?, ?, ?, 1, ?, ?, 0)`,
  )
    .bind(activityId, user.userId, joinedAt, leftAt, leftAt === null ? null : "withdrawn")
    .run();
}

async function insertUnverifiedUser(email: string): Promise<string> {
  const id = crypto.randomUUID();
  await testEnv.DB.prepare(
    "INSERT INTO users (id, name, email, email_verified, role, status) VALUES (?, 'Unverified', ?, 0, 'user', 'active')",
  )
    .bind(id, email)
    .run();
  return id;
}

interface SeedEventInput {
  eventId?: string;
  activityId: string;
  kind: "confirmed" | "cancelled" | "unformed" | "host_confirm_reminder" | "member_removed";
  occurrenceKey?: string;
  occurredAt: number;
  createdAt?: number;
  facts?: Record<string, unknown>;
  recipient: BearerUser;
  email?: Partial<{
    state: "pending" | "sending" | "sent" | "failed" | "skipped";
    attemptCount: number;
    nextAttemptAt: number;
    leaseToken: string | null;
    leaseUntil: number | null;
    sentAt: number | null;
    lastErrorCode: string | null;
  }>;
}

async function seedEvent(input: SeedEventInput): Promise<string> {
  const eventId = input.eventId ?? crypto.randomUUID();
  const createdAt = input.createdAt ?? input.occurredAt;
  const email = input.email ?? {};
  const state = email.state ?? "pending";
  const leaseToken = state === "sending" ? (email.leaseToken ?? "lease-1") : null;
  const leaseUntil = state === "sending" ? (email.leaseUntil ?? input.occurredAt + 300_000) : null;
  const sentAt = state === "sent" ? (email.sentAt ?? input.occurredAt) : null;
  await testEnv.DB.batch([
    testEnv.DB.prepare(
      `INSERT INTO activity_notice_event
         (id, activity_id, kind, occurrence_key, occurred_at, created_at, facts)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      eventId,
      input.activityId,
      input.kind,
      input.occurrenceKey ?? `occ-${eventId}`,
      input.occurredAt,
      createdAt,
      JSON.stringify(input.facts ?? {}),
    ),
    testEnv.DB.prepare(
      "INSERT INTO activity_notice (event_id, user_id, created_at) VALUES (?, ?, ?)",
    ).bind(eventId, input.recipient.userId, createdAt),
    testEnv.DB.prepare(
      `INSERT INTO activity_notice_email
         (event_id, user_id, state, attempt_count, next_attempt_at, lease_token, lease_until, sent_at, last_error_code)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      eventId,
      input.recipient.userId,
      state,
      email.attemptCount ?? 0,
      email.nextAttemptAt ?? input.occurredAt,
      leaseToken,
      leaseUntil,
      sentAt,
      email.lastErrorCode ?? null,
    ),
  ]);
  return eventId;
}

function fakeAdapter(
  handler: (message: MailMessage, call: number) => MailSendResult = () => ({ ok: true }),
): MailAdapter & { calls: MailMessage[] } {
  const calls: MailMessage[] = [];
  return {
    calls,
    async send(message) {
      calls.push(message);
      return handler(message, calls.length);
    },
  };
}

async function readEmailRow(eventId: string, userId: string) {
  return testEnv.DB.prepare(
    `SELECT state, attempt_count, next_attempt_at, lease_token, lease_until, sent_at, last_error_code
       FROM activity_notice_email WHERE event_id = ? AND user_id = ?`,
  )
    .bind(eventId, userId)
    .first<{
      state: string;
      attempt_count: number;
      next_attempt_at: number;
      lease_token: string | null;
      lease_until: number | null;
      sent_at: number | null;
      last_error_code: string | null;
    }>();
}

describe("reminder stage configuration", () => {
  it("parses ascending stages and falls back to 2h/24h for empty or invalid config", () => {
    expect(parseReminderStages(undefined).map((s) => s.label)).toEqual(["2h", "24h"]);
    expect(parseReminderStages("").map((s) => s.label)).toEqual(["2h", "24h"]);
    expect(parseReminderStages("24,abc").map((s) => s.label)).toEqual(["2h", "24h"]);
    expect(parseReminderStages("0,-1").map((s) => s.label)).toEqual(["2h", "24h"]);
    expect(parseReminderStages("24,2").map((s) => s.label)).toEqual(["2h", "24h"]);
    expect(parseReminderStages("24, 2, 24").map((s) => s.label)).toEqual(["2h", "24h"]);
    expect(parseReminderStages("1,0.5,48").map((s) => s.label)).toEqual(["0.5h", "1h", "48h"]);
  });

  it("assigns remaining time to exactly one ascending window", () => {
    const stages = parseReminderStages("2,24");
    expect(activeReminderStage(stages, 0)).toBeNull();
    expect(activeReminderStage(stages, -1)).toBeNull();
    expect(activeReminderStage(stages, 2 * 3600_000)?.label).toBe("2h");
    expect(activeReminderStage(stages, 2 * 3600_000 + 1)?.label).toBe("24h");
    expect(activeReminderStage(stages, 24 * 3600_000)?.label).toBe("24h");
    expect(activeReminderStage(stages, 24 * 3600_000 + 1)).toBeNull();
  });
});

describe("unformed notice generation", () => {
  it("creates one event, notices for host and active members, and pending emails only for verified active recipients", async () => {
    const catalog = await seedCatalog();
    const host = await createBearerUser("unformed-host@example.com");
    const member = await createBearerUser("unformed-member@example.com");
    const leftMember = await createBearerUser("unformed-left@example.com");
    const base = 1_800_000_000_000;
    const startsAt = base - 5000;
    const activityId = await insertActivity(host, catalog.locationId, {
      startsAt,
      endsAt: base + 3000,
    });
    await insertMember(activityId, member, base - 100_000);
    await insertMember(activityId, leftMember, base - 100_000, base - 50_000);
    const unverifiedId = await insertUnverifiedUser("unformed-unverified@example.com");
    await testEnv.DB.prepare(
      `INSERT INTO activity_member
         (activity_id, user_id, joined_at, join_no, left_at, left_reason, group_after_message_id)
       VALUES (?, ?, ?, 2, NULL, NULL, 0)`,
    )
      .bind(activityId, unverifiedId, base - 100_000)
      .run();

    const adapter = fakeAdapter();
    const summary = await runCron(testEnv, base, null);
    expect(summary.unformed).toBe(1);
    expect(summary.errors).toEqual([]);
    expect(summary.delivery?.not_configured).toBe(true);

    const event = await testEnv.DB.prepare(
      "SELECT id, kind, occurrence_key, occurred_at, created_at, facts FROM activity_notice_event WHERE activity_id = ?",
    )
      .bind(activityId)
      .first<{
        id: string;
        kind: string;
        occurrence_key: string;
        occurred_at: number;
        created_at: number;
        facts: string;
      }>();
    expect(event).toMatchObject({
      kind: "unformed",
      occurrence_key: "unformed",
      occurred_at: startsAt,
      created_at: base,
    });
    expect(JSON.parse(event!.facts)).toEqual({
      starts_at: startsAt,
      ends_at: base + 3000,
      timezone: "Asia/Shanghai",
      location_name: expect.any(String),
    });

    const notices = await testEnv.DB.prepare(
      "SELECT user_id FROM activity_notice WHERE event_id = ? ORDER BY user_id",
    )
      .bind(event!.id)
      .all<{ user_id: string }>();
    const noticeUsers = (notices.results ?? []).map((r) => r.user_id).sort();
    expect(noticeUsers).toEqual([host.userId, member.userId, unverifiedId].sort());

    const emails = await testEnv.DB.prepare(
      "SELECT user_id, state, attempt_count FROM activity_notice_email WHERE event_id = ? ORDER BY user_id",
    )
      .bind(event!.id)
      .all<{ user_id: string; state: string; attempt_count: number }>();
    expect((emails.results ?? []).map((r) => r.user_id).sort()).toEqual(
      [host.userId, member.userId].sort(),
    );
    expect(
      (emails.results ?? []).every((r) => r.state === "pending" && r.attempt_count === 0),
    ).toBe(true);

    // No adapter configured: no claims; repeated sweeps never duplicate.
    const again = await runCron(testEnv, base + 1000, null);
    expect(again.unformed).toBe(0);
    expect(adapter.calls).toHaveLength(0);
    const count = await testEnv.DB.prepare(
      "SELECT COUNT(*) AS n FROM activity_notice_event WHERE activity_id = ? AND kind = 'unformed'",
    )
      .bind(activityId)
      .first<{ n: number }>();
    expect(count?.n).toBe(1);
  });
});

describe("host confirm reminders", () => {
  it("generates at most one stage per sweep, cleans stale rows, and invalidates on revision changes", async () => {
    const catalog = await seedCatalog();
    const host = await createBearerUser("reminder-host@example.com");
    const base = 1_800_000_000_000;
    const startsAt = base + 48 * 3600_000;
    const activityId = await insertActivity(host, catalog.locationId, { startsAt });
    const confirmedId = await insertActivity(host, catalog.locationId, {
      startsAt: startsAt + 100 * 3600_000,
      confirmedAt: base,
    });

    const at10h = await runCron(testEnv, startsAt - 10 * 3600_000, null);
    expect(at10h.reminders).toBe(1);
    expect(at10h.reminderCleaned).toBe(0);

    const first = await testEnv.DB.prepare(
      `SELECT e.id, e.occurrence_key, e.occurred_at, e.created_at, e.facts
         FROM activity_notice_event e WHERE e.activity_id = ? AND e.kind = 'host_confirm_reminder'`,
    )
      .bind(activityId)
      .first<{
        id: string;
        occurrence_key: string;
        occurred_at: number;
        created_at: number;
        facts: string;
      }>();
    expect(first).toMatchObject({
      occurrence_key: "confirm_reminder:1:24h",
      occurred_at: startsAt - 10 * 3600_000,
      created_at: startsAt - 10 * 3600_000,
    });
    expect(JSON.parse(first!.facts)).toEqual({ plan_revision: 1, stage: "24h" });
    const firstNotice = await testEnv.DB.prepare(
      "SELECT user_id FROM activity_notice WHERE event_id = ?",
    )
      .bind(first!.id)
      .all<{ user_id: string }>();
    expect(firstNotice.results?.map((r) => r.user_id)).toEqual([host.userId]);

    // Same sweep again: nothing new; confirmed activity gets nothing.
    expect((await runCron(testEnv, startsAt - 10 * 3600_000, null)).reminders).toBe(0);
    const confirmedReminderCount = await testEnv.DB.prepare(
      "SELECT COUNT(*) AS n FROM activity_notice_event WHERE activity_id = ? AND kind = 'host_confirm_reminder'",
    )
      .bind(confirmedId)
      .first<{ n: number }>();
    expect(confirmedReminderCount?.n).toBe(0);

    // Enter the 2h window: old 24h pending row is cleaned before claim, new 2h generated.
    const at1h = await runCron(testEnv, startsAt - 3600_000, null);
    expect(at1h.reminders).toBe(1);
    expect(at1h.reminderCleaned).toBe(1);
    const firstEmail = await readEmailRow(first!.id, host.userId);
    expect(firstEmail?.state).toBe("skipped");
    expect(firstEmail?.last_error_code).toBe("reminder_stale");
    const second = await testEnv.DB.prepare(
      `SELECT e.id, e.facts FROM activity_notice_event e
        WHERE e.activity_id = ? AND e.kind = 'host_confirm_reminder' AND e.occurrence_key = 'confirm_reminder:1:2h'`,
    )
      .bind(activityId)
      .first<{ id: string; facts: string }>();
    expect(JSON.parse(second!.facts)).toEqual({ plan_revision: 1, stage: "2h" });

    // Revision bump (even with the same starts_at) invalidates old reminder rows.
    await testEnv.DB.prepare("UPDATE activity SET plan_revision = 2, starts_at = ? WHERE id = ?")
      .bind(startsAt, activityId)
      .run();
    const afterRevision = await runCron(testEnv, startsAt - 3600_000, null);
    expect(afterRevision.reminders).toBe(1);
    expect(afterRevision.reminderCleaned).toBe(1);
    const oldSecondEmail = await readEmailRow(second!.id, host.userId);
    expect(oldSecondEmail?.state).toBe("skipped");
    expect(oldSecondEmail?.last_error_code).toBe("reminder_stale");
    const newRevisionEvent = await testEnv.DB.prepare(
      `SELECT id, facts FROM activity_notice_event
        WHERE activity_id = ? AND occurrence_key = 'confirm_reminder:2:2h'`,
    )
      .bind(activityId)
      .first<{ id: string; facts: string }>();
    expect(newRevisionEvent).toBeTruthy();
    expect((await readEmailRow(newRevisionEvent!.id, host.userId))?.state).toBe("pending");

    // Revision bump with starts_at changed back to the original value still invalidates rev 2.
    await testEnv.DB.prepare("UPDATE activity SET plan_revision = 3, starts_at = ? WHERE id = ?")
      .bind(startsAt + 1800_000, activityId)
      .run();
    await testEnv.DB.prepare("UPDATE activity SET starts_at = ? WHERE id = ?")
      .bind(startsAt, activityId)
      .run();
    const afterBack = await runCron(testEnv, startsAt - 3600_000, null);
    expect(afterBack.reminderCleaned).toBe(1);
    expect((await readEmailRow(newRevisionEvent!.id, host.userId))?.state).toBe("skipped");
    expect(afterBack.reminders).toBe(1);
  });
});

describe("notice email delivery", () => {
  it("sends confirmed notice through adapter with deterministic idempotency key and no provider secrets", async () => {
    const catalog = await seedCatalog();
    const host = await createBearerUser("deliver-host@example.com");
    const now = 1_800_000_000_000;
    const startsAt = now + 48 * 3600_000;
    const activityId = await insertActivity(host, catalog.locationId, {
      startsAt,
      title: "周末老城漫步",
    });
    const eventId = await seedEvent({
      activityId,
      kind: "confirmed",
      occurredAt: now,
      facts: {
        plan_revision: 1,
        starts_at: startsAt,
        ends_at: startsAt + 3600_000,
        timezone: "Asia/Shanghai",
        location_name: "南头古城",
      },
      recipient: host,
    });
    const adapter = fakeAdapter();
    const summary = await deliverDueNoticeEmails(testEnv, now, adapter);
    expect(summary).toMatchObject({ claimed: 1, sent: 1, failed: 0, skipped: 0, adapter_calls: 1 });
    expect(adapter.calls).toHaveLength(1);
    const message = adapter.calls[0]!;
    expect(message.from).toBe("GoMate <no-reply@gomate.live>");
    expect(message.to).toBe("deliver-host@example.com");
    expect(message.subject).toBe("好消息，「周末老城漫步」确认成行啦");
    expect(message.text).toContain(
      "发起人已经拍板，「周末老城漫步」正式成行！出发前记得再看一眼时间和地点，我们到时见。",
    );
    expect(message.text).toContain("地点：南头古城");
    expect(message.text).toContain("查看活动：https://app.gomate.test/activities/");
    expect(message.html).toContain("查看活动");
    expect(message.idempotencyKey).toBe(`notice:${eventId}:${host.userId}`);

    const row = await readEmailRow(eventId, host.userId);
    expect(row).toMatchObject({
      state: "sent",
      attempt_count: 1,
      sent_at: now,
      lease_token: null,
      lease_until: null,
      last_error_code: null,
    });

    const second = await deliverDueNoticeEmails(testEnv, now, adapter);
    expect(second.adapter_calls).toBe(0);
    expect(adapter.calls).toHaveLength(1);
  });

  it("uses the human-centered copy for every activity notice kind", async () => {
    const catalog = await seedCatalog();
    const host = await createBearerUser("copy-notices@example.com");
    const now = 1_800_000_000_000;
    const startsAt = now + 1 * 3600_000;
    const activityId = await insertActivity(host, catalog.locationId, {
      startsAt,
      title: "周末老城漫步",
    });
    const commonFacts = {
      starts_at: startsAt,
      ends_at: startsAt + 3600_000,
      timezone: "Asia/Shanghai",
      location_name: "南头古城",
    };
    const events: {
      kind: SeedEventInput["kind"];
      occurrenceKey: string;
      facts?: Record<string, unknown>;
    }[] = [
      { kind: "confirmed", occurrenceKey: "copy-confirmed" },
      { kind: "cancelled" as const, occurrenceKey: "copy-cancelled" },
      { kind: "unformed" as const, occurrenceKey: "copy-unformed" },
      {
        kind: "host_confirm_reminder" as const,
        occurrenceKey: "copy-reminder-2h",
        facts: { plan_revision: 1, stage: "2h" },
      },
      { kind: "member_removed" as const, occurrenceKey: "copy-member-removed" },
    ];
    for (const event of events) {
      await seedEvent({
        activityId,
        kind: event.kind,
        occurrenceKey: event.occurrenceKey,
        occurredAt: now,
        facts: { ...commonFacts, ...event.facts },
        recipient: host,
      });
    }

    const adapter = fakeAdapter();
    const summary = await deliverDueNoticeEmails(testEnv, now, adapter);
    expect(summary).toMatchObject({ claimed: 5, sent: 5, skipped: 0, adapter_calls: 5 });
    const bySubject = new Map(adapter.calls.map((message) => [message.subject, message.text]));
    expect(bySubject.get("好消息，「周末老城漫步」确认成行啦")).toContain(
      "发起人已经拍板，「周末老城漫步」正式成行！出发前记得再看一眼时间和地点，我们到时见。",
    );
    expect(bySubject.get("「周末老城漫步」已取消，不用去集合啦")).toContain(
      "抱歉通知你，发起人取消了「周末老城漫步」，这次不用去集合点啦。把周末留给下一场好玩的事吧。",
    );
    expect(bySubject.get("「周末老城漫步」这次没能成行")).toContain(
      "「周末老城漫步」到了出发时间还没确认成行，这次就不出发啦，下次再约。",
    );
    expect(bySubject.get("提醒：「周末老城漫步」快开始了，记得确认成行")).toContain(
      "你发起的「周末老城漫步」快到出发时间啦，同行的小伙伴还在等你的消息。",
    );
    expect(bySubject.get("提醒：「周末老城漫步」快开始了，记得确认成行")).toContain(
      "请抽空点开活动页确认成行；如果计划有变，也记得提前取消通知大家哦。",
    );
    expect(bySubject.get("关于「周末老城漫步」的成员变动通知")).toContain(
      "发起人已将你移出「周末老城漫步」，你当前无法再查看该活动群。如有疑问，可以直接在私聊里和发起人沟通。",
    );
  });

  it("retries retryable failures with exponential backoff and caps at six attempts", async () => {
    const catalog = await seedCatalog();
    const host = await createBearerUser("retry-host@example.com");
    const now = 1_800_000_000_000;
    const activityId = await insertActivity(host, catalog.locationId, {
      startsAt: now + 48 * 3600_000,
    });
    const eventId = await seedEvent({
      activityId,
      kind: "cancelled",
      occurredAt: now,
      recipient: host,
    });
    let current = now;
    const expectedDelays = [60_000, 120_000, 240_000, 480_000, 960_000];
    for (let attempt = 1; attempt <= 6; attempt += 1) {
      const adapter = fakeAdapter(() => ({ ok: false, retryable: true, code: "http_503" }));
      const summary = await deliverDueNoticeEmails(testEnv, current, adapter);
      expect(summary.claimed).toBe(1);
      expect(summary.failed).toBe(1);
      const row = await readEmailRow(eventId, host.userId);
      expect(row?.attempt_count).toBe(attempt);
      expect(row?.state).toBe("failed");
      expect(row?.last_error_code).toBe("http_503");
      expect(row?.lease_token).toBeNull();
      if (attempt < 6) {
        expect(row?.next_attempt_at).toBe(current + expectedDelays[attempt - 1]!);
        // Too early: not claimed.
        const early = await deliverDueNoticeEmails(testEnv, current + 1, fakeAdapter());
        expect(early.claimed).toBe(0);
        current += expectedDelays[attempt - 1]!;
      } else {
        expect(row?.next_attempt_at).toBe(Number.MAX_SAFE_INTEGER);
      }
    }
    const later = await deliverDueNoticeEmails(testEnv, current + 10 * 3600_000, fakeAdapter());
    expect(later.claimed).toBe(0);
  });

  it("treats non-retryable 4xx as permanent failure and skips unavailable recipients without calling the provider", async () => {
    const catalog = await seedCatalog();
    const host = await createBearerUser("perm-host@example.com");
    const unverified = await createBearerUser("unverified-host@example.com");
    const now = 1_800_000_000_000;
    const activityId = await insertActivity(host, catalog.locationId, {
      startsAt: now + 48 * 3600_000,
    });
    const permanentId = await seedEvent({
      activityId,
      kind: "member_removed",
      occurredAt: now,
      recipient: host,
    });
    await testEnv.DB.prepare("UPDATE users SET email_verified = 0 WHERE id = ?")
      .bind(unverified.userId)
      .run();
    const skippedId = await seedEvent({
      activityId,
      kind: "cancelled",
      occurredAt: now,
      recipient: unverified,
    });

    const adapter = fakeAdapter(() => ({ ok: false, retryable: false, code: "http_422" }));
    const summary = await deliverDueNoticeEmails(testEnv, now, adapter);
    expect(summary).toMatchObject({ claimed: 2, sent: 0, failed: 1, skipped: 1, adapter_calls: 1 });
    const permanent = await readEmailRow(permanentId, host.userId);
    expect(permanent).toMatchObject({
      state: "failed",
      attempt_count: 1,
      last_error_code: "http_422",
      next_attempt_at: Number.MAX_SAFE_INTEGER,
    });
    const skipped = await readEmailRow(skippedId, unverified.userId);
    expect(skipped?.state).toBe("skipped");
    expect(skipped?.last_error_code).toBe("recipient_unavailable");

    const later = await deliverDueNoticeEmails(testEnv, now + 3600_000, adapter);
    expect(later.claimed).toBe(0);
    expect(adapter.calls).toHaveLength(1);
  });

  it("skips stale reminders after claim and before provider send", async () => {
    const catalog = await seedCatalog();
    const host = await createBearerUser("stale-reminder@example.com");
    const now = 1_800_000_000_000;
    const startsAt = now + 3600_000;
    const activityId = await insertActivity(host, catalog.locationId, {
      startsAt,
      planRevision: 2,
    });
    const eventId = await seedEvent({
      activityId,
      kind: "host_confirm_reminder",
      occurredAt: now,
      facts: { plan_revision: 1, stage: "2h" },
      recipient: host,
    });
    const adapter = fakeAdapter();
    const summary = await deliverDueNoticeEmails(testEnv, now, adapter);
    expect(summary).toMatchObject({ claimed: 1, sent: 0, skipped: 1, adapter_calls: 0 });
    const row = await readEmailRow(eventId, host.userId);
    expect(row?.state).toBe("skipped");
    expect(row?.last_error_code).toBe("reminder_stale");
    expect(adapter.calls).toHaveLength(0);
  });

  it("reclaims an expired sending lease and completes only with the matching unexpired lease", async () => {
    const catalog = await seedCatalog();
    const host = await createBearerUser("lease-host@example.com");
    const now = 1_800_000_000_000;
    const activityId = await insertActivity(host, catalog.locationId, {
      startsAt: now + 48 * 3600_000,
    });
    const eventId = await seedEvent({
      activityId,
      kind: "confirmed",
      occurredAt: now - 600_000,
      recipient: host,
      email: {
        state: "sending",
        attemptCount: 1,
        leaseToken: "expired-token",
        leaseUntil: now - 1000,
      },
    });
    // Unexpired lease is not claimable.
    const otherId = await seedEvent({
      activityId,
      kind: "cancelled",
      occurredAt: now - 600_000,
      recipient: await createBearerUser("lease-other@example.com"),
      email: {
        state: "sending",
        attemptCount: 1,
        leaseToken: "live-token",
        leaseUntil: now + 60_000,
      },
    });
    const adapter = fakeAdapter();
    const summary = await deliverDueNoticeEmails(testEnv, now, adapter);
    expect(summary).toMatchObject({ claimed: 1, sent: 1, adapter_calls: 1 });
    const reclaimed = await readEmailRow(eventId, host.userId);
    expect(reclaimed).toMatchObject({
      state: "sent",
      attempt_count: 2,
      sent_at: now,
      lease_token: null,
    });
    const live = await readEmailRow(
      otherId,
      (await testEnv.DB.prepare("SELECT user_id FROM activity_notice WHERE event_id = ?")
        .bind(otherId)
        .first<{ user_id: string }>())!.user_id,
    );
    expect(live?.state).toBe("sending");
    expect(live?.lease_token).toBe("live-token");
  });

  it("claims each due row once across concurrent sweeps", async () => {
    const catalog = await seedCatalog();
    const host = await createBearerUser("concurrent-host@example.com");
    const now = 1_800_000_000_000;
    const activityId = await insertActivity(host, catalog.locationId, {
      startsAt: now + 48 * 3600_000,
    });
    const eventId = await seedEvent({
      activityId,
      kind: "confirmed",
      occurredAt: now,
      recipient: host,
    });
    const adapterA = fakeAdapter();
    const adapterB = fakeAdapter();
    const [a, b] = await Promise.all([
      deliverDueNoticeEmails(testEnv, now, adapterA),
      deliverDueNoticeEmails(testEnv, now, adapterB),
    ]);
    expect(a.claimed + b.claimed).toBe(1);
    expect(adapterA.calls.length + adapterB.calls.length).toBe(1);
    expect((await readEmailRow(eventId, host.userId))?.state).toBe("sent");
  });

  it("isolates cron stages so an unformed-generation failure does not block delivery", async () => {
    const catalog = await seedCatalog();
    const host = await createBearerUser("isolation-host@example.com");
    const base = 1_800_000_000_000;
    const dueActivityId = await insertActivity(host, catalog.locationId, {
      startsAt: base - 1000,
      endsAt: base + 1000,
    });
    const futureActivityId = await insertActivity(host, catalog.locationId, {
      startsAt: base + 48 * 3600_000,
    });
    const pendingEventId = await seedEvent({
      activityId: futureActivityId,
      kind: "confirmed",
      occurredAt: base,
      recipient: host,
    });
    await testEnv.DB.prepare(
      `CREATE TRIGGER fail_unformed BEFORE INSERT ON activity_notice_event
       WHEN NEW.kind = 'unformed' BEGIN SELECT RAISE(ABORT, 'boom'); END`,
    ).run();
    try {
      const adapter = fakeAdapter();
      const summary = await runCron(testEnv, base, adapter);
      expect(summary.errors).toContain("unformed_failed");
      expect(summary.delivery?.sent).toBe(1);
      expect(adapter.calls).toHaveLength(1);
      expect((await readEmailRow(pendingEventId, host.userId))?.state).toBe("sent");
      const unformedCount = await testEnv.DB.prepare(
        "SELECT COUNT(*) AS n FROM activity_notice_event WHERE activity_id = ? AND kind = 'unformed'",
      )
        .bind(dueActivityId)
        .first<{ n: number }>();
      expect(unformedCount?.n).toBe(0);
    } finally {
      await testEnv.DB.prepare("DROP TRIGGER IF EXISTS fail_unformed").run();
    }
  });
});
