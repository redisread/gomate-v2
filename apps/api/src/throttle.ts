import type { Env } from "./env";

/**
 * Cross-isolate request throttle backed by the D1 `request_throttle` table.
 *
 * Workers isolates do not share memory, so any limit that must hold across
 * requests lives in D1 and is incremented atomically with
 * `INSERT ... ON CONFLICT DO UPDATE ... RETURNING` inside one batch (one
 * statement per identifier scope). Bucket keys are SHA-256 hashes of
 * `action\0scope\0identifier`; raw IPs, emails and user ids never reach D1.
 */

export type ThrottleScope = "ip" | "email" | "sender" | "user";

export interface ThrottlePolicy {
  /** Stable action name, part of every bucket key. */
  action: string;
  /** Fixed window length in seconds, starting at the first counted request. */
  windowSeconds: number;
  /** Maximum counted requests per window for each identifier scope. */
  limits: Partial<Record<ThrottleScope, number>>;
}

export const THROTTLE_POLICIES = {
  authSignIn: {
    action: "auth.sign_in",
    windowSeconds: 60,
    limits: { ip: 5, email: 5 },
  },
  authSignUp: {
    action: "auth.sign_up",
    windowSeconds: 60,
    limits: { ip: 3, email: 3 },
  },
  authSendVerification: {
    action: "auth.send_verification",
    windowSeconds: 60,
    limits: { ip: 5, email: 5 },
  },
  authPasswordReset: {
    action: "auth.password_reset",
    windowSeconds: 60,
    limits: { ip: 3, email: 3 },
  },
  /** Contract §5: stranger first-contact (`ask-host`) per sender, 5 / 10 min. */
  askHost: {
    action: "ask_host",
    windowSeconds: 600,
    limits: { sender: 5 },
  },
  /** Avatar uploads per user, 10 / hour (deletes are not counted). */
  avatarUpload: {
    action: "avatar.upload",
    windowSeconds: 3600,
    limits: { user: 10 },
  },
  /**
   * Random (generated Doodles) avatar saves per user, 60 / hour. Only
   * successful saves are counted: invalid bodies fail validation before the
   * bucket is touched, and previewing seeds ("换一个") never reaches the API.
   */
  avatarGenerate: {
    action: "avatar.generate",
    windowSeconds: 3600,
    limits: { user: 60 },
  },
} as const satisfies Record<string, ThrottlePolicy>;

export interface ThrottleResult {
  allowed: boolean;
  /** Whole seconds until the blocking window resets (0 when allowed). */
  retryAfterSeconds: number;
}

/** Rows untouched for a day cannot belong to any active window. */
const RETENTION_MS = 24 * 60 * 60 * 1000;

const UPSERT_SQL = `INSERT INTO request_throttle (bucket, count, window_start, updated_at)
VALUES (?1, 1, ?2, ?2)
ON CONFLICT(bucket) DO UPDATE SET
  count = CASE WHEN request_throttle.window_start <= ?3 THEN 1 ELSE request_throttle.count + 1 END,
  window_start = CASE WHEN request_throttle.window_start <= ?3 THEN ?2 ELSE request_throttle.window_start END,
  updated_at = ?2
RETURNING bucket, count, window_start`;

function normalizeIdentifier(scope: ThrottleScope, value: string): string {
  const trimmed = value.trim();
  return scope === "email" ? trimmed.toLowerCase() : trimmed;
}

export async function throttleBucket(
  action: string,
  scope: ThrottleScope,
  value: string,
): Promise<string> {
  const input = `${action}\u0000${scope}\u0000${normalizeIdentifier(scope, value)}`;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  let binary = "";
  for (const byte of new Uint8Array(digest)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * Counts one request against every configured scope of `policy`.
 *
 * Identifiers that are missing or blank are skipped, so callers can always
 * pass what they have (for example no email on a malformed sign-in body).
 * Returns `allowed: false` when any scope exceeds its limit, with the longest
 * remaining window as `retryAfterSeconds`.
 */
export async function consumeThrottle(
  env: Pick<Env, "DB">,
  policy: ThrottlePolicy,
  identifiers: Partial<Record<ThrottleScope, string | null | undefined>>,
  now: number = Date.now(),
): Promise<ThrottleResult> {
  const windowMs = policy.windowSeconds * 1000;
  const buckets: Array<{ bucket: string; limit: number }> = [];
  for (const scope of Object.keys(policy.limits) as ThrottleScope[]) {
    const limit = policy.limits[scope];
    const value = identifiers[scope];
    if (!limit || value == null || value.trim() === "") continue;
    buckets.push({ bucket: await throttleBucket(policy.action, scope, value), limit });
  }
  if (buckets.length === 0) return { allowed: true, retryAfterSeconds: 0 };

  const windowCutoff = now - windowMs;
  const statements = [
    env.DB.prepare("DELETE FROM request_throttle WHERE updated_at < ?").bind(now - RETENTION_MS),
    ...buckets.map(({ bucket }) => env.DB.prepare(UPSERT_SQL).bind(bucket, now, windowCutoff)),
  ];
  const results = await env.DB.batch(statements);

  let allowed = true;
  let retryAfterSeconds = 0;
  for (let index = 0; index < buckets.length; index += 1) {
    const current = buckets[index]!;
    const row = results[index + 1]?.results?.[0] as
      | { count: number; window_start: number }
      | undefined;
    if (!row || row.count <= current.limit) continue;
    allowed = false;
    const remainingMs = row.window_start + windowMs - now;
    retryAfterSeconds = Math.max(retryAfterSeconds, Math.ceil(remainingMs / 1000));
  }
  return { allowed, retryAfterSeconds: allowed ? 0 : Math.max(1, retryAfterSeconds) };
}
