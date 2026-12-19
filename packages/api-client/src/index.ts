/**
 * Thin same-origin HTTP transport for GoMate clients (Phase 0 slice).
 *
 * Requests target `origin` + `/v1/...`; on the Web entry that origin is the
 * page's own origin, so the browser sends the host-only session cookie.
 * Native hosts pass the public API domain and a bearer token instead.
 *
 * The OpenAPI snapshot and generated types (task #6) replace the small
 * hand-written DTOs below; the transport keeps the Problem Details
 * handling defined in docs/api-contract-phase1.md §0.3.
 */

export interface ProblemIssue {
  path: string;
  code: string;
}

export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  code: string;
  request_id?: string;
  detail?: string;
  errors?: ProblemIssue[];
  [key: string]: unknown;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly problem: ProblemDetails | null;

  constructor(status: number, code: string, problem: ProblemDetails | null) {
    super(problem?.title ?? `HTTP ${status} (${code})`);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.problem = problem;
  }
}

export interface ApiRequestOptions {
  /** Origin the API lives on (`https://app.example` on the Web entry). */
  origin: string;
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  signal?: AbortSignal;
  /** Adds an opaque bearer token (native hosts; contract §8). */
  accessToken?: string | null;
}

export interface ApiResponse<T> {
  status: number;
  data: T;
}

function isProblem(value: unknown): value is ProblemDetails {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return typeof candidate.code === "string" && typeof candidate.status === "number";
}

function isOAuthError(value: unknown): value is { error: string; error_description?: string } {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return typeof candidate.error === "string";
}

/**
 * Sends one request to the same-origin Web entry and returns the parsed JSON
 * body. Non-2xx responses throw `ApiError` carrying the stable `code`.
 */
export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions,
): Promise<ApiResponse<T>> {
  const url = new URL(path, options.origin).toString();
  const method = options.method ?? "GET";
  const headers: Record<string, string> = { Accept: "application/json" };
  let payload: string | undefined;

  if (options.accessToken) headers.Authorization = `Bearer ${options.accessToken}`;
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(options.body);
  }

  const init: RequestInit = {
    method,
    headers,
    credentials: "same-origin",
  };
  if (payload !== undefined) init.body = payload;
  if (options.signal !== undefined) init.signal = options.signal;

  const response = await fetch(url, init);
  const text = await response.text();
  let parsed: unknown = null;
  if (text.length > 0) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
  }

  if (!response.ok) {
    const problem = isProblem(parsed) ? parsed : null;
    const oauthError = isOAuthError(parsed) ? parsed.error : null;
    const code = problem?.code ?? oauthError ?? `http_${response.status}`;
    throw new ApiError(response.status, code, problem);
  }

  return { status: response.status, data: parsed as T };
}
