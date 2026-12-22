/**
 * Local-store schema: key encodings and metadata records.
 *
 * Scan order is the lexicographic order of keys, so every ordered read the
 * shared layer needs is built into the key itself:
 *
 * - messages: `${conversationId}|${messageId padded to 19 digits}` — numeric
 *   id order (SQLite INTEGER ids are at most 19 decimal digits) and a prefix
 *   per conversation.
 * - outbox: `${target}|${created_at padded to 15 digits}|${op_key}` — grouped
 *   by conversation/activity, oldest first inside a target.
 * - my_activities: `${role}|${when}|${inverted starts_at}|${activityId}` — one
 *   prefix per list filter, newest starts_at first.
 */

export const LOCAL_SCHEMA_VERSION = 1;

/** 19 digits covers every SQLite signed 64-bit integer id. */
export const ID_KEY_WIDTH = 19;

/** 15 digits of milliseconds since the epoch. */
export const TIME_KEY_WIDTH = 15;

const MAX_TIME_KEY = 10 ** TIME_KEY_WIDTH - 1;

function checkPart(value: string, what: string): void {
  if (value.length === 0 || value.includes("|") || /[\u0000-\u001f\u007f]/.test(value)) {
    throw new Error(`invalid ${what}: ${JSON.stringify(value)}`);
  }
}

function padDecimal(value: string | number, width: number, what: string): string {
  const text = typeof value === "number" ? String(value) : value;
  if (!/^\d+$/.test(text) || text.length > width) {
    throw new Error(`invalid ${what}: ${JSON.stringify(value)}`);
  }
  return text.padStart(width, "0");
}

// ---- messages -------------------------------------------------------------

/** Largest SQLite signed 64-bit integer id; ids above it cannot exist. */
export const MAX_MESSAGE_ID = "9223372036854775807";

/**
 * Zero-pads a decimal message id so key order equals numeric id order for the
 * whole SQLite INTEGER range (up to 19 digits — beyond JavaScript's 2^53, ids
 * stay strings and are never converted to numbers here).
 */
export function padMessageId(id: string): string {
  const padded = padDecimal(id, ID_KEY_WIDTH, "message id");
  if (padded > MAX_MESSAGE_ID) throw new Error(`invalid message id: ${JSON.stringify(id)}`);
  return padded;
}

export function messageKey(conversationId: string, messageId: string): string {
  checkPart(conversationId, "conversation id");
  return `${conversationId}|${padMessageId(messageId)}`;
}

/** Prefix selecting every cached message of a conversation, ascending by id. */
export function messagePrefix(conversationId: string): string {
  checkPart(conversationId, "conversation id");
  return `${conversationId}|`;
}

/** Exclusive upper bound selecting message ids `<= floor` under a prefix. */
export function messageFloorEnd(conversationId: string, floor: string): string {
  return `${messageKey(conversationId, floor)}\uffff`;
}

// ---- outbox ---------------------------------------------------------------

export type OutboxKind = "message" | "ask_host";

export function outboxTarget(kind: OutboxKind, id: string): string {
  checkPart(id, kind === "message" ? "conversation id" : "activity id");
  return kind === "message" ? `c:${id}` : `a:${id}`;
}

export interface OutboxKeyParts {
  kind: OutboxKind;
  created_at: number;
  op_key: string;
  conversation_id?: string;
  activity_id?: string;
}

export function outboxKey(item: OutboxKeyParts): string {
  const id = item.kind === "message" ? item.conversation_id : item.activity_id;
  const target = outboxTarget(item.kind, id ?? "");
  return `${target}|${padDecimal(item.created_at, TIME_KEY_WIDTH, "outbox timestamp")}|${item.op_key}`;
}

// ---- my activities --------------------------------------------------------

export type MyActivitiesRoleFilter = "all" | "joined" | "hosted";
export type MyActivitiesWhenFilter = "all" | "upcoming" | "past";

export interface MyActivitiesFilter {
  role: MyActivitiesRoleFilter;
  when: MyActivitiesWhenFilter;
}

export function myActivitiesPrefix(role: string, when: string): string {
  return `${role}|${when}|`;
}

function reverseTimeKey(ms: number): string {
  const padded = padDecimal(Math.trunc(ms), TIME_KEY_WIDTH, "activity start time");
  let inverted = "";
  for (const digit of padded) inverted += String(9 - Number(digit));
  return inverted;
}

export function myActivitiesKey(
  filter: MyActivitiesFilter,
  startsAtIso: string,
  activityId: string,
): string {
  checkPart(activityId, "activity id");
  const startsAt = Date.parse(startsAtIso);
  if (!Number.isFinite(startsAt) || startsAt < 0 || startsAt > MAX_TIME_KEY) {
    throw new Error(`invalid activity start time: ${JSON.stringify(startsAtIso)}`);
  }
  return `${myActivitiesPrefix(filter.role, filter.when)}${reverseTimeKey(startsAt)}|${activityId}`;
}

// ---- meta -----------------------------------------------------------------

export const META_SCHEMA_KEY = "schema";
export const META_CONVERSATIONS_SYNC_KEY = "conversations.sync";
export const META_NOTICES_SYNC_KEY = "notices.sync";

export interface SchemaRecord {
  version: number;
}

export interface ConversationsSyncRecord {
  /** The server's `synced_at` watermark; local clocks never enter sync state. */
  synced_at: string;
  /** `synced_at` of the last complete full snapshot, if one has run. */
  full_synced_at: string | null;
}

export interface NoticesSyncRecord {
  unread_count: number;
}
