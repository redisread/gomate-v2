import { host, mount } from "nsh";
import { GoMateApp } from "@gomate/app";
import { parseRoute } from "@gomate/app/routes";

/** Test-only entry: the headless Web runner cannot set the page address, so tests pass the route. */
function testEntry() {
  const params = host.params as Record<string, unknown> | undefined;
  const start = typeof params?.start === "string" ? params.start : "/";
  const now = typeof params?.now === "number" ? params.now : undefined;
  return (
    <GoMateApp
      initialRoute={parseRoute(start) ?? undefined}
      now={now === undefined ? undefined : () => now}
    />
  );
}

mount(testEntry);
