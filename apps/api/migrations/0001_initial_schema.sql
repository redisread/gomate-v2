-- GoMate v2 Phase 1 schema.
-- Source of truth: docs/database-model (gomate-database-model.md) + Better Auth 1.7.31
-- (@better-auth/oauth-provider increments). All timestamps are UTC Unix milliseconds.

-- ---------------------------------------------------------------------------
-- 1. Better Auth core tables (users / accounts / sessions / verifications)
-- ---------------------------------------------------------------------------

CREATE TABLE users (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  nickname TEXT,
  email TEXT NOT NULL,
  email_verified INTEGER NOT NULL DEFAULT 0 CHECK (email_verified IN (0, 1)),
  image TEXT,
  bio TEXT,
  gender TEXT CHECK (gender IS NULL OR gender IN ('male', 'female', 'other')),
  birthday INTEGER,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'banned', 'deleted')),
  extra TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(extra) AND json_type(extra) = 'object'),
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  deleted_at INTEGER
);

CREATE UNIQUE INDEX users_email_unique ON users (email);
CREATE INDEX users_status_created_idx ON users (status, created_at, id);

CREATE TABLE accounts (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  issuer TEXT NOT NULL,
  account_id TEXT NOT NULL,
  provider_id TEXT NOT NULL,
  access_token TEXT,
  refresh_token TEXT,
  id_token TEXT,
  scope TEXT,
  password TEXT,
  access_token_expires_at INTEGER,
  refresh_token_expires_at INTEGER,
  expires_at INTEGER,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);

CREATE UNIQUE INDEX accounts_issuer_account_unique ON accounts (issuer, account_id);
CREATE INDEX accounts_user_idx ON accounts (user_id);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  token TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  ip_address TEXT,
  user_agent TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);

CREATE UNIQUE INDEX sessions_token_unique ON sessions (token);
CREATE INDEX sessions_user_idx ON sessions (user_id);
CREATE INDEX sessions_expires_idx ON sessions (expires_at);

CREATE TABLE verifications (
  id TEXT PRIMARY KEY NOT NULL,
  identifier TEXT NOT NULL,
  value TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);

CREATE UNIQUE INDEX verifications_identifier_unique ON verifications (identifier);
CREATE INDEX verifications_expires_idx ON verifications (expires_at);

-- ---------------------------------------------------------------------------
-- 2. Better Auth OAuth provider incremental tables (7 tables, additive only)
-- ---------------------------------------------------------------------------

CREATE TABLE oauth_client (
  id TEXT PRIMARY KEY NOT NULL,
  client_id TEXT NOT NULL,
  client_secret TEXT,
  client_discovery_id TEXT,
  disabled INTEGER NOT NULL DEFAULT 0 CHECK (disabled IN (0, 1)),
  skip_consent INTEGER CHECK (skip_consent IS NULL OR skip_consent IN (0, 1)),
  enable_end_session INTEGER CHECK (enable_end_session IS NULL OR enable_end_session IN (0, 1)),
  subject_type TEXT,
  scopes TEXT,
  client_credentials_scopes TEXT NOT NULL DEFAULT '[]',
  user_id TEXT REFERENCES users (id),
  created_at INTEGER,
  updated_at INTEGER,
  name TEXT,
  uri TEXT,
  icon TEXT,
  contacts TEXT,
  tos TEXT,
  policy TEXT,
  software_id TEXT,
  software_version TEXT,
  software_statement TEXT,
  redirect_uris TEXT NOT NULL,
  post_logout_redirect_uris TEXT,
  backchannel_logout_uri TEXT,
  backchannel_logout_session_required INTEGER CHECK (backchannel_logout_session_required IS NULL OR backchannel_logout_session_required IN (0, 1)),
  token_endpoint_auth_method TEXT,
  application_type TEXT,
  jwks TEXT,
  jwks_uri TEXT,
  grant_types TEXT,
  response_types TEXT,
  require_pkce INTEGER CHECK (require_pkce IS NULL OR require_pkce IN (0, 1)),
  dpop_bound_access_tokens INTEGER NOT NULL DEFAULT 0 CHECK (dpop_bound_access_tokens IN (0, 1)),
  reference_id TEXT,
  metadata TEXT
);

