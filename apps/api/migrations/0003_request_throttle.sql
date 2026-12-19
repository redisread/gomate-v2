-- Cross-isolate request throttle counters (task #11).
-- One row per (action, scope, identifier) bucket; the identifier (IP, email,
-- sender id) is hashed before storage so no raw personal data is kept here.
-- Window is fixed from the first request in the window (window_start, UTC ms).

CREATE TABLE request_throttle (
  bucket TEXT PRIMARY KEY NOT NULL,
  count INTEGER NOT NULL CHECK (count >= 1),
  window_start INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX request_throttle_updated_idx ON request_throttle (updated_at);
