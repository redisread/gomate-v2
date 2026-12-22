import { host, mount, signal } from "nsh";
import { GoMateApp } from "@gomate/app";
import { createMemoryLocalStoreHost, createWebLocalStoreHost } from "@gomate/app/local-store";
import { parseRoute } from "@gomate/app/routes";

const testOnline = signal(true);
host.on<boolean>("online", (value) => {
  testOnline.set(value !== false);
});

/** Test-only entry for the local-first app flows: injects the in-memory local store host. */
function testEntry() {
  const params = host.params as Record<string, unknown> | undefined;
  const start = typeof params?.start === "string" ? params.start : "/";
  const networkOverride = params?.networkOverride === true;
  const webStore = params?.store === "web";
  const now = typeof params?.now === "number" ? params.now : undefined;
  const localStore = webStore ? createWebLocalStoreHost() : createMemoryLocalStoreHost();
  return (
    <GoMateApp
      initialRoute={parseRoute(start) ?? undefined}
      now={now === undefined ? undefined : () => now}
      localStore={localStore}
      {...(networkOverride ? { networkOnline: () => testOnline() } : {})}
    />
  );
}

mount(testEntry);
