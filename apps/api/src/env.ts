export interface Env {
  /** Authoritative D1 database (gomate-v2-db / gomate-v2-db-preview). */
  DB: D1Database;
  /** Public media bucket; unused by the Phase 0 routes. */
  MEDIA?: R2Bucket;
  /** Stale-tolerant public config; never used for auth decisions. */
  CONFIG?: KVNamespace;
  /** Application origin (gomate-web). Better Auth baseURL and cookie/CORS origin. */
  APP_URL: string;
  /** Better Auth secret; supplied as a Worker secret, never committed. */
  BETTER_AUTH_SECRET: string;
  /** Deployment label: production | preview | test. */
  ENVIRONMENT?: string;
  RELEASE_VERSION?: string;
  RELEASE_COMMIT?: string;
  /** Resend API key; optional so local/test/identity flows degrade cleanly. */
  RESEND_API_KEY?: string;
  /** Envelope sender; defaults to GoMate <no-reply@gomate.live>. */
  MAIL_FROM?: string;
  /** Comma-separated host-confirm reminder hours (default "24,2"). */
  CONFIRM_REMINDER_STAGES?: string;
}

export interface AppVariables {
  requestId: string;
  /** Populated by auth middleware for private routes. */
  userId: string | null;
  sessionId: string | null;
  actor: import("./auth").SessionUser | null;
}
