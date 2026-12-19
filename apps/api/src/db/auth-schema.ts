import { sql } from "drizzle-orm";
import {
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

/**
 * Drizzle mapping for Better Auth 1.7.31 core + @better-auth/oauth-provider
 * models onto the GoMate database model (plural snake_case tables, snake_case
 * columns). Domain tables live in migrations/0001_initial_schema.sql and are
 * queried through D1 directly; only auth-owned tables are mapped here.
 */

const nowMs = sql`(unixepoch() * 1000)`;
const timestamp = (name: string) => integer(name, { mode: "timestamp_ms" });
const boolean = (name: string) => integer(name, { mode: "boolean" });
const jsonArray = (name: string) => text(name, { mode: "json" }).$type<string[]>();
const jsonObject = (name: string) => text(name, { mode: "json" }).$type<Record<string, unknown>>();

export const users = sqliteTable(
  "users",
  {
    id: text("id").notNull().primaryKey(),
    name: text("name").notNull(),
    nickname: text("nickname"),
    email: text("email").notNull(),
    emailVerified: boolean("email_verified").notNull().default(false),
    image: text("image"),
    bio: text("bio"),
    gender: text("gender"),
    birthday: timestamp("birthday"),
    role: text("role").notNull().default("user"),
    status: text("status").notNull().default("active"),
    extra: jsonObject("extra").notNull().default(sql`'{}'`),
    createdAt: timestamp("created_at").notNull().default(nowMs),
    updatedAt: timestamp("updated_at").notNull().default(nowMs),
    deletedAt: timestamp("deleted_at"),
  },
  (table) => [
    uniqueIndex("users_email_unique").on(table.email),
    index("users_status_created_idx").on(table.status, table.createdAt, table.id),
  ],
);

export const accounts = sqliteTable(
  "accounts",
  {
    id: text("id").notNull().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    issuer: text("issuer").notNull(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    scope: text("scope"),
    password: text("password"),
    accessTokenExpiresAt: timestamp("access_token_expires_at"),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
    expiresAt: timestamp("expires_at"),
    createdAt: timestamp("created_at").notNull().default(nowMs),
    updatedAt: timestamp("updated_at").notNull().default(nowMs),
  },
  (table) => [
    uniqueIndex("accounts_issuer_account_unique").on(table.issuer, table.accountId),
    index("accounts_user_idx").on(table.userId),
  ],
);

export const sessions = sqliteTable(
  "sessions",
  {
    id: text("id").notNull().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    token: text("token").notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at").notNull().default(nowMs),
    updatedAt: timestamp("updated_at").notNull().default(nowMs),
  },
  (table) => [
    uniqueIndex("sessions_token_unique").on(table.token),
    index("sessions_user_idx").on(table.userId),
    index("sessions_expires_idx").on(table.expiresAt),
  ],
);

export const verifications = sqliteTable(
  "verifications",
  {
    id: text("id").notNull().primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    createdAt: timestamp("created_at").notNull().default(nowMs),
    updatedAt: timestamp("updated_at").notNull().default(nowMs),
  },
  (table) => [
    uniqueIndex("verifications_identifier_unique").on(table.identifier),
    index("verifications_expires_idx").on(table.expiresAt),
  ],
);

export const oauthClients = sqliteTable(
  "oauth_client",
  {
    id: text("id").notNull().primaryKey(),
    clientId: text("client_id").notNull(),
    clientSecret: text("client_secret"),
    clientDiscoveryId: text("client_discovery_id"),
    disabled: boolean("disabled").notNull().default(false),
    skipConsent: boolean("skip_consent"),
    enableEndSession: boolean("enable_end_session"),
    subjectType: text("subject_type"),
    scopes: jsonArray("scopes"),
    clientCredentialsScopes: jsonArray("client_credentials_scopes").notNull().default(sql`'[]'`),
    userId: text("user_id").references(() => users.id),
    createdAt: timestamp("created_at"),
    updatedAt: timestamp("updated_at"),
    name: text("name"),
    uri: text("uri"),
    icon: text("icon"),
    contacts: jsonArray("contacts"),
    tos: text("tos"),
    policy: text("policy"),
    softwareId: text("software_id"),
    softwareVersion: text("software_version"),
    softwareStatement: text("software_statement"),
    redirectUris: jsonArray("redirect_uris").notNull(),
    postLogoutRedirectUris: jsonArray("post_logout_redirect_uris"),
    backchannelLogoutUri: text("backchannel_logout_uri"),
    backchannelLogoutSessionRequired: boolean("backchannel_logout_session_required"),
    tokenEndpointAuthMethod: text("token_endpoint_auth_method"),
    applicationType: text("application_type"),
    jwks: text("jwks"),
    jwksUri: text("jwks_uri"),
    grantTypes: jsonArray("grant_types"),
    responseTypes: jsonArray("response_types"),
    requirePKCE: boolean("require_pkce"),
    dpopBoundAccessTokens: boolean("dpop_bound_access_tokens").notNull().default(false),
    referenceId: text("reference_id"),
    metadata: jsonObject("metadata"),
  },
  (table) => [
    uniqueIndex("oauth_client_client_id_unique").on(table.clientId),
    index("oauth_client_user_idx").on(table.userId),
  ],
);

export const oauthResources = sqliteTable(
  "oauth_resource",
  {
    id: text("id").notNull().primaryKey(),
    identifier: text("identifier").notNull(),
    name: text("name").notNull(),
    accessTokenTtl: integer("access_token_ttl"),
    refreshTokenTtl: integer("refresh_token_ttl"),
    signingAlgorithm: text("signing_algorithm"),
    signingKeyId: text("signing_key_id"),
    allowedScopes: jsonArray("allowed_scopes"),
    customClaims: jsonObject("custom_claims"),
    dpopBoundAccessTokensRequired: boolean("dpop_bound_access_tokens_required").notNull().default(false),
    disabled: boolean("disabled").notNull().default(false),
    createdAt: timestamp("created_at"),
    updatedAt: timestamp("updated_at"),
    policyVersion: integer("policy_version").notNull().default(1),
    metadata: jsonObject("metadata"),
  },
  (table) => [uniqueIndex("oauth_resource_identifier_unique").on(table.identifier)],
);

export const oauthClientResources = sqliteTable(
  "oauth_client_resource",
  {
    id: text("id").notNull().primaryKey(),
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClients.clientId, { onDelete: "cascade" }),
    resourceId: text("resource_id")
      .notNull()
      .references(() => oauthResources.identifier, { onDelete: "cascade" }),
    metadata: jsonObject("metadata"),
    createdAt: timestamp("created_at"),
  },
  (table) => [
    uniqueIndex("oauth_client_resource_client_resource_unique").on(table.clientId, table.resourceId),
    index("oauth_client_resource_client_idx").on(table.clientId),
    index("oauth_client_resource_resource_idx").on(table.resourceId),
  ],
);

export const oauthRefreshTokens = sqliteTable(
  "oauth_refresh_token",
  {
    id: text("id").notNull().primaryKey(),
    token: text("token"),
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClients.clientId),
    sessionId: text("session_id").references(() => sessions.id, { onDelete: "set null" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    referenceId: text("reference_id"),
    authorizationCodeId: text("authorization_code_id"),
    resources: jsonArray("resources"),
    requestedUserInfoClaims: jsonArray("requested_user_info_claims"),
    expiresAt: timestamp("expires_at"),
    createdAt: timestamp("created_at"),
    revoked: timestamp("revoked"),
    rotatedAt: timestamp("rotated_at"),
    rotationReplayResponse: text("rotation_replay_response"),
    rotationReplayExpiresAt: timestamp("rotation_replay_expires_at"),
    authTime: timestamp("auth_time"),
    confirmation: jsonObject("confirmation"),
    scopes: jsonArray("scopes").notNull(),
  },
  (table) => [
    uniqueIndex("oauth_refresh_token_token_unique").on(table.token),
    index("oauth_refresh_token_user_idx").on(table.userId),
    index("oauth_refresh_token_client_idx").on(table.clientId),
  ],
);

export const oauthAccessTokens = sqliteTable(
  "oauth_access_token",
  {
    id: text("id").notNull().primaryKey(),
    token: text("token"),
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClients.clientId),
    sessionId: text("session_id").references(() => sessions.id, { onDelete: "set null" }),
    userId: text("user_id").references(() => users.id),
    referenceId: text("reference_id"),
    authorizationCodeId: text("authorization_code_id"),
    resources: jsonArray("resources"),
    requestedUserInfoClaims: jsonArray("requested_user_info_claims"),
    refreshId: text("refresh_id").references(() => oauthRefreshTokens.id),
    expiresAt: timestamp("expires_at"),
    createdAt: timestamp("created_at"),
    revoked: timestamp("revoked"),
    confirmation: jsonObject("confirmation"),
    scopes: jsonArray("scopes").notNull(),
  },
  (table) => [
    uniqueIndex("oauth_access_token_token_unique").on(table.token),
    index("oauth_access_token_user_idx").on(table.userId),
    index("oauth_access_token_session_idx").on(table.sessionId),
    index("oauth_access_token_refresh_idx").on(table.refreshId),
  ],
);

export const oauthConsents = sqliteTable(
  "oauth_consent",
  {
    id: text("id").notNull().primaryKey(),
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClients.clientId),
    userId: text("user_id").references(() => users.id),
    referenceId: text("reference_id"),
    resources: jsonArray("resources"),
    requestedUserInfoClaims: jsonArray("requested_user_info_claims"),
    scopes: jsonArray("scopes").notNull(),
    createdAt: timestamp("created_at"),
    updatedAt: timestamp("updated_at"),
  },
  (table) => [
    index("oauth_consent_user_idx").on(table.userId),
    index("oauth_consent_client_idx").on(table.clientId),
  ],
);

export const oauthClientAssertions = sqliteTable("oauth_client_assertion", {
  id: text("id").notNull().primaryKey(),
  expiresAt: timestamp("expires_at").notNull(),
});

export const authSchema = {
  user: users,
  session: sessions,
  account: accounts,
  verification: verifications,
  oauthClient: oauthClients,
  oauthResource: oauthResources,
  oauthClientResource: oauthClientResources,
  oauthRefreshToken: oauthRefreshTokens,
  oauthAccessToken: oauthAccessTokens,
  oauthConsent: oauthConsents,
  oauthClientAssertion: oauthClientAssertions,
};

export type AuthSchema = typeof authSchema;
