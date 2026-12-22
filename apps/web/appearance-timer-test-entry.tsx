import { host, mount } from "nsh";
import { GoMateApp } from "@gomate/app";
import { parseRoute } from "@gomate/app/routes";

/**
 * Test-only entry whose wall clock advances on every read (up to a cap), as
 * `Date.now()` does between reactive effect runs in a browser. Headless
 * tests otherwise freeze the clock at a single instant between timers.
 */
function testEntry() {
  const params = host.params as Record<string, unknown> | undefined;
  const start = typeof params?.start === "string" ? params.start : "/";
  const advance = typeof params?.advance === "number" ? params.advance : 0;
  let reads = 0;
  const base = typeof params?.base === "number" ? params.base : Date.now();
  const now = advance > 0 ? () => base + Math.min(reads++, advance) : undefined;
  return <GoMateApp initialRoute={parseRoute(start) ?? undefined} now={now} />;
}

mount(testEntry);
