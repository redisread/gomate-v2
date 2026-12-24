import { open, type OpenOptions } from "nsh/test";

export const OFF_CAMPAIGN_NOW = Date.parse("2026-06-01T04:00:00.000Z");

/** Keep ordinary mobile headless tests independent from real animation delays. */
export function openDeterministic(entry: string, options: OpenOptions = {}) {
  return open(entry, {
    ...options,
    clock: options.clock ?? { time: OFF_CAMPAIGN_NOW },
  });
}
