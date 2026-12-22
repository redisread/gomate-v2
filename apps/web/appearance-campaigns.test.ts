import { expect, test } from "nsh/test";
import {
  activeAppearanceCampaign,
  APPEARANCE_CAMPAIGNS,
  nextAppearanceBoundary,
  nextAppearanceCampaign,
  type AppearanceCampaign,
} from "@gomate/app/appearance-campaigns";

const CHRISTMAS = APPEARANCE_CAMPAIGNS[0]!;
const START = Date.parse("2026-12-21T16:00:00.000Z");
const END = Date.parse("2026-12-25T15:59:59.000Z");

test("christmas-2026 window is Beijing 2026-12-22 00:00 through 2026-12-25 23:59", () => {
  expect(CHRISTMAS.id).toBe("christmas-2026");
  expect(CHRISTMAS.skin).toBe("christmas");
  expect(CHRISTMAS.title).toBe("圣诞节限定");
  expect(CHRISTMAS.enabled).toBe(true);
  expect(CHRISTMAS.startsAt).toBe("2026-12-21T16:00:00.000Z");
  expect(CHRISTMAS.endsAt).toBe("2026-12-25T15:59:59.000Z");
  expect(CHRISTMAS.config.palette).toBe(true);
  expect(CHRISTMAS.config.decorations).toEqual(["snow", "santa_hat", "tree", "santa"]);
  expect(CHRISTMAS.config.params).toEqual({ snow: "heavy" });
  // UTC+8: 2026-12-22 00:00:00 and 2026-12-25 23:59:59.
  expect(new Date(START + 8 * 3600_000).toISOString().slice(0, 19)).toBe("2026-12-22T00:00:00");
  expect(new Date(END + 8 * 3600_000).toISOString().slice(0, 19)).toBe("2026-12-25T23:59:59");
});

test("active campaign is an inclusive window with 1ms boundaries", () => {
  expect(activeAppearanceCampaign(START - 1)).toBeNull();
  expect(activeAppearanceCampaign(START)?.id).toBe("christmas-2026");
  expect(activeAppearanceCampaign(Date.parse("2026-12-25T04:00:00.000Z"))?.id).toBe(
    "christmas-2026",
  );
  expect(activeAppearanceCampaign(END)?.id).toBe("christmas-2026");
  expect(activeAppearanceCampaign(END + 1)).toBeNull();
});

test("christmas-2026 is already active at Beijing 2026-12-22 00:00 and gone at Beijing 2026-12-26 00:00", () => {
  // Beijing 2026-12-22 00:00:00 = UTC 2026-12-21T16:00:00Z: the window is live now.
  const beijing1222 = Date.parse("2026-12-21T16:00:00.000Z");
  expect(activeAppearanceCampaign(beijing1222)?.id).toBe("christmas-2026");
  expect(activeAppearanceCampaign(beijing1222 + 1)?.id).toBe("christmas-2026");
  // Beijing 2026-12-26 00:00:00 = UTC 2026-12-25T16:00:00Z: the window has ended.
  const beijing1226 = Date.parse("2026-12-25T16:00:00.000Z");
  expect(activeAppearanceCampaign(beijing1226)).toBeNull();
  expect(activeAppearanceCampaign(beijing1226 + 1)).toBeNull();
  // The last active instant is the inclusive end, Beijing 2026-12-25 23:59:59.
  expect(activeAppearanceCampaign(END)?.id).toBe("christmas-2026");
  expect(activeAppearanceCampaign(beijing1226 - 1)).toBeNull();
  // The boundary timer fires 1ms after the inclusive end (Beijing 2026-12-26 00:00:00).
  expect(nextAppearanceBoundary(END)).toBe(END + 1);
  expect(nextAppearanceBoundary(END + 1)).toBeNull();
});

