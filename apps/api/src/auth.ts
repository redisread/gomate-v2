import { oauthProvider } from "@better-auth/oauth-provider";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { drizzle } from "drizzle-orm/d1";
import { authSchema } from "./db/auth-schema";
import type { Env } from "./env";
import { sendIdentityEmail, type MailAdapter } from "./mail";

const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;
const SESSION_UPDATE_AGE_SECONDS = 60 * 60 * 24;

/** Shared native client (desktop + mobile); seeded by `oauth:seed-client`. */
export const NATIVE_OAUTH_CLIENT_ID = "gomate-native";
/** OAuth opaque token lifetimes; also used by the native in-app sign-in routes. */
export const OAUTH_ACCESS_TOKEN_TTL_SECONDS = 3600;
export const OAUTH_REFRESH_TOKEN_TTL_SECONDS = 60 * 60 * 24 * 30;

/**
 * Better Auth instance backed by D1.
 *
 * baseURL is the application origin (gomate-web) and basePath is /v1/auth, so
 * every cookie, redirect and OAuth metadata URL is same-origin with the Web
 * entry. The public API entry never mounts these routes (contract §0.1/§8).
 */
export function createAuth(env: Env, mailAdapter?: MailAdapter | null) {
  const appOrigin = new URL(env.APP_URL).origin;
  const secure = appOrigin.startsWith("https://");
  const db = drizzle(env.DB, { schema: authSchema });

  return betterAuth({
    appName: "GoMate",
    baseURL: appOrigin,
    basePath: "/v1/auth",
    secret: env.BETTER_AUTH_SECRET,
    logger: { disabled: true },
    database: drizzleAdapter(db as never, {
      provider: "sqlite",
      schema: authSchema,
    }),
    account: {
      additionalFields: {
        issuer: { type: "string", required: true, input: false, returned: false },
      },
    },
    emailAndPassword: {
      enabled: true,
      autoSignIn: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
      requireEmailVerification: false,
      sendResetPassword: async ({ user, token }) => {
        await sendIdentityEmail(
          env,
          { kind: "reset_password", to: user.email, token },
          mailAdapter,
        );
      },
    },
    emailVerification: {
      sendOnSignUp: false,
      sendOnSignIn: false,
      autoSignInAfterVerification: false,
      expiresIn: 60 * 60,
      sendVerificationEmail: async ({ user, token }) => {
        await sendIdentityEmail(env, { kind: "verify_email", to: user.email, token }, mailAdapter);
      },
    },
    user: {
      additionalFields: {
        nickname: { type: "string", required: false, input: false },
        bio: { type: "string", required: false, input: false },
        gender: { type: "string", required: false, input: false },
        birthday: { type: "date", required: false, input: false },
        role: { type: "string", required: false, defaultValue: "user", input: false },
        status: { type: "string", required: false, defaultValue: "active", input: false },
      },
    },
    session: {
      expiresIn: SESSION_TTL_SECONDS,
      updateAge: SESSION_UPDATE_AGE_SECONDS,
      storeSessionInDatabase: true,
    },
    rateLimit: {
      enabled: true,
      window: 60,
      max: 100,
      // Account routes listed below are throttled in D1 (src/throttle.ts) so
      // limits hold across isolates; disable the per-isolate memory counter
      // for them to keep a single authority. Other routes keep the global
      // in-memory limit as a best-effort fallback.
      customRules: {
        "/sign-in/email": false,
        "/sign-up/email": false,
        "/send-verification-email": false,
        "/request-password-reset": false,
        "/get-session": false,
        "/sign-out": false,
      },
    },
    advanced: {
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
      defaultCookieAttributes: {
        httpOnly: true,
        sameSite: "lax",
        secure,
        path: "/",
      },
    },
    trustedOrigins: [appOrigin],
    databaseHooks: {
      account: {
        create: {
          before: async (account) => {
            const issuer = account.providerId === "credential" ? "local:credential" : null;
            if (!issuer) throw new Error("Unsupported account provider");
            return { data: { ...account, issuer } };
          },
        },
      },
      session: {
        create: {
          before: async (session) => {
            const row = await env.DB.prepare(
              "SELECT status FROM users WHERE id = ? AND deleted_at IS NULL",
            )
              .bind(session.userId)
              .first<{ status: string }>();
            return row?.status === "active";
          },
        },
      },
    },
    plugins: [
      oauthProvider({
        loginPage: "/login",
        consentPage: "/consent",
        scopes: ["profile", "email", "offline_access"],
        accessTokenExpiresIn: OAUTH_ACCESS_TOKEN_TTL_SECONDS,
        refreshTokenExpiresIn: OAUTH_REFRESH_TOKEN_TTL_SECONDS,
        refreshTokenReuseInterval: 0,
        codeExpiresIn: 600,
        allowDynamicClientRegistration: false,
        allowUnauthenticatedClientRegistration: false,
        // Opaque access tokens only (contract §8): no JWT plugin, no id_token.
        disableJwtPlugin: true,
      }),
    ],
  });
}

