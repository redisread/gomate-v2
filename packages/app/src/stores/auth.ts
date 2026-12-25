import { ApiError } from "@gomate/api-client";
import { signal } from "nsh";
import {
  getActivity,
  getWebSession,
  resetPasswordWithToken,
  signInWithEmail,
  signUpWithEmail,
  verifyEmailToken,
  type AuthResult,
  type WebSession,
} from "../app/api";
import { errorMessage, PHASE2_COPY } from "../core/messages";
import type { AppRuntime, SessionUser } from "../app/runtime";
import { parseRoute, type Route } from "../navigation/routes";
import type { ActivityPublic } from "../core/types";

export type VerifyPhase = "loading" | "success" | "expired" | "invalid" | "missing" | "network";
export type ResetPhase = "missing" | "form" | "success" | "expired" | "invalid";
export type LoginMode = "sign-in" | "sign-up";

export interface AuthStoreOptions {
  runtime: AppRuntime | null;
  route: () => Route;
  navigate: (route: Route) => void;
  loginDestination: (nextPath: string) => Route;
  initialMode?: LoginMode;
  activityCache?: Record<string, ActivityPublic>;
  fetchActivity?: (id: string) => Promise<ActivityPublic>;
  getWebSession?: () => Promise<WebSession | null>;
  signInWithEmail?: (email: string, password: string) => Promise<AuthResult>;
  signUpWithEmail?: (email: string, password: string) => Promise<AuthResult>;
  verifyEmailToken?: (token: string) => Promise<void>;
  resetPasswordWithToken?: (token: string, password: string) => Promise<void>;
  errorText?: (error: unknown) => string;
}

function defaultErrorText(error: unknown): string {
  return error instanceof ApiError ? errorMessage(error.code) : "网络异常，请稍后重试";
}

function isLoginRoute(route: Route): route is Extract<Route, { name: "login" }> {
  return route.name === "login";
}

function isVerifyRoute(route: Route): route is Extract<Route, { name: "verify_email" }> {
  return route.name === "verify_email";
}

function isResetRoute(route: Route): route is Extract<Route, { name: "reset_password" }> {
  return route.name === "reset_password";
}

function phaseText(error: ApiError): string {
  return `${String(error.problem?.title ?? "")} ${String(error.problem?.detail ?? "")}`.toLowerCase();
}

function isExpiredError(error: ApiError): boolean {
  const detail = phaseText(error);
  return (
    error.status === 401 ||
    error.code.toLowerCase().includes("expired") ||
    detail.includes("expired") ||
    detail.includes("过期")
  );
}

function isInvalidError(error: ApiError): boolean {
  return error.status === 404 || error.code.toLowerCase().includes("invalid");
}

