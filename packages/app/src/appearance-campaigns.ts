/**
 * Festive appearance schedule, compiled into the client (zero network).
 *
 * Each campaign is a UTC window; the client switches theme and decorations at
 * its boundaries on the device clock. Changing or cancelling a window means
 * shipping a new build. The Christmas window is Beijing time 2026-12-22 00:00
 * through 2026-12-25 23:59 (UTC 2026-12-21T16:00:00Z .. 2026-12-25T15:59:59Z),
 * inclusive on both ends.
 */

import type { ThemeId } from "./themes";

export type FestiveDecoration = "snow" | "santa_hat" | "tree" | "santa";

export interface AppearanceCampaignConfig {
  /** Apply the campaign's palette (false keeps the user's own theme). */
  palette: boolean;
  decorations: FestiveDecoration[];
  params?: {
    snow?: "light" | "heavy";
  };
}

export interface AppearanceCampaign {
  id: string;
  skin: ThemeId;
  /** Shown on the appearance settings page. */
  title: string;
  enabled: boolean;
  /** UTC ISO-8601 instants. */
  startsAt: string;
  endsAt: string;
  config: AppearanceCampaignConfig;
}

export const APPEARANCE_CAMPAIGNS: readonly AppearanceCampaign[] = [
  {
    id: "christmas-2026",
    skin: "christmas",
    title: "圣诞节限定",
    enabled: true,
    startsAt: "2026-12-21T16:00:00.000Z",
    endsAt: "2026-12-25T15:59:59.000Z",
    config: {
      palette: true,
      decorations: ["snow", "santa_hat", "tree", "santa"],
      params: { snow: "light" },
    },
  },
];

interface CampaignWindow {
  campaign: AppearanceCampaign;
  start: number;
  end: number;
}

function enabledWindows(campaigns: readonly AppearanceCampaign[]): CampaignWindow[] {
  const windows: CampaignWindow[] = [];
  for (const campaign of campaigns) {
    if (!campaign.enabled) continue;
    const start = Date.parse(campaign.startsAt);
    const end = Date.parse(campaign.endsAt);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) continue;
    windows.push({ campaign, start, end });
  }
  return windows;
}

/** The campaign in effect at `now` (inclusive `[startsAt, endsAt]`); latest start wins overlaps. */
export function activeAppearanceCampaign(
  now: number = Date.now(),
  campaigns: readonly AppearanceCampaign[] = APPEARANCE_CAMPAIGNS,
): AppearanceCampaign | null {
  let found: CampaignWindow | null = null;
  for (const window of enabledWindows(campaigns)) {
    if (window.start <= now && now <= window.end) {
      if (found === null || window.start >= found.start) found = window;
    }
  }
  return found?.campaign ?? null;
}

/** The earliest enabled campaign that starts after `now`, or null. */
export function nextAppearanceCampaign(
  now: number = Date.now(),
  campaigns: readonly AppearanceCampaign[] = APPEARANCE_CAMPAIGNS,
): AppearanceCampaign | null {
  let found: CampaignWindow | null = null;
  for (const window of enabledWindows(campaigns)) {
    if (window.start > now && (found === null || window.start < found.start)) found = window;
  }
  return found?.campaign ?? null;
}

/**
 * Epoch ms of the next appearance transition after `now`: the end of the
 * active campaign (first inactive ms) or the next campaign's start, whichever
 * comes first; null when nothing else is scheduled.
 */
export function nextAppearanceBoundary(
  now: number = Date.now(),
  campaigns: readonly AppearanceCampaign[] = APPEARANCE_CAMPAIGNS,
): number | null {
  const active = activeAppearanceCampaign(now, campaigns);
  const next = nextAppearanceCampaign(now, campaigns);
  const activeEnd = active === null ? null : Date.parse(active.endsAt) + 1;
  const nextStart = next === null ? null : Date.parse(next.startsAt);
  if (activeEnd === null) return nextStart;
  if (nextStart === null) return activeEnd;
  return Math.min(activeEnd, nextStart);
}
