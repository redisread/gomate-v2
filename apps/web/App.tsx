import { host, lifecycle, mount, network, platform } from "nsh";
import { GoMateApp } from "@gomate/app";
import { createWebLocalStoreHost } from "@gomate/app/local-store";
import { createPlatformHost, type PlatformOs } from "@gomate/app/platform";
import { bootstrapAppearance } from "@gomate/app/appearance";
import { resolvePreferenceStorage } from "@gomate/app/preferences";

// Apply the synchronously cached appearance (Web Storage) before the first
// frame so a saved dark or non-warm theme does not flash warm paper while the
// runtime effects run (#60).
bootstrapAppearance();
const localStore = createWebLocalStoreHost();
const platformHost = createPlatformHost({
  os: platform.os as PlatformOs,
  version: platform.version,
  params: host.params as Record<string, unknown> | undefined,
  localStore,
  storage: resolvePreferenceStorage(),
  sessionStorage: resolvePreferenceStorage("session"),
  lifecycle: () => lifecycle(),
  networkOnline: () => network().online,
});

function WebApp() {
  return <GoMateApp platform={platformHost} />;
}

mount(WebApp);