CREATE UNIQUE INDEX oauth_client_client_id_unique ON oauth_client (client_id);
CREATE INDEX oauth_client_user_idx ON oauth_client (user_id);

CREATE TABLE oauth_resource (
  id TEXT PRIMARY KEY NOT NULL,
  identifier TEXT NOT NULL,
  name TEXT NOT NULL,
  access_token_ttl INTEGER,
  refresh_token_ttl INTEGER,
  signing_algorithm TEXT,
  signing_key_id TEXT,
  allowed_scopes TEXT,
  custom_claims TEXT,
  dpop_bound_access_tokens_required INTEGER NOT NULL DEFAULT 0 CHECK (dpop_bound_access_tokens_required IN (0, 1)),
  disabled INTEGER NOT NULL DEFAULT 0 CHECK (disabled IN (0, 1)),
  created_at INTEGER,
  updated_at INTEGER,
  policy_version INTEGER NOT NULL DEFAULT 1,
  metadata TEXT
);

CREATE UNIQUE INDEX oauth_resource_identifier_unique ON oauth_resource (identifier);

CREATE TABLE oauth_client_resource (
  id TEXT PRIMARY KEY NOT NULL,
  client_id TEXT NOT NULL REFERENCES oauth_client (client_id) ON DELETE CASCADE,
  resource_id TEXT NOT NULL REFERENCES oauth_resource (identifier) ON DELETE CASCADE,
  metadata TEXT,
  created_at INTEGER
);

CREATE UNIQUE INDEX oauth_client_resource_client_resource_unique ON oauth_client_resource (client_id, resource_id);
CREATE INDEX oauth_client_resource_client_idx ON oauth_client_resource (client_id);
CREATE INDEX oauth_client_resource_resource_idx ON oauth_client_resource (resource_id);

CREATE TABLE oauth_refresh_token (
  id TEXT PRIMARY KEY NOT NULL,
  token TEXT,
  client_id TEXT NOT NULL REFERENCES oauth_client (client_id),
  session_id TEXT REFERENCES sessions (id) ON DELETE SET NULL,
  user_id TEXT NOT NULL REFERENCES users (id),
  reference_id TEXT,
  authorization_code_id TEXT,
  resources TEXT,
  requested_user_info_claims TEXT,
  expires_at INTEGER,
  created_at INTEGER,
  revoked INTEGER,
  rotated_at INTEGER,
  rotation_replay_response TEXT,
  rotation_replay_expires_at INTEGER,
  auth_time INTEGER,
  confirmation TEXT,
  scopes TEXT NOT NULL
);

CREATE UNIQUE INDEX oauth_refresh_token_token_unique ON oauth_refresh_token (token);
CREATE INDEX oauth_refresh_token_user_idx ON oauth_refresh_token (user_id);
CREATE INDEX oauth_refresh_token_client_idx ON oauth_refresh_token (client_id);

CREATE TABLE oauth_access_token (
  id TEXT PRIMARY KEY NOT NULL,
  token TEXT,
  client_id TEXT NOT NULL REFERENCES oauth_client (client_id),
  session_id TEXT REFERENCES sessions (id) ON DELETE SET NULL,
  user_id TEXT REFERENCES users (id),
  reference_id TEXT,
  authorization_code_id TEXT,
  resources TEXT,
  requested_user_info_claims TEXT,
  refresh_id TEXT REFERENCES oauth_refresh_token (id),
  expires_at INTEGER,
  created_at INTEGER,
  revoked INTEGER,
  confirmation TEXT,
  scopes TEXT NOT NULL
);

CREATE UNIQUE INDEX oauth_access_token_token_unique ON oauth_access_token (token);
CREATE INDEX oauth_access_token_user_idx ON oauth_access_token (user_id);
CREATE INDEX oauth_access_token_session_idx ON oauth_access_token (session_id);
CREATE INDEX oauth_access_token_refresh_idx ON oauth_access_token (refresh_id);

CREATE TABLE oauth_consent (
  id TEXT PRIMARY KEY NOT NULL,
  client_id TEXT NOT NULL REFERENCES oauth_client (client_id),
  user_id TEXT REFERENCES users (id),
  reference_id TEXT,
  resources TEXT,
  requested_user_info_claims TEXT,
  scopes TEXT NOT NULL,
  created_at INTEGER,
  updated_at INTEGER
);

