import type { Env } from "./env";

export const DEFAULT_MAIL_FROM = "GoMate <no-reply@gomate.live>";

export interface MailMessage {
  from: string;
  to: string;
  subject: string;
  text: string;
  html: string;
  idempotencyKey: string;
}

export type MailSendResult =
  | { ok: true }
  | { ok: false; retryable: boolean; code: string };

/** Replaceable outbound mail boundary (Resend in production, fake in tests). */
export interface MailAdapter {
  send(message: MailMessage): Promise<MailSendResult>;
}

export function mailFrom(env: Env): string {
  const configured = env.MAIL_FROM?.trim();
  return configured ? configured : DEFAULT_MAIL_FROM;
}

export function createResendAdapter(
  env: Env,
  fetchImpl: typeof fetch = fetch,
): MailAdapter | null {
  const apiKey = env.RESEND_API_KEY?.trim();
  if (!apiKey) return null;
  return {
    async send(message: MailMessage): Promise<MailSendResult> {
      let response: Response;
      try {
        response = await fetchImpl("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            authorization: `Bearer ${apiKey}`,
            "content-type": "application/json",
            "idempotency-key": message.idempotencyKey,
          },
          signal: AbortSignal.timeout(10_000),
          body: JSON.stringify({
            from: message.from,
            to: [message.to],
            subject: message.subject,
            text: message.text,
            html: message.html,
          }),
        });
      } catch {
        return { ok: false, retryable: true, code: "network_error" };
      }
      if (response.status >= 200 && response.status < 300) return { ok: true };
      const retryable =
        response.status === 408 || response.status === 429 || response.status >= 500;
      return { ok: false, retryable, code: `http_${response.status}` };
    },
  };
}

/** Uses an injected adapter when provided, otherwise the env-configured one. */
export function resolveMailAdapter(
  env: Env,
  adapter?: MailAdapter | null,
): MailAdapter | null {
  return adapter !== undefined ? adapter : createResendAdapter(env);
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;")
    .replace(/'/gu, "&#39;");
}

export function renderHtmlParagraphs(lines: string[], link?: { href: string; label: string }): string {
  const body = lines.map((line) => `<p>${escapeHtml(line)}</p>`).join("");
  const anchor = link
    ? `<p><a href="${escapeHtml(link.href)}">${escapeHtml(link.label)}</a></p>`
    : "";
  return `<div>${body}${anchor}</div>`;
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export type IdentityEmailKind = "verify_email" | "reset_password";

export interface IdentityEmailInput {
  kind: IdentityEmailKind;
  to: string;
  token: string;
}

export interface BuiltIdentityEmail {
  subject: string;
  text: string;
  html: string;
  link: string;
  idempotencyKey: string;
}

export async function buildIdentityEmail(
  env: Env,
  input: IdentityEmailInput,
): Promise<BuiltIdentityEmail> {
  const origin = new URL(env.APP_URL).origin;
  const token = encodeURIComponent(input.token);
  const link =
    input.kind === "verify_email"
      ? `${origin}/verify-email?token=${token}`
      : `${origin}/reset-password?token=${token}`;
  const subject =
    input.kind === "verify_email" ? "验证你的 GoMate 邮箱" : "重置你的 GoMate 密码";
  const intro =
    input.kind === "verify_email"
      ? "你好，请打开以下链接验证你的 GoMate 邮箱："
      : "你好，请打开以下链接重置你的 GoMate 密码：";
  const disclaimer =
    input.kind === "verify_email"
      ? "链接 1 小时内有效。如非本人操作，请忽略这封邮件。"
      : "链接 1 小时内有效，仅可使用一次。如非本人操作，请忽略这封邮件。";
  const lines = [intro, link, disclaimer];
  return {
    subject,
    text: lines.join("\n"),
    html: renderHtmlParagraphs([intro, disclaimer], {
      href: link,
      label: input.kind === "verify_email" ? "验证邮箱" : "重置密码",
    }),
    link,
    idempotencyKey: `identity:${input.kind}:${await sha256Hex(input.token)}`,
  };
}

/**
 * Sends a Better Auth identity email through the shared adapter. Missing API
 * key or provider errors never throw into sign-up/login/reset endpoints; only
 * stable short codes are logged (never addresses, tokens or bodies).
 */
export async function sendIdentityEmail(
  env: Env,
  input: IdentityEmailInput,
  adapter?: MailAdapter | null,
): Promise<MailSendResult> {
  const resolved = resolveMailAdapter(env, adapter);
  if (!resolved) {
    console.warn(`identity_email ${input.kind} email_not_configured`);
    return { ok: false, retryable: false, code: "email_not_configured" };
  }
  try {
    const built = await buildIdentityEmail(env, input);
    const result = await resolved.send({
      from: mailFrom(env),
      to: input.to,
      subject: built.subject,
      text: built.text,
      html: built.html,
      idempotencyKey: built.idempotencyKey,
    });
    if (!result.ok) {
      console.warn(`identity_email ${input.kind} ${result.code}`);
    }
    return result;
  } catch {
    console.warn(`identity_email ${input.kind} network_error`);
    return { ok: false, retryable: true, code: "network_error" };
  }
}
