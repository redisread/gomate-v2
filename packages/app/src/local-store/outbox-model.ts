/**
 * Send-queue record and its failure rules (task #76).
 *
 * States: `pending` -> `sending` (claimed with a lease) -> `sent` | `failed`.
 * `sent` is terminal and removed in the same atomic batch that stores the
 * server message. Transient failures return an item to `pending` with
 * exponential backoff; permanent failures become `failed` and wait for the
 * user to retry or discard them.
 */

import { outboxTarget } from "./keys";

export const OUTBOX_LEASE_MS = 30_000;
export const OUTBOX_BASE_BACKOFF_MS = 1_000;
export const OUTBOX_MAX_BACKOFF_MS = 30_000;

export type OutboxState = "pending" | "sending" | "sent" | "failed";

interface OutboxItemBase {
  /** Idempotency key generated once when the item is enqueued. */
  op_key: string;
  /** Transient failures so far; drives the backoff delay. */
  attempts: number;
  /** Local enqueue time in ms; orders the queue and survives restarts. */
  created_at: number;
  /** Local time in ms before which a pending item must not be sent. */
  next_attempt_at: number;
  /** Local time in ms until which a claimed (`sending`) item is leased. */
  lease_until: number | null;
  /** Server error code of a permanent failure. */
  error_code: string | null;
  server_message_id: string | null;
  state: OutboxState;
}

export interface OutboxMessageItem extends OutboxItemBase {
  kind: "message";
  conversation_id: string;
  body: string;
  context_activity_id: string | null;
}

export interface OutboxAskHostItem extends OutboxItemBase {
  kind: "ask_host";
  activity_id: string;
  body: string;
}

export type OutboxItem = OutboxMessageItem | OutboxAskHostItem;

export function outboxItemTarget(item: OutboxItem): string {
  return item.kind === "message"
    ? outboxTarget("message", item.conversation_id)
    : outboxTarget("ask_host", item.activity_id);
}

export function compareOutboxItems(a: OutboxItem, b: OutboxItem): number {
  if (a.created_at !== b.created_at) return a.created_at - b.created_at;
  return a.op_key < b.op_key ? -1 : a.op_key > b.op_key ? 1 : 0;
}

export type OutboxFailure =
  { kind: "transient"; retryAfterMs: number | null } | { kind: "permanent"; code: string };

interface HttpErrorShape {
  status: number;
  code: string;
  retryAfter: number | null;
}

function asHttpError(error: unknown): HttpErrorShape | null {
  if (typeof error !== "object" || error === null) return null;
  const candidate = error as { status?: unknown; code?: unknown; retryAfter?: unknown };
  if (typeof candidate.status !== "number") return null;
  return {
    status: candidate.status,
    code: typeof candidate.code === "string" ? candidate.code : `http_${candidate.status}`,
    retryAfter: typeof candidate.retryAfter === "number" ? candidate.retryAfter : null,
  };
}

/**
 * Transport failures, 5xx, 408, 429 and expired sessions are worth retrying
 * with the same `op_key`; every other HTTP error is a permanent rejection
 * (`stale_membership`, `group_read_only`, `blocked`, `awaiting_reply`,
 * `dm_request_required`, `op_key_conflict`, `not_found`, validation, ...).
 */
export function classifySendFailure(error: unknown): OutboxFailure {
  const http = asHttpError(error);
  if (http === null) return { kind: "transient", retryAfterMs: null };
  if (http.status >= 500 || http.status === 408) return { kind: "transient", retryAfterMs: null };
  if (http.status === 429) {
    return {
      kind: "transient",
      retryAfterMs: http.retryAfter === null ? null : Math.max(0, http.retryAfter * 1000),
    };
  }
  if (http.code === "unauthenticated") return { kind: "transient", retryAfterMs: null };
  return { kind: "permanent", code: http.code };
}

/** Delay before a transiently failed item is due again. */
export function backoffDelayMs(
  attempts: number,
  failure: Extract<OutboxFailure, { kind: "transient" }>,
  baseMs: number = OUTBOX_BASE_BACKOFF_MS,
  maxMs: number = OUTBOX_MAX_BACKOFF_MS,
): number {
  if (failure.retryAfterMs !== null) return failure.retryAfterMs;
  const exponential = baseMs * 2 ** Math.max(0, attempts - 1);
  return Math.min(exponential, maxMs);
}
