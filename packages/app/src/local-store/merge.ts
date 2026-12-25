/**
 * Pure merge and ordering rules for the local cache. The server is always
 * authoritative: an incoming record replaces the cached one with the same id.
 */

import type { ActivityDetail, Conversation, Message, Notice } from "../core/types";

/** Compares decimal integer strings by numeric value (no Number conversion). */
export function compareNumericIds(a: string, b: string): number {
  const left = a.replace(/^0+(?=\d)/, "");
  const right = b.replace(/^0+(?=\d)/, "");
  if (left.length !== right.length) return left.length < right.length ? -1 : 1;
  return left < right ? -1 : left > right ? 1 : 0;
}

function timeOf(iso: string): number {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

function compareDesc(a: string, b: string): number {
  return a < b ? 1 : a > b ? -1 : 0;
}

// ---- messages -------------------------------------------------------------

/**
 * A hidden message never keeps its body in the local store — not even when it
 * was cached earlier under the same id.
 *
 * The API has no path that writes `hidden_at` today (announcements and other
 * system events insert new messages, which bump the conversation). If a
 * retraction path is added, clients must also learn about it incrementally (a
 * new system message, or forcing a full page reload): `messages?after=<max
 * local id>` never revisits an already cached row on its own.
 */
export function normalizeMessage(message: Message): Message {
  if (!message.hidden || message.body === null) return message;
  return { ...message, body: null };
}

/** Upserts by id (incoming wins) and returns ascending numeric id order. */
export function mergeMessages(existing: Message[], incoming: Message[]): Message[] {
  const byId = new Map<string, Message>();
  for (const message of existing) byId.set(message.id, normalizeMessage(message));
  for (const message of incoming) byId.set(message.id, normalizeMessage(message));
  return [...byId.values()].sort((a, b) => compareNumericIds(a.id, b.id));
}

/** Membership lower bound of a group conversation: messages `<=` it are invisible. */
export function conversationFloor(conversation: Conversation): string | null {
  if (conversation.kind !== "activity_group" || conversation.membership === null) return null;
  const floor = conversation.membership.after_message_id;
  return /^\d+$/.test(floor) ? floor : null;
}

export function isMessageBelowFloor(messageId: string, floor: string): boolean {
  return compareNumericIds(messageId, floor) <= 0;
}

/**
 * A group conversation without a membership row means the viewer left it or
 * was removed; direct conversations have no membership at all.
 */
export function isConversationGone(conversation: Conversation): boolean {
  return conversation.kind === "activity_group" && conversation.membership === null;
}

// ---- conversations --------------------------------------------------------

/**
 * The list position the server assigns: last visible message time (or the
 * conversation creation time), newest first, ties by conversation id
 * descending. `updated_at` moves on joins, leaves and edits without moving the
 * conversation, so it is deliberately not part of the order.
 */
export function compareConversations(a: Conversation, b: Conversation): number {
  const left = timeOf(a.last_message?.created_at ?? a.created_at);
  const right = timeOf(b.last_message?.created_at ?? b.created_at);
  if (left !== right) return right - left;
  return compareDesc(a.id, b.id);
}

export function sortConversations(items: Conversation[]): Conversation[] {
  return [...items].sort(compareConversations);
}

// ---- notices --------------------------------------------------------------

export function compareNotices(a: Notice, b: Notice): number {
  const left = timeOf(a.created_at);
  const right = timeOf(b.created_at);
  if (left !== right) return right - left;
  return compareDesc(a.id, b.id);
}

export function sortNotices(items: Notice[]): Notice[] {
  return [...items].sort(compareNotices);
}

// ---- activities -----------------------------------------------------------

export function compareMyActivities(a: ActivityDetail, b: ActivityDetail): number {
  const left = timeOf(a.starts_at);
  const right = timeOf(b.starts_at);
  if (left !== right) return right - left;
  return compareDesc(a.id, b.id);
}

export function sortMyActivities(items: ActivityDetail[]): ActivityDetail[] {
  return [...items].sort(compareMyActivities);
}
