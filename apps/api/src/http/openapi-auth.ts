/**
 * Static OpenAPI 3.1 entries for the Web-entry auth routes (contract §1/§8).
 *
 * Better Auth and the OAuth provider plugin handle `/v1/auth/*` outside
 * Hono's zod-openapi route table, so the generator cannot see them. They are
 * declared here and merged into the snapshot by `buildOpenApiDocument()`;
 * `pnpm --filter @gomate/api openapi:check` fails CI if the snapshot drifts.
 *
 * These paths exist on the Web entry (gomate-web same-origin proxy) only; the
 * public API entry answers `/v1/auth/*` with 404 (contract §0.1/§8).
 */

const problemResponse = (description: string) => ({
  description,
  content: {
    "application/problem+json": { schema: { $ref: "#/components/schemas/Problem" } },
  },
});

const rateLimitedResponse = {
  description: "Rate limited (D1-backed throttle; send `Retry-After` seconds)",
  headers: {
    "Retry-After": {
      description: "Whole seconds until the throttle window resets",
      schema: { type: "integer", minimum: 1 },
    },
  },
  content: {
    "application/problem+json": { schema: { $ref: "#/components/schemas/Problem" } },
  },
};

const jsonResponse = (schema: unknown, description: string) => ({
  description,
  content: { "application/json": { schema } },
});

const jsonRequest = (schema: unknown) => ({
  required: true,
  content: { "application/json": { schema } },
});

const oauthErrorResponse = (description: string) => ({
  description,
  content: { "application/json": { schema: { $ref: "#/components/schemas/OAuthError" } } },
});

const authUserRef = { $ref: "#/components/schemas/AuthUser" };
const authSessionRef = { $ref: "#/components/schemas/AuthSession" };
const oauthTokenResponseRef = { $ref: "#/components/schemas/OAuthTokenResponse" };

export const STATIC_AUTH_SCHEMAS: Record<string, unknown> = {
  AuthUser: {
    type: "object",
    required: ["id", "email", "name"],
    additionalProperties: true,
    properties: {
      id: { type: "string" },
      email: { type: "string" },
      name: { type: "string" },
      nickname: { type: ["string", "null"] },
    },
  },
  AuthSession: {
    description: "Better Auth email/password session payload (`token` + `user`).",
    type: "object",
    required: ["token", "user"],
    additionalProperties: true,
    properties: {
      token: { type: "string" },
      user: authUserRef,
    },
  },
  OAuthTokenResponse: {
    type: "object",
    required: ["access_token", "token_type", "expires_in"],
    additionalProperties: true,
    properties: {
      access_token: { type: "string" },
      token_type: { type: "string" },
      expires_in: { type: "integer" },
      refresh_token: { type: "string" },
      scope: { type: "string" },
    },
  },
  OAuthError: {
    description: "RFC 6749 §5.2 OAuth error body (not Problem Details).",
    type: "object",
    required: ["error"],
    additionalProperties: true,
    properties: {
      error: { type: "string" },
      error_description: { type: "string" },
      error_uri: { type: "string" },
    },
  },
};

const emailField = { type: "string", format: "email" };
const passwordField = { type: "string", minLength: 8, maxLength: 128 };

