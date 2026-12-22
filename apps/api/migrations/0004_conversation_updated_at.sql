-- Conversation incremental sync (task #75).
-- `updated_at` is the UTC millisecond time of the latest change that affects
-- what a member sees in the conversation list: any message insert (new text,
-- DM request, announcement change/withdraw, activity-confirmed system event),
-- conversation creation, and explicit bumps for edit/cancel and membership
-- join/leave/removal. Hidden messages still touch it at insert time.
-- The API filters incremental sync with `updated_at >= updated_since`.

ALTER TABLE conversation ADD COLUMN updated_at INTEGER NOT NULL DEFAULT 0;

UPDATE conversation SET updated_at = MAX(
  created_at,
  COALESCE((SELECT MAX(m.created_at) FROM message m WHERE m.conversation_id = conversation.id), 0)
);

CREATE INDEX conversation_updated_idx ON conversation (updated_at, id);

CREATE TRIGGER conversation_touch_on_message_insert
AFTER INSERT ON message
BEGIN
  UPDATE conversation
     SET updated_at = MAX(updated_at, NEW.created_at)
   WHERE id = NEW.conversation_id;
END;