CREATE INDEX oauth_consent_user_idx ON oauth_consent (user_id);
CREATE INDEX oauth_consent_client_idx ON oauth_consent (client_id);

CREATE TABLE oauth_client_assertion (
  id TEXT PRIMARY KEY NOT NULL,
  expires_at INTEGER NOT NULL
);

-- ---------------------------------------------------------------------------
-- 3. Regions, locations, tags
-- ---------------------------------------------------------------------------

CREATE TABLE region (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  parent_id TEXT REFERENCES region (id),
  country_code TEXT NOT NULL CHECK (length(country_code) = 2 AND country_code = upper(country_code)),
  level TEXT NOT NULL CHECK (level IN ('country', 'province', 'city', 'district')),
  timezone TEXT,
  center_latitude REAL CHECK (center_latitude IS NULL OR (center_latitude >= -90 AND center_latitude <= 90)),
  center_longitude REAL CHECK (center_longitude IS NULL OR (center_longitude >= -180 AND center_longitude <= 180)),
  service_enabled INTEGER NOT NULL DEFAULT 0 CHECK (service_enabled IN (0, 1)),
  is_hot INTEGER NOT NULL DEFAULT 0 CHECK (is_hot IN (0, 1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  CHECK ((center_latitude IS NULL) = (center_longitude IS NULL))
);

CREATE UNIQUE INDEX region_parent_level_name_unique ON region (parent_id, level, name);
CREATE UNIQUE INDEX region_country_unique ON region (country_code) WHERE level = 'country';
CREATE INDEX region_parent_level_sort_idx ON region (parent_id, level, sort_order, id);
CREATE INDEX region_level_entry_idx ON region (level, service_enabled, is_hot, sort_order, id);

CREATE TABLE location (
  id TEXT PRIMARY KEY NOT NULL,
  region_id TEXT NOT NULL REFERENCES region (id),
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  description TEXT NOT NULL,
  address TEXT,
  latitude REAL CHECK (latitude IS NULL OR (latitude >= -90 AND latitude <= 90)),
  longitude REAL CHECK (longitude IS NULL OR (longitude >= -180 AND longitude <= 180)),
  suitable_activity_types TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(suitable_activity_types) AND json_type(suitable_activity_types) = 'array'),
  images TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(images) AND json_type(images) = 'array'),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  first_published_at INTEGER,
  created_by TEXT REFERENCES users (id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  CHECK ((latitude IS NULL) = (longitude IS NULL))
);

CREATE INDEX location_region_status_idx ON location (region_id, status, id);

CREATE TABLE tag (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK (length(trim(name)) > 0)
);

CREATE TABLE location_tag (
  location_id TEXT NOT NULL REFERENCES location (id) ON DELETE CASCADE,
  tag_id TEXT NOT NULL REFERENCES tag (id),
  PRIMARY KEY (location_id, tag_id)
);

CREATE INDEX location_tag_tag_idx ON location_tag (tag_id, location_id);

-- ---------------------------------------------------------------------------
-- 4. Activities and membership
-- ---------------------------------------------------------------------------

CREATE TABLE activity (
  id TEXT PRIMARY KEY NOT NULL,
  host_user_id TEXT NOT NULL REFERENCES users (id),
  primary_location_id TEXT NOT NULL REFERENCES location (id),
  is_multi_stop INTEGER NOT NULL DEFAULT 0 CHECK (is_multi_stop IN (0, 1)),
  type TEXT NOT NULL CHECK (type IN ('travel', 'citywalk', 'hiking', 'food_and_drink', 'other')),
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  description TEXT NOT NULL DEFAULT '',
  starts_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL,
  timezone TEXT NOT NULL,
  capacity INTEGER NOT NULL CHECK (capacity >= 2),
  recruitment_open INTEGER NOT NULL DEFAULT 1 CHECK (recruitment_open IN (0, 1)),
  confirmed_at INTEGER,
  cancelled_at INTEGER,
  plan_revision INTEGER NOT NULL DEFAULT 1 CHECK (plan_revision >= 1),
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  CHECK (ends_at > starts_at)
);

CREATE INDEX activity_location_starts_idx ON activity (primary_location_id, starts_at, id);
CREATE INDEX activity_host_starts_idx ON activity (host_user_id, starts_at, id);
CREATE INDEX activity_type_starts_idx ON activity (type, starts_at, id);
CREATE INDEX activity_open_starts_idx ON activity (starts_at, id) WHERE confirmed_at IS NULL AND cancelled_at IS NULL;

CREATE TABLE activity_tag (
  activity_id TEXT NOT NULL REFERENCES activity (id),
  tag_id TEXT NOT NULL REFERENCES tag (id),
  PRIMARY KEY (activity_id, tag_id)
);

CREATE INDEX activity_tag_tag_idx ON activity_tag (tag_id, activity_id);

CREATE TABLE activity_member (
  activity_id TEXT NOT NULL REFERENCES activity (id),
  user_id TEXT NOT NULL REFERENCES users (id),
  joined_at INTEGER NOT NULL,
  join_no INTEGER NOT NULL DEFAULT 1 CHECK (join_no >= 1),
  left_at INTEGER,
  left_reason TEXT CHECK (left_reason IS NULL OR left_reason IN ('withdrawn', 'removed')),
  group_after_message_id INTEGER NOT NULL DEFAULT 0 CHECK (group_after_message_id >= 0),
  PRIMARY KEY (activity_id, user_id),
  CHECK ((left_at IS NULL) = (left_reason IS NULL)),
  CHECK (left_at IS NULL OR left_at >= joined_at)
);

CREATE INDEX activity_member_user_idx ON activity_member (user_id, activity_id);
CREATE INDEX activity_member_active_idx ON activity_member (activity_id, user_id) WHERE left_at IS NULL;

CREATE TABLE activity_publish_request (
  host_user_id TEXT NOT NULL REFERENCES users (id),
  request_key TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  activity_id TEXT NOT NULL UNIQUE REFERENCES activity (id),
  PRIMARY KEY (host_user_id, request_key)
);

-- ---------------------------------------------------------------------------
-- 5. Messaging
-- ---------------------------------------------------------------------------

CREATE TABLE conversation (
  id TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('activity_group', 'direct')),
  activity_id TEXT REFERENCES activity (id),
  dm_low_user_id TEXT REFERENCES users (id),
  dm_high_user_id TEXT REFERENCES users (id),
  announcement_body TEXT,
  announcement_revision INTEGER NOT NULL DEFAULT 0 CHECK (announcement_revision >= 0),
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  CHECK (
    (kind = 'activity_group' AND activity_id IS NOT NULL AND dm_low_user_id IS NULL AND dm_high_user_id IS NULL)
    OR
    (kind = 'direct' AND activity_id IS NULL AND dm_low_user_id IS NOT NULL AND dm_high_user_id IS NOT NULL AND dm_low_user_id < dm_high_user_id AND announcement_body IS NULL AND announcement_revision = 0)
  )
);