test("disabled and malformed campaigns never take effect", () => {
  const disabled: AppearanceCampaign = { ...CHRISTMAS, id: "off", enabled: false };
  const inverted: AppearanceCampaign = {
    ...CHRISTMAS,
    id: "inverted",
    startsAt: "2026-12-25T15:59:59.000Z",
    endsAt: "2026-12-21T16:00:00.000Z",
  };
  const bad: AppearanceCampaign = { ...CHRISTMAS, id: "bad", startsAt: "not-a-date" };
  expect(activeAppearanceCampaign(START + 1000, [disabled, inverted, bad])).toBeNull();
  expect(nextAppearanceCampaign(START - 1000, [disabled, inverted, bad])).toBeNull();
  expect(nextAppearanceBoundary(START + 1000, [disabled, inverted, bad])).toBeNull();
});

test("overlapping campaigns pick the one that started latest", () => {
  const early: AppearanceCampaign = {
    ...CHRISTMAS,
    id: "early",
    enabled: true,
    startsAt: "2026-12-20T00:00:00.000Z",
    endsAt: "2026-12-31T00:00:00.000Z",
  };
  const late: AppearanceCampaign = {
    ...CHRISTMAS,
    id: "late",
    enabled: true,
    startsAt: "2026-12-24T00:00:00.000Z",
    endsAt: "2026-12-25T00:00:00.000Z",
  };
  expect(activeAppearanceCampaign(START, [early, late])?.id).toBe("early");
  expect(activeAppearanceCampaign(Date.parse("2026-12-24T00:00:00.000Z"), [early, late])?.id).toBe(
    "late",
  );
  expect(activeAppearanceCampaign(Date.parse("2026-12-26T00:00:00.000Z"), [early, late])?.id).toBe(
    "early",
  );
});

test("next campaign is the earliest enabled start after now", () => {
  expect(nextAppearanceCampaign(START - 1)?.id).toBe("christmas-2026");
  expect(nextAppearanceCampaign(START)).toBeNull();
  expect(nextAppearanceCampaign(END)).toBeNull();
  const later: AppearanceCampaign = {
    ...CHRISTMAS,
    id: "spring-later",
    startsAt: "2027-02-01T00:00:00.000Z",
    endsAt: "2027-02-07T00:00:00.000Z",
  };
  const sooner: AppearanceCampaign = {
    ...CHRISTMAS,
    id: "spring-sooner",
    startsAt: "2027-01-01T00:00:00.000Z",
    endsAt: "2027-01-07T00:00:00.000Z",
  };
  expect(nextAppearanceCampaign(START, [later, sooner])?.id).toBe("spring-sooner");
});

test("next boundary is the active end + 1ms or the next start, whichever is first", () => {
  // Before the window: the next start.
  expect(nextAppearanceBoundary(START - 1000)).toBe(START);
  // Inside the window: the first millisecond after the inclusive end.
  expect(nextAppearanceBoundary(START)).toBe(END + 1);
  expect(nextAppearanceBoundary(END)).toBe(END + 1);
  // After the window with nothing else scheduled.
  expect(nextAppearanceBoundary(END + 1)).toBeNull();
  // Overlapping campaign with a later end keeps the active end.
  const long: AppearanceCampaign = {
    ...CHRISTMAS,
    id: "long",
    startsAt: "2026-12-21T16:00:00.000Z",
    endsAt: "2027-01-01T00:00:00.000Z",
  };
  expect(nextAppearanceBoundary(START, [long])).toBe(Date.parse("2027-01-01T00:00:00.000Z") + 1);
  // A following campaign starting sooner than the active end wins.
  const active: AppearanceCampaign = {
    ...CHRISTMAS,
    id: "active",
    startsAt: "2026-12-20T00:00:00.000Z",
    endsAt: "2026-12-31T00:00:00.000Z",
  };
  const next: AppearanceCampaign = {
    ...CHRISTMAS,
    id: "next",
    startsAt: "2026-12-25T00:00:00.000Z",
    endsAt: "2026-12-26T00:00:00.000Z",
  };
  expect(nextAppearanceBoundary(Date.parse("2026-12-24T00:00:00.000Z"), [active, next])).toBe(
    Date.parse("2026-12-25T00:00:00.000Z"),
  );
});
