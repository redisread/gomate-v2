import type { Env } from "./env";
import type { MailAdapter } from "./mail";
import {
  deliverDueNoticeEmails,
  generateHostConfirmReminders,
  generateUnformedNotices,
  type EmailDeliverySummary,
} from "./modules/notices";

export interface CronSummary {
  unformed: number;
  reminders: number;
  reminderCleaned: number;
  delivery: EmailDeliverySummary | null;
  errors: string[];
}

/**
 * Idempotent notice/email sweep. Each stage is isolated: an exception in one
 * stage is recorded as a stable short code and later stages still run.
 */
export async function runCron(
  env: Env,
  now: number = Date.now(),
  adapter?: MailAdapter | null,
): Promise<CronSummary> {
  const summary: CronSummary = {
    unformed: 0,
    reminders: 0,
    reminderCleaned: 0,
    delivery: null,
    errors: [],
  };

  try {
    summary.unformed = await generateUnformedNotices(env, now);
  } catch {
    summary.errors.push("unformed_failed");
    console.error("cron_stage_failed unformed_failed");
  }

  try {
    const reminders = await generateHostConfirmReminders(env, now);
    summary.reminders = reminders.generated;
    summary.reminderCleaned = reminders.cleaned;
  } catch {
    summary.errors.push("reminders_failed");
    console.error("cron_stage_failed reminders_failed");
  }

  try {
    summary.delivery = await deliverDueNoticeEmails(env, now, adapter);
  } catch {
    summary.errors.push("delivery_failed");
    console.error("cron_stage_failed delivery_failed");
  }

  return summary;
}
