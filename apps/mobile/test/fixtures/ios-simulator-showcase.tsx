/**
 * Offline showcase fixture for `test/ios-simulator-screenshots.test.tsx`.
 *
 * Mounts the shared `GoMateApp` with a fake runtime so the screenshot test
 * never reaches real native modules, the preview API, or D1. The test file
 * supplies fixed API responses through `open(..., { network })`; `host.params`
 * selects whether the fixture starts signed in or as a guest.
 *
 * This entry only uses options a real `--target ios` run supports (no
 * `modules`, `width`/`height`, `url` or `host.handlers`), so the same file runs
 * headless and on the iOS Simulator.
 */

import { host, mount, safeArea, View } from "nsh";
import { GoMateApp } from "@gomate/app";

const ME = {
  id: "u-me",
  email: "linmo@example.com",
  name: "林默",
  nickname: "林默",
};

const ACCESS_TOKEN = "fixture-access-token";

function showcase() {
  const params = host.params as Record<string, unknown> | undefined;
  const mode = typeof params?.mode === "string" ? params.mode : "signedIn";
  const signedIn = mode !== "guest";

  const runtime = {
    apiBase: "https://gomate-v2-api-preview.wujiahong2013.workers.dev",
    webBase: "https://gomate-v2-web-preview.wujiahong2013.workers.dev",
    accessToken: () => (signedIn ? ACCESS_TOKEN : null),
    refreshAccessToken: async () => (signedIn ? ACCESS_TOKEN : null),
    onUnauthorized: () => undefined,
    getSession: async () => (signedIn ? ME : null),
    signIn: () => undefined,
    signOut: async () => undefined,
    sendVerificationEmail: async () => undefined,
  };

  return (
    <View
      class="flex-1 bg-background"
      style={{
        paddingTop: safeArea().top,
        paddingBottom: safeArea().bottom,
        paddingLeft: safeArea().left,
        paddingRight: safeArea().right,
      }}
    >
      <GoMateApp runtime={runtime} />
    </View>
  );
}

mount(showcase);