CREATE UNIQUE INDEX conversation_activity_group_unique ON conversation (activity_id) WHERE kind = 'activity_group';
CREATE UNIQUE INDEX conversation_direct_pair_unique ON conversation (dm_low_user_id, dm_high_user_id) WHERE kind = 'direct';
CREATE INDEX conversation_dm_high_idx ON conversation (dm_high_user_id, dm_low_user_id) WHERE kind = 'direct';

CREATE TABLE message (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id TEXT NOT NULL REFERENCES conversation (id),
  sender_user_id TEXT REFERENCES users (id),
  body TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('text', 'dm_request', 'announcement_changed', 'announcement_withdrawn', 'activity_confirmed')),
  context_activity_id TEXT REFERENCES activity (id),
  op_key TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  hidden_at INTEGER,
  CHECK (
    (kind IN ('text', 'dm_request') AND sender_user_id IS NOT NULL AND body IS NOT NULL AND length(trim(body)) > 0)
    OR
    (kind IN ('announcement_changed', 'announcement_withdrawn', 'activity_confirmed') AND sender_user_id IS NULL AND body IS NULL)
  ),
  CHECK (kind <> 'dm_request' OR context_activity_id IS NOT NULL),
  CHECK (kind NOT IN ('announcement_changed', 'announcement_withdrawn', 'activity_confirmed') OR context_activity_id IS NULL)
);