export interface SessionUser {
  id: string;
  name: string;
  nickname: string | null;
  email: string;
  emailVerified: boolean;
  image: string | null;
  bio: string | null;
  gender: string | null;
  role: "user" | "admin";
  status: "active" | "suspended" | "banned" | "deleted";
  /** Parsed `users.extra` JSON object (`{}` when missing or unreadable). */
  extra: Record<string, unknown>;
  createdAt: number;
}

/** Parses the `users.extra` JSON TEXT column defensively; non-objects become `{}`. */
function parseExtraColumn(value: unknown): Record<string, unknown> {
  let parsed: unknown = value;
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value) as unknown;
    } catch {
      return {};
    }
  }
  return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : {};
}

export interface AuthLookupResult {
  user: SessionUser | null;
  /** Why the credential was rejected, if it was. */
  reason?: "unauthenticated" | "account_inactive";
}

/**
 * Opaque access token verification against D1 (contract §8).
 * The plugin stores base64url(SHA-256(token)); every private request re-reads
 * the token row, session row, client enabled flag and user status.
 */
export async function verifyOpaqueAccessToken(env: Env, token: string): Promise<AuthLookupResult> {
  if (!token) return { user: null, reason: "unauthenticated" };
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  const hash = base64Url(new Uint8Array(digest));
  const now = Date.now();
  const row = await env.DB.prepare(
    `SELECT u.id, u.name, u.nickname, u.email, u.email_verified, u.image, u.bio, u.gender, u.role, u.status, u.extra, u.created_at,
            t.expires_at AS token_expires_at, t.revoked AS token_revoked,
            c.disabled AS client_disabled,
            s.id AS session_id, s.expires_at AS session_expires_at
       FROM oauth_access_token t
       JOIN oauth_client c ON c.client_id = t.client_id
       LEFT JOIN sessions s ON s.id = t.session_id
       JOIN users u ON u.id = t.user_id
      WHERE t.token = ?`,
  )
    .bind(hash)
    .first<{
      id: string;
      name: string;
      nickname: string | null;
      email: string;
      email_verified: number;
      image: string | null;
      bio: string | null;
      gender: string | null;
      role: string;
      status: string;
      extra: unknown;
      created_at: number;
      token_expires_at: number | null;
      token_revoked: number | null;
      client_disabled: number;
      session_id: string | null;
      session_expires_at: number | null;
    }>();
  if (!row) return { user: null, reason: "unauthenticated" };
  if (row.token_revoked != null || row.token_expires_at == null || row.token_expires_at <= now) {
    return { user: null, reason: "unauthenticated" };
  }
  if (row.client_disabled) return { user: null, reason: "unauthenticated" };
  if (row.session_id == null || row.session_expires_at == null || row.session_expires_at <= now) {
    return { user: null, reason: "unauthenticated" };
  }
  if (row.status !== "active") return { user: null, reason: "account_inactive" };
  return {
    user: {
      id: row.id,
      name: row.name,
      nickname: row.nickname,
      email: row.email,
      emailVerified: row.email_verified === 1,
      image: row.image,
      bio: row.bio,
      gender: row.gender,
      role: row.role === "admin" ? "admin" : "user",
      status: row.status as SessionUser["status"],
      extra: parseExtraColumn(row.extra),
      createdAt: row.created_at,
    },
  };
}

/** Reads a session user from the current D1 user row by id (cookie sessions). */
export async function loadSessionUser(env: Env, userId: string): Promise<AuthLookupResult> {
  const row = await env.DB.prepare(
    `SELECT id, name, nickname, email, email_verified, image, bio, gender, role, status, extra, created_at, deleted_at
       FROM users WHERE id = ?`,
  )
    .bind(userId)
    .first<{
      id: string;
      name: string;
      nickname: string | null;
      email: string;
      email_verified: number;
      image: string | null;
      bio: string | null;
      gender: string | null;
      role: string;
      status: string;
      extra: unknown;
      created_at: number;
      deleted_at: number | null;
    }>();
  if (!row || row.deleted_at != null) return { user: null, reason: "unauthenticated" };
  if (row.status !== "active") return { user: null, reason: "account_inactive" };
  return {
    user: {
      id: row.id,
      name: row.name,
      nickname: row.nickname,
      email: row.email,
      emailVerified: row.email_verified === 1,
      image: row.image,
      bio: row.bio,
      gender: row.gender,
      role: row.role === "admin" ? "admin" : "user",
      status: row.status as SessionUser["status"],
      extra: parseExtraColumn(row.extra),
      createdAt: row.created_at,
    },
  };
}

export function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
