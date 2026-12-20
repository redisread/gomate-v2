import { host, mount } from "nsh";
import { GoMateApp } from "@gomate/app";
import { parseRoute } from "@gomate/app/routes";

const USER = { id: "u-me", email: "linmo@example.com", name: "林默", nickname: "林默" };

/**
 * Test-only entry for the narrow mobile gestures (#50): opens the shared app
 * with a stub native runtime so the phone-host gesture gate is active, at the
 * route given through `host.params.start`.
 */
function gesturesTestEntry() {
  const params = host.params as Record<string, unknown> | undefined;
  const start = typeof params?.start === "string" ? params.start : "/";
  let user: typeof USER | null = params?.signedIn === false ? null : USER;
  const runtime = {
    apiBase: typeof params?.api_base === "string" ? params.api_base : "https://gomate.test",
    webBase: "https://gomate.test",
    accessToken: () => (user === null ? null : "test-access-token"),
    refreshAccessToken: async () => null,
    onUnauthorized: () => {
      user = null;
    },
    getSession: async () => user,
    signInWithPassword: async () => {
      user = USER;
    },
    signUpWithPassword: async () => {
      user = USER;
    },
    signOut: async () => {
      user = null;
    },
    sendVerificationEmail: async () => {},
  };
  return <GoMateApp initialRoute={parseRoute(start) ?? undefined} runtime={runtime} />;
}

mount(gesturesTestEntry);