CREATE UNIQUE INDEX message_conversation_op_key_unique ON message (conversation_id, op_key);
CREATE UNIQUE INDEX message_conversation_dm_request_unique ON message (conversation_id) WHERE kind = 'dm_request';
CREATE INDEX message_conversation_id_idx ON message (conversation_id, id);
CREATE INDEX message_sender_created_idx ON message (sender_user_id, created_at, id);
CREATE INDEX message_sender_dm_request_idx ON message (sender_user_id, created_at, id) WHERE kind = 'dm_request';

CREATE TABLE conversation_read (
  conversation_id TEXT NOT NULL REFERENCES conversation (id),
  user_id TEXT NOT NULL REFERENCES users (id),
  last_read_message_id INTEGER NOT NULL DEFAULT 0 CHECK (last_read_message_id >= 0),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  PRIMARY KEY (conversation_id, user_id)
);

CREATE INDEX conversation_read_user_idx ON conversation_read (user_id, conversation_id);

CREATE TABLE user_block (
  blocker_user_id TEXT NOT NULL REFERENCES users (id),
  blocked_user_id TEXT NOT NULL REFERENCES users (id),
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  PRIMARY KEY (blocker_user_id, blocked_user_id),
  CHECK (blocker_user_id <> blocked_user_id)
);

CREATE INDEX user_block_blocked_idx ON user_block (blocked_user_id, blocker_user_id);

CREATE TABLE message_report (
  id TEXT PRIMARY KEY NOT NULL,
  reporter_user_id TEXT NOT NULL REFERENCES users (id),
  message_id INTEGER NOT NULL REFERENCES message (id),
  message_reason TEXT NOT NULL CHECK (message_reason IN ('spam', 'harassment', 'unsafe', 'other')),
  note TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
  reviewed_by TEXT REFERENCES users (id) ON DELETE SET NULL,
  reviewed_at INTEGER,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);

CREATE UNIQUE INDEX message_report_message_reporter_unique ON message_report (message_id, reporter_user_id);
CREATE INDEX message_report_status_created_idx ON message_report (status, created_at, id);

-- ---------------------------------------------------------------------------
-- 6. Formal notices
-- ---------------------------------------------------------------------------

CREATE TABLE activity_notice_event (
  id TEXT PRIMARY KEY NOT NULL,
  activity_id TEXT NOT NULL REFERENCES activity (id),
  kind TEXT NOT NULL CHECK (kind IN ('confirmed', 'cancelled', 'unformed', 'host_confirm_reminder', 'member_removed')),
  occurrence_key TEXT NOT NULL,
  occurred_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  facts TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(facts) AND json_type(facts) = 'object')
);

CREATE UNIQUE INDEX activity_notice_event_occurrence_unique ON activity_notice_event (activity_id, kind, occurrence_key);

CREATE TABLE activity_notice (
  event_id TEXT NOT NULL REFERENCES activity_notice_event (id),
  user_id TEXT NOT NULL REFERENCES users (id),
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  read_at INTEGER,
  PRIMARY KEY (event_id, user_id)
);

CREATE INDEX activity_notice_user_idx ON activity_notice (user_id, created_at, event_id);
CREATE INDEX activity_notice_unread_idx ON activity_notice (user_id, created_at, event_id) WHERE read_at IS NULL;

CREATE TABLE activity_notice_email (
  event_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'sending', 'sent', 'failed', 'skipped')),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  next_attempt_at INTEGER NOT NULL,
  lease_token TEXT,
  lease_until INTEGER,
  sent_at INTEGER,
  last_error_code TEXT,
  PRIMARY KEY (event_id, user_id),
  FOREIGN KEY (event_id, user_id) REFERENCES activity_notice (event_id, user_id),
  CHECK ((lease_token IS NULL) = (lease_until IS NULL)),
  CHECK ((state = 'sending' AND lease_token IS NOT NULL) OR (state <> 'sending' AND lease_token IS NULL)),
  CHECK (state <> 'sent' OR sent_at IS NOT NULL)
);

CREATE INDEX activity_notice_email_pending_idx ON activity_notice_email (state, next_attempt_at);
CREATE INDEX activity_notice_email_lease_idx ON activity_notice_email (state, lease_until);
