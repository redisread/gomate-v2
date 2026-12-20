import type { ErrorCode } from "./problem";

/**
 * Maps a Better Auth `{ code }` error (and the HTTP status it would answer
 * with) to the contract's Problem Details vocabulary (contract §0.3/§1).
 * Shared by the Web entry's response normalizer and by the native auth routes
 * that call Better Auth's server API directly.
 */
export function authErrorCode(authCode: string, status: number): ErrorCode {
  if (authCode === "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL" || authCode === "USER_ALREADY_EXISTS") {
    return "email_taken";
  }
  if (authCode === "INVALID_EMAIL_OR_PASSWORD") return "invalid_credentials";
  if (authCode === "FAILED_TO_CREATE_SESSION") return "account_inactive";
  if (status === 429) return "rate_limited";
  if (status === 401) return "unauthenticated";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status >= 500) return "internal_error";
  return "validation_failed";
}