export function createAuthStore(options: AuthStoreOptions) {
  const session = signal<SessionUser | null>(null);
  const sessionReady = signal(false);
  const email = signal("");
  const password = signal("");
  const loginBusy = signal(false);
  const loginError = signal<string | null>(null);
  const initialRoute = options.route();
  const loginMode = signal<LoginMode>(
    options.initialMode ?? (isLoginRoute(initialRoute) ? initialRoute.mode : "sign-in"),
  );
  const loginSummary = signal<ActivityPublic | null>(null);

  const verifyPhase = signal<VerifyPhase>("loading");
  const resetToken = signal<string | null>(null);
  const resetPhase = signal<ResetPhase>("missing");
  const resetPasswordValue = signal("");
  const resetConfirmValue = signal("");
  const resetBusy = signal(false);
  const resetError = signal<string | null>(null);

  const activityCache = options.activityCache ?? {};
  const fetchActivity = options.fetchActivity ?? getActivity;
  const getWebSessionValue = options.getWebSession ?? getWebSession;
  const signIn = options.signInWithEmail ?? signInWithEmail;
  const signUp = options.signUpWithEmail ?? signUpWithEmail;
  const verify = options.verifyEmailToken ?? verifyEmailToken;
  const resetPassword = options.resetPasswordWithToken ?? resetPasswordWithToken;
  const formatError = options.errorText ?? defaultErrorText;

  let sessionLoad: Promise<void> | null = null;
  let verifySequence = 0;
  let resetSequence = 0;

  function loadSession(): Promise<void> {
    if (sessionLoad !== null) return sessionLoad;
    sessionLoad = (async () => {
      try {
        session.set(
          options.runtime !== null
            ? await options.runtime.getSession()
            : ((await getWebSessionValue())?.user ?? null),
        );
      } catch {
        // A failed session check leaves the app in its guest state.
      } finally {
        sessionLoad = null;
        sessionReady.set(true);
      }
    })();
    return sessionLoad;
  }

  async function submitLogin(): Promise<void> {
    if (loginBusy()) return;
    const current = options.route();
    const emailValue = email().trim();
    if (emailValue.length === 0 || password().length === 0) {
      loginError.set("请输入邮箱和密码");
      return;
    }
    loginBusy.set(true);
    loginError.set(null);
    try {
      if (options.runtime !== null) {
        if (loginMode() === "sign-up") {
          await options.runtime.signUpWithPassword(emailValue, password());
        } else {
          await options.runtime.signInWithPassword(emailValue, password());
        }
        session.set(await options.runtime.getSession());
        sessionReady.set(true);
        password.set("");
        const nextPath = isLoginRoute(current) ? current.next : "/";
        options.navigate(options.loginDestination(nextPath));
        return;
      }
      const result =
        loginMode() === "sign-up"
          ? await signUp(emailValue, password())
          : await signIn(emailValue, password());
      if (result.user && typeof result.user.id === "string") {
        session.set({
          id: result.user.id,
          email: result.user.email ?? null,
          name: result.user.name ?? null,
          nickname: result.user.nickname ?? null,
        });
        sessionReady.set(true);
      } else {
        void loadSession();
      }
      password.set("");
      const nextPath = isLoginRoute(current) ? current.next : "/";
      options.navigate(options.loginDestination(nextPath));
    } catch (error) {
      loginError.set(formatError(error));
    } finally {
      loginBusy.set(false);
    }
  }

  async function loadLoginSummary(next: Extract<Route, { name: "login" }>): Promise<void> {
    const target = parseActivityRoute(next.next);
    if (target === null) {
      loginSummary.set(null);
      return;
    }
    const cached = activityCache[target.id];
    if (cached !== undefined) {
      loginSummary.set(cached);
      return;
    }
    loginSummary.set(null);
    try {
      const loaded = await fetchActivity(target.id);
      activityCache[target.id] = loaded;
      const current = options.route();
      if (isLoginRoute(current) && current.next === next.next) loginSummary.set(loaded);
    } catch {
      // The summary is optional. The login form still works.
    }
  }

  async function runVerifyEmail(token: string | null): Promise<void> {
    const sequence = ++verifySequence;
    if (token === null || token.length === 0) {
      verifyPhase.set("missing");
      return;
    }
    verifyPhase.set("loading");
    try {
      await verify(token);
      if (sequence !== verifySequence) return;
      verifyPhase.set("success");
    } catch (error) {
      if (sequence !== verifySequence) return;
      if (error instanceof ApiError) {
        if (isExpiredError(error)) verifyPhase.set("expired");
        else if (error.status === 400 || isInvalidError(error)) verifyPhase.set("invalid");
        else verifyPhase.set("network");
      } else {
        verifyPhase.set("network");
      }
    }
  }

  function startResetPassword(token: string | null): void {
    resetSequence += 1;
    resetToken.set(token);
    resetPasswordValue.set("");
    resetConfirmValue.set("");
    resetBusy.set(false);
    resetError.set(null);
    resetPhase.set(token !== null && token.length > 0 ? "form" : "missing");
  }

  async function submitResetPassword(): Promise<void> {
    const token = resetToken();
    if (token === null || token.length === 0 || resetBusy()) return;
    const value = resetPasswordValue();
    const confirmation = resetConfirmValue();
    resetError.set(null);
    if (value.length < 8) {
      resetError.set(PHASE2_COPY.resetTooShort);
      return;
    }
    if (value.length > 128) {
      resetError.set("密码不能超过 128 位");
      return;
    }
    if (value !== confirmation) {
      resetError.set(PHASE2_COPY.resetMismatch);
      return;
    }
    const sequence = resetSequence;
    resetBusy.set(true);
    try {
      await resetPassword(token, value);
      if (sequence !== resetSequence) return;
      resetPasswordValue.set("");
      resetConfirmValue.set("");
      resetPhase.set("success");
    } catch (error) {
      if (sequence !== resetSequence) return;
      if (error instanceof ApiError) {
        if (isExpiredError(error)) resetPhase.set("expired");
        else if (isInvalidError(error)) resetPhase.set("invalid");
        else if (error.status === 400 || error.code.toLowerCase() === "validation_failed") {
          // Replaying a consumed or expired reset token is a validation error.
          resetPhase.set("expired");
        } else {
          resetError.set(formatError(error));
        }
      } else {
        resetError.set("网络异常，请稍后重试");
      }
    } finally {
      if (sequence === resetSequence) resetBusy.set(false);
    }
  }

  function enterRoute(next: Route): void {
    if (isLoginRoute(next)) {
      password.set("");
      loginMode.set(next.mode);
      loginError.set(null);
      void loadLoginSummary(next);
    } else {
      loginSummary.set(null);
    }
    if (isVerifyRoute(next)) void runVerifyEmail(next.token);
    else if (isResetRoute(next)) startResetPassword(next.token);
  }

  return {
    session,
    sessionReady,
    email,
    password,
    loginBusy,
    loginError,
    loginMode,
    loginSummary,
    verifyPhase,
    resetToken,
    resetPhase,
    resetPasswordValue,
    resetConfirmValue,
    resetBusy,
    resetError,
    loadSession,
    submitLogin,
    loadLoginSummary,
    runVerifyEmail,
    startResetPassword,
    submitResetPassword,
    enterRoute,
  };
}

export type AuthStore = ReturnType<typeof createAuthStore>;

function parseActivityRoute(path: string): Extract<Route, { name: "activity" }> | null {
  const route = parseRoute(path);
  return route?.name === "activity" ? route : null;
}
