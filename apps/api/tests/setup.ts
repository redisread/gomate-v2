/// <reference types="@cloudflare/vitest-plugin/types" />
import { applyD1Migrations, env } from "cloudflare:test";
import type { D1Migration } from "@cloudflare/vitest-plugin";
import { beforeEach } from "vitest";

const testEnv = env as unknown as { DB: D1Database; TEST_MIGRATIONS: D1Migration[] };

await applyD1Migrations(testEnv.DB, testEnv.TEST_MIGRATIONS);

// Child tables first; deferred FK checks let the whole batch run atomically.
const TABLES = [
  "request_throttle",
  "activity_notice_email",
  "activity_notice",
  "activity_notice_event",
  "message_report",
  "conversation_read",
  "message",
  "conversation",
  "activity_publish_request",
  "activity_member",
  "activity_tag",
  "activity",
  "location_tag",
  "tag",
  "location",
  "region",
  "user_block",
  "oauth_client_assertion",
  "oauth_consent",
  "oauth_access_token",
  "oauth_refresh_token",
  "oauth_client_resource",
  "oauth_resource",
  "oauth_client",
  "verifications",
  "sessions",
  "accounts",
  "users",
];

beforeEach(async () => {
  const db = testEnv.DB;
  await db.batch([
    db.prepare("PRAGMA defer_foreign_keys = ON"),
    ...TABLES.map((table) => db.prepare(`DELETE FROM ${table}`)),
  ]);
});
