/**
 * Offline fixture for `test/narrow-gestures-ios.test.tsx` (#50): the narrow
 * phone layout of the shared `GoMateApp` on the iOS simulator with real
 * touches. The fake runtime and `host.params` keep it off real modules, the
 * preview API and D1; `network` responses come from the test file.
 */

import { host, mount, safeArea, View } from "nsh";
import { GoMateApp } from "@gomate/app";
import { parseRoute } from "@gomate/app/routes";

const USER = { id: "u-me", email: "linmo@example.com", name: "林默", nickname: "林默" };

function narrowGesturesShowcase() {
  const params = host.params as Record<string, unknown> | undefined;
  const start = typeof params?.start === "string" ? params.start : "/";
  let user: typeof USER | null = params?.signedIn === false ? null : USER;
  const runtime = {
    apiBase:
      typeof params?.api_base === "string"
        ? params.api_base
        : "https://gomate-v2-api-preview.wujiahong2013.workers.dev",
    webBase: "https://gomate-v2-api-preview.wujiahong2013.workers.dev",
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
  return (
    <View class="flex-1">
      <View
        class="flex-1 bg-background"
        style={{
          paddingTop: safeArea().top,
          paddingBottom: safeArea().bottom,
          paddingLeft: safeArea().left,
          paddingRight: safeArea().right,
        }}
      >
        <GoMateApp initialRoute={parseRoute(start) ?? undefined} runtime={runtime} />
      </View>
      {/* Test-only anchor: `app.drag` starts at a view's middle, and this
          box-none strip lets the simulator test put a real finger down at
          x = 18, inside the left-edge swipe zone, without covering the app. */}
      <View
        testID="edge-swipe-anchor"
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          bottom: 0,
          width: 36,
          pointerEvents: "box-none",
        }}
      />
    </View>
  );
}

mount(narrowGesturesShowcase);
