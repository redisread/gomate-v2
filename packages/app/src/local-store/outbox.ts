/**
 * Send queue: outbox state machine on top of `LocalRepository`.
 *
 * Every send is persisted before it goes out and carries one `op_key` for its
 * whole life (the server deduplicates on the same conversation + op_key and
 * replays the original message with 200), so retries never lose or duplicate
 * a message. Items are sent one at a time in creation order; a target with an
 * earlier item that is not due yet stays blocked to keep per-conversation
 * FIFO order.
 */

import { newRequestKey } from "../core/activity-form";
import type { Message } from "../core/types";
import {
  backoffDelayMs,
  classifySendFailure,
  outboxItemTarget,
  OUTBOX_BASE_BACKOFF_MS,
  OUTBOX_LEASE_MS,
  OUTBOX_MAX_BACKOFF_MS,
  type OutboxAskHostItem,
  type OutboxItem,
  type OutboxMessageItem,
} from "./outbox-model";
import type { LocalRepository } from "./repository";

export interface OutboxApi {
  sendMessage(
    conversationId: string,
    input: { op_key: string; body: string; context_activity_id?: string | null },
  ): Promise<{ message: Message; replayed: boolean }>;
  askHost(
    activityId: string,
    opKey: string,
    body: string,
  ): Promise<{ conversation_id: string; message: Message }>;
}

export interface OutboxOptions {
  now?: () => number;
  leaseMs?: number;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
  /** Called after a server-accepted message was stored and its row removed. */
  onSent?: (item: OutboxItem, message: Message) => void;
}

export interface OutboxFlushResult {
  /** Items delivered to the server and stored locally this run. */
  sent: number;
  /** Items rejected permanently and marked `failed` this run. */
  failed: number;
  /** Items that hit a transient failure and were rescheduled. */
  retrying: number;
}

export interface EnqueueMessageInput {
  conversation_id: string;
  body: string;
  context_activity_id?: string | null;
  /** Reuse an existing idempotency key; a new one is generated when omitted. */
  op_key?: string;
  /** Pin the enqueue time (tests); defaults to the outbox clock. */
  created_at?: number;
}

export interface EnqueueAskHostInput {
  activity_id: string;
  body: string;
  op_key?: string;
  created_at?: number;
}

export class Outbox {
  private readonly now: () => number;
  private readonly leaseMs: number;
  private readonly baseBackoffMs: number;
  private readonly maxBackoffMs: number;
  private readonly onSent: ((item: OutboxItem, message: Message) => void) | null;
  private active: Promise<OutboxFlushResult> | null = null;

  constructor(
    private readonly repo: LocalRepository,
    private readonly api: OutboxApi,
    options: OutboxOptions = {},
  ) {
    this.now = options.now ?? (() => Date.now());
    this.leaseMs = options.leaseMs ?? OUTBOX_LEASE_MS;
    this.baseBackoffMs = options.baseBackoffMs ?? OUTBOX_BASE_BACKOFF_MS;
    this.maxBackoffMs = options.maxBackoffMs ?? OUTBOX_MAX_BACKOFF_MS;
    this.onSent = options.onSent ?? null;
  }

  async enqueueMessage(input: EnqueueMessageInput): Promise<OutboxMessageItem> {
    const existing =
      input.op_key === undefined ? null : await this.repo.getOutboxItem(input.op_key);
    if (existing !== null && existing.kind === "message") return existing;
    const now = this.now();
    const item: OutboxMessageItem = {
      kind: "message",
      op_key: input.op_key ?? newRequestKey(),
      conversation_id: input.conversation_id,
      body: input.body,
      context_activity_id: input.context_activity_id ?? null,
      state: "pending",
      attempts: 0,
      created_at: input.created_at ?? now,
      next_attempt_at: now,
      lease_until: null,
      error_code: null,
      server_message_id: null,
    };
    await this.repo.putOutboxItem(item);
    return item;
  }

  async enqueueAskHost(input: EnqueueAskHostInput): Promise<OutboxAskHostItem> {
    const existing =
      input.op_key === undefined ? null : await this.repo.getOutboxItem(input.op_key);
    if (existing !== null && existing.kind === "ask_host") return existing;
    const now = this.now();
    const item: OutboxAskHostItem = {
      kind: "ask_host",
      op_key: input.op_key ?? newRequestKey(),
      activity_id: input.activity_id,
      body: input.body,
      state: "pending",
      attempts: 0,
      created_at: input.created_at ?? now,
      next_attempt_at: now,
      lease_until: null,
      error_code: null,
      server_message_id: null,
    };
    await this.repo.putOutboxItem(item);
    return item;
  }