export const STATIC_AUTH_PATHS: Record<string, Record<string, unknown>> = {
  // -------------------------------------------------------------------------
  // Email/password account routes (contract §1)
  // -------------------------------------------------------------------------
  "/v1/auth/sign-up/email": {
    post: {
      description: "Register with email/password and sign in (Web entry sets session cookie).",
      requestBody: jsonRequest({
        type: "object",
        required: ["email", "password", "name"],
        properties: {
          email: emailField,
          password: passwordField,
          name: { type: "string", minLength: 1 },
          rememberMe: { type: "boolean" },
          callbackURL: { type: "string" },
        },
      }),
      responses: {
        200: jsonResponse(authSessionRef, "Signed up and signed in"),
        400: problemResponse("Validation failed"),
        409: problemResponse("Email already registered (`email_taken`)"),
        429: rateLimitedResponse,
      },
    },
  },
  "/v1/auth/sign-in/email": {
    post: {
      description: "Sign in with email/password.",
      requestBody: jsonRequest({
        type: "object",
        required: ["email", "password"],
        properties: {
          email: emailField,
          password: { type: "string" },
          rememberMe: { type: "boolean" },
          callbackURL: { type: "string" },
        },
      }),
      responses: {
        200: jsonResponse(authSessionRef, "Signed in"),
        400: problemResponse("Validation failed or `invalid_credentials`"),
        403: problemResponse("Account is not active (`account_inactive`)"),
        429: rateLimitedResponse,
      },
    },
  },
  "/v1/auth/sign-out": {
    post: {
      description: "End the current session and clear the Web session cookie.",
      responses: {
        200: jsonResponse(
          {
            type: "object",
            properties: { success: { type: "boolean" } },
            additionalProperties: true,
          },
          "Signed out",
        ),
      },
    },
  },
  "/v1/auth/get-session": {
    get: {
      description: "Current session for the Web session cookie; returns `null` when signed out.",
      responses: {
        200: jsonResponse(
          {
            anyOf: [
              {
                type: "object",
                required: ["session", "user"],
                additionalProperties: true,
                properties: {
                  session: { type: "object", additionalProperties: true },
                  user: authUserRef,
                },
              },
              { type: "null" },
            ],
          },
          "Current session or null",
        ),
      },
    },
  },
  "/v1/auth/send-verification-email": {
    post: {
      description:
        "Send an email-verification link. The email opens `<APP_URL>/verify-email?token=<token>`; the Web page calls `GET /v1/auth/verify-email?token=<token>`. The token expires in 1 hour; a verified address is not changed again.",
      requestBody: jsonRequest({
        type: "object",
        required: ["email"],
        properties: {
          email: emailField,
          callbackURL: { type: "string" },
        },
      }),
      responses: {
        200: jsonResponse(
          {
            type: "object",
            properties: { status: { type: "boolean" } },
            additionalProperties: true,
          },
          "Verification email request accepted",
        ),
        400: problemResponse("Validation failed"),
        429: rateLimitedResponse,
      },
    },
  },
  "/v1/auth/verify-email": {
    get: {
      description:
        "Verify an email address using the token from the verification link. Returns `{ status: true }` and marks the address verified once; repeated access with a still-valid token (1 hour expiry) also succeeds without changing the address. Invalid or expired tokens return 401; when `callbackURL` is supplied the endpoint redirects instead (302 to `callbackURL`, with `?error=` on failure).",
      parameters: [
        { name: "token", in: "query", required: true, schema: { type: "string" } },
        { name: "callbackURL", in: "query", required: false, schema: { type: "string" } },
      ],
      responses: {
        200: jsonResponse(
          {
            type: "object",
            properties: { status: { type: "boolean" } },
            additionalProperties: true,
          },
          "Email verified",
        ),
        302: { description: "Redirected to `callbackURL` after verification" },
        400: problemResponse("Validation failed"),
        401: problemResponse("Invalid or expired verification token"),
      },
    },
  },
  "/v1/auth/request-password-reset": {
    post: {
      description:
        "Request a password-reset link. Returns the same success response whether the email exists or not. The email opens `<APP_URL>/reset-password?token=<token>`; the Web page submits `POST /v1/auth/reset-password` with `{ token, newPassword }`. The token expires after 1 hour and is consumed on first successful reset.",
      requestBody: jsonRequest({
        type: "object",
        required: ["email"],
        properties: {
          email: emailField,
          redirectTo: { type: "string" },
        },
      }),
      responses: {
        200: jsonResponse(
          {
            type: "object",
            properties: { status: { type: "boolean" } },
            additionalProperties: true,
          },
          "Password reset request accepted",
        ),
        400: problemResponse("Validation failed"),
        429: rateLimitedResponse,
      },
    },
  },
  "/v1/auth/reset-password": {
    post: {
      description:
        "Set a new password using the one-time reset token from the email link (1 hour expiry). Replays or expired tokens return 400.",
      requestBody: jsonRequest({
        type: "object",
        required: ["newPassword", "token"],
        properties: {
          newPassword: passwordField,
          token: { type: "string" },
        },
      }),
      responses: {
        200: jsonResponse(
          {
            type: "object",
            properties: { status: { type: "boolean" } },
            additionalProperties: true,
          },
          "Password updated",
        ),
        400: problemResponse("Validation failed or invalid token"),
      },
    },
  },

  // -------------------------------------------------------------------------
  // OAuth 2.1 provider endpoints (contract §8) — RFC 6749 error bodies
  // -------------------------------------------------------------------------
  "/v1/auth/oauth2/authorize": {
    get: {
      description:
        "Browser authorization endpoint (system browser). Redirects to Web `/login` or `/consent`, or back to `redirect_uri` with `code` and `state`. Unknown client or mismatched `redirect_uri` redirects to `/v1/auth/error?error=invalid_client|invalid_redirect`.",
      parameters: [
        {
          name: "response_type",
          in: "query",
          required: true,
          schema: { type: "string", enum: ["code"] },
        },
        { name: "client_id", in: "query", required: true, schema: { type: "string" } },
        { name: "redirect_uri", in: "query", required: true, schema: { type: "string" } },
        { name: "scope", in: "query", required: false, schema: { type: "string" } },
        { name: "state", in: "query", required: false, schema: { type: "string" } },
        { name: "code_challenge", in: "query", required: true, schema: { type: "string" } },
        {
          name: "code_challenge_method",
          in: "query",
          required: true,
          schema: { type: "string", enum: ["S256"] },
        },
        { name: "resource", in: "query", required: false, schema: { type: "string" } },
      ],
      responses: {
        302: {
          description: "Redirect to login/consent, auth error page, or redirect_uri with code",
        },
      },
    },
  },
  "/v1/auth/oauth2/consent": {
    post: {
      description: "Submit the consent decision from the Web `/consent` page.",
      requestBody: jsonRequest({
        type: "object",
        required: ["accept", "oauth_query"],
        properties: {
          accept: { type: "boolean" },
          oauth_query: { type: "string" },
        },
      }),
      responses: {
        200: jsonResponse(
          {
            type: "object",
            required: ["redirect", "url"],
            additionalProperties: true,
            properties: {
              redirect: { type: "boolean" },
              url: { type: "string" },
            },
          },
          "Consent recorded; `url` is the client redirect (with `code`, or `error=access_denied` when rejected)",
        ),
        400: problemResponse("Validation failed"),
      },
    },
  },
  "/v1/auth/oauth2/token": {
    post: {
      description:
        "Exchange an authorization code or rotate a refresh token. Public native client (`client_id` + PKCE). Requires `application/x-www-form-urlencoded`.",
      requestBody: {
        required: true,
        content: {
          "application/x-www-form-urlencoded": {
            schema: {
              type: "object",
              required: ["grant_type"],
              properties: {
                grant_type: { type: "string", enum: ["authorization_code", "refresh_token"] },
                code: { type: "string" },
                code_verifier: { type: "string" },
                redirect_uri: { type: "string" },
                client_id: { type: "string" },
                refresh_token: { type: "string" },
                scope: { type: "string" },
              },
            },
          },
        },
      },
      responses: {
        200: jsonResponse(oauthTokenResponseRef, "Opaque access token (and rotated refresh token)"),
        400: oauthErrorResponse("RFC 6749 §5.2 error (`invalid_request`, `invalid_grant`, ...)"),
        401: oauthErrorResponse("Client authentication failed (`invalid_client`)"),
        415: {
          description:
            "Non-form content type (contract §8: Phase 1 may normalize to 400 `invalid_request`)",
        },
      },
    },
  },
  "/v1/auth/oauth2/revoke": {
    post: {
      description:
        "Revoke an opaque access or refresh token (RFC 7009). Public native client (`client_id`).",
      requestBody: {
        required: true,
        content: {
          "application/x-www-form-urlencoded": {
            schema: {
              type: "object",
              required: ["token"],
              properties: {
                token: { type: "string" },
                client_id: { type: "string" },
                token_type_hint: { type: "string" },
              },
            },
          },
        },
      },
      responses: {
        200: { description: "Token revoked (or unknown token; RFC 7009 response)" },
        400: oauthErrorResponse("RFC 6749 §5.2 error (`invalid_request`, `invalid_client`, ...)"),
      },
    },
  },
  "/v1/auth/oauth2/userinfo": {
    get: {
      description:
        "Optional OIDC userinfo endpoint (opaque bearer token). Clients use business `/v1/me` instead; without the `openid` scope it returns 400 `invalid_scope`.",
      responses: {
        200: jsonResponse(
          { type: "object", additionalProperties: true },
          "Claims for the token subject",
        ),
        400: oauthErrorResponse("`invalid_scope` when `openid` was not requested"),
        401: oauthErrorResponse("Invalid or expired access token"),
      },
    },
  },

  // -------------------------------------------------------------------------
  // OAuth 2.1 discovery metadata (contract §8)
  // -------------------------------------------------------------------------
  "/v1/auth/.well-known/oauth-authorization-server": {
    get: {
      description: "OAuth 2.1 authorization server metadata (RFC 8414), Web entry.",
      responses: {
        200: jsonResponse(
          { type: "object", additionalProperties: true },
          "Authorization server metadata",
        ),
      },
    },
  },
  "/.well-known/oauth-authorization-server/v1/auth": {
    get: {
      description:
        "OAuth 2.1 authorization server metadata (RFC 8414 path-insertion form), Web entry.",
      responses: {
        200: jsonResponse(
          { type: "object", additionalProperties: true },
          "Authorization server metadata",
        ),
      },
    },
  },
};