  /**
   * Re-arms items left in `sending` by a previous process. This app is the
   * only sender, so at startup nothing is in flight; replaying with the same
   * `op_key` is safe because the server returns the original message when it
   * already committed the send.
   */
  async recover(): Promise<number> {
    const now = this.now();
    let recovered = 0;
    for (const item of await this.repo.listOutbox()) {
      if (item.state !== "sending") continue;
      await this.repo.putOutboxItem({
        ...item,
        state: "pending",
        lease_until: null,
        next_attempt_at: Math.min(item.next_attempt_at, now),
      });
      recovered++;
    }
    return recovered;
  }

  /** Sends every due item; concurrent callers share the running flush. */
  flush(): Promise<OutboxFlushResult> {
    if (this.active === null) {
      this.active = this.runFlush().finally(() => {
        this.active = null;
      });
    }
    return this.active;
  }

  /** Earliest `next_attempt_at` of a pending item, for scheduling the next retry timer. */
  async nextAttemptAt(): Promise<number | null> {
    let next: number | null = null;
    for (const item of await this.repo.listOutbox()) {
      if (item.state !== "pending") continue;
      if (next === null || item.next_attempt_at < next) next = item.next_attempt_at;
    }
    return next;
  }

  /** Moves a failed item back to `pending`, keeping its `op_key`. */
  async retry(opKey: string): Promise<boolean> {
    const item = await this.repo.getOutboxItem(opKey);
    if (item === null || item.state !== "failed") return false;
    await this.repo.putOutboxItem({
      ...item,
      state: "pending",
      attempts: 0,
      next_attempt_at: this.now(),
      lease_until: null,
      error_code: null,
    });
    return true;
  }

  /**
   * Re-queues a failed item under a fresh `op_key` — for `op_key_conflict`,
   * where resending the same key can never succeed.
   */
  async replaceOpKey(opKey: string): Promise<OutboxItem | null> {
    const item = await this.repo.getOutboxItem(opKey);
    if (item === null) return null;
    await this.repo.deleteOutboxItem(opKey);
    if (item.kind === "message") {
      return this.enqueueMessage({
        conversation_id: item.conversation_id,
        body: item.body,
        context_activity_id: item.context_activity_id,
        created_at: item.created_at,
      });
    }
    return this.enqueueAskHost({
      activity_id: item.activity_id,
      body: item.body,
      created_at: item.created_at,
    });
  }

  async discard(opKey: string): Promise<boolean> {
    const item = await this.repo.getOutboxItem(opKey);
    if (item === null) return false;
    await this.repo.deleteOutboxItem(opKey);
    return true;
  }

  private async runFlush(): Promise<OutboxFlushResult> {
    const startedAt = this.now();
    const result: OutboxFlushResult = { sent: 0, failed: 0, retrying: 0 };
    const blockedTargets = new Set<string>();
    for (const item of await this.repo.listOutbox()) {
      const target = outboxItemTarget(item);
      // An item still leased by another process (or left in `sending`) holds
      // back the rest of its target until recovery re-arms it.
      if (item.state === "sending") {
        blockedTargets.add(target);
        continue;
      }
      if (item.state !== "pending") continue;
      if (blockedTargets.has(target)) continue;
      if (item.next_attempt_at > startedAt) {
        blockedTargets.add(target);
        continue;
      }
      const claimed: OutboxItem = {
        ...item,
        state: "sending",
        lease_until: startedAt + this.leaseMs,
      };
      await this.repo.putOutboxItem(claimed);
      try {
        const message = await this.send(claimed);
        await this.repo.recordOutboxSuccess(claimed, message);
        this.onSent?.(claimed, message);
        result.sent++;
      } catch (error) {
        const failure = classifySendFailure(error);
        if (failure.kind === "permanent") {
          await this.repo.putOutboxItem({
            ...claimed,
            state: "failed",
            error_code: failure.code,
            lease_until: null,
          });
          result.failed++;
        } else {
          const attempts = claimed.attempts + 1;
          const delay = backoffDelayMs(attempts, failure, this.baseBackoffMs, this.maxBackoffMs);
          await this.repo.putOutboxItem({
            ...claimed,
            state: "pending",
            attempts,
            next_attempt_at: this.now() + delay,
            lease_until: null,
          });
          result.retrying++;
          blockedTargets.add(target);
        }
      }
    }
    return result;
  }

  private async send(item: OutboxItem): Promise<Message> {
    if (item.kind === "message") {
      const result = await this.api.sendMessage(item.conversation_id, {
        op_key: item.op_key,
        body: item.body,
        context_activity_id: item.context_activity_id,
      });
      return result.message;
    }
    const result = await this.api.askHost(item.activity_id, item.op_key, item.body);
    return { ...result.message, conversation_id: result.conversation_id };
  }
}
