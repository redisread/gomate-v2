import { expect, test } from "nsh/test";
import {
  APPEARANCE_STORAGE_KEY,
  APPEARANCE_TIMER_MAX_MS,
  appearanceTimerDelay,
  DEFAULT_APPEARANCE,
  normalizeAppearance,
  readCachedAppearance,
  resolveAppearance,
  sameAppearance,
  writeCachedAppearance,
  type AppearancePreference,
  type AppearanceStorage,
} from "@gomate/app/appearance";
import type { AppearanceCampaign } from "@gomate/app/appearance-campaigns";

const FESTIVE_TIME = Date.parse("2026-12-25T04:00:00.000Z");

function memoryStorage(initial: Record<string, string> = {}): AppearanceStorage & {
  data: Record<string, string>;
} {
  const data = { ...initial };
  return {
    data,
    getItem(key: string): string | null {
      return key in data ? data[key]! : null;
    },
    setItem(key: string, value: string): void {
      data[key] = value;
    },
  };
}

test("normalizeAppearance cleans dirty values field by field", () => {
  expect(normalizeAppearance(null)).toEqual(DEFAULT_APPEARANCE);
  expect(normalizeAppearance("warm")).toEqual(DEFAULT_APPEARANCE);
  expect(normalizeAppearance([1, 2])).toEqual(DEFAULT_APPEARANCE);
  expect(normalizeAppearance({})).toEqual(DEFAULT_APPEARANCE);
  expect(
    normalizeAppearance({ theme: "christmas", mode: "light", festive_decorations: false }),
  ).toEqual({
    theme: "warm",
    mode: "light",
    festive_decorations: false,
  });
  expect(
    normalizeAppearance({
      theme: "forest",
      mode: "neon",
      festive_decorations: "no",
      extra_key: 1,
    }),
  ).toEqual({ theme: "forest", mode: "system", festive_decorations: true });
  expect(normalizeAppearance({ festive_decorations: false })).toEqual({
    theme: "warm",
    mode: "system",
    festive_decorations: false,
  });
  expect(normalizeAppearance({ theme: "sakura", mode: "dark", festive_decorations: true })).toEqual(
    {
      theme: "sakura",
      mode: "dark",
      festive_decorations: true,
    },
  );
});

test("sameAppearance compares all three fields", () => {
  expect(sameAppearance(DEFAULT_APPEARANCE, { ...DEFAULT_APPEARANCE })).toBe(true);
  expect(
    sameAppearance(DEFAULT_APPEARANCE, { ...DEFAULT_APPEARANCE, festive_decorations: false }),
  ).toBe(false);
  expect(sameAppearance(DEFAULT_APPEARANCE, { ...DEFAULT_APPEARANCE, theme: "sea" })).toBe(false);
  expect(sameAppearance(DEFAULT_APPEARANCE, { ...DEFAULT_APPEARANCE, mode: "dark" })).toBe(false);
});

test("cached preference round-trips in storage under gm:appearance and tolerates garbage", () => {
  const storage = memoryStorage();
  expect(readCachedAppearance(storage)).toEqual(DEFAULT_APPEARANCE);
  const next: AppearancePreference = {
    theme: "sea",
    mode: "dark",
    festive_decorations: false,
  };
  writeCachedAppearance(next, storage);
  expect(storage.data[APPEARANCE_STORAGE_KEY]).toBe(
    JSON.stringify({ theme: "sea", mode: "dark", festive_decorations: false }),
  );
  expect(readCachedAppearance(storage)).toEqual(next);

  const corrupt = memoryStorage({ [APPEARANCE_STORAGE_KEY]: "{not json" });
  expect(readCachedAppearance(corrupt)).toEqual(DEFAULT_APPEARANCE);
  const dirty = memoryStorage({
    [APPEARANCE_STORAGE_KEY]: JSON.stringify({
      theme: "forest",
      mode: 42,
      festive_decorations: null,
      ignored: true,
    }),
  });
  expect(readCachedAppearance(dirty)).toEqual({
    theme: "forest",
    mode: "system",
    festive_decorations: true,
  });
  // Writing normalizes too.
  writeCachedAppearance(
    {
      theme: "nope",
      mode: "system",
      festive_decorations: false,
    } as unknown as AppearancePreference,
    storage,
  );
  expect(JSON.parse(storage.data[APPEARANCE_STORAGE_KEY]!)).toEqual({
    theme: "warm",
    mode: "system",
    festive_decorations: false,
  });
  expect(readCachedAppearance(null)).toEqual(DEFAULT_APPEARANCE);
});

test("resolveAppearance priority: festive on overrides the user theme with the campaign skin", () => {
  const resolved = resolveAppearance({
    now: FESTIVE_TIME,
    preference: { theme: "forest", mode: "dark", festive_decorations: true },
    reduceMotion: false,
  });
  expect(resolved.themeId).toBe("christmas");
  expect(resolved.mode).toBe("dark");
  expect(resolved.campaign?.id).toBe("christmas-2026");
  expect(resolved.decorations).toEqual(["snow", "santa_hat", "tree", "santa"]);
  expect(resolved.showSnow).toBe(true);
});

test("resolveAppearance: turning festive decorations off withdraws palette and decorations", () => {
  const resolved = resolveAppearance({
    now: FESTIVE_TIME,
    preference: { theme: "sea", mode: "system", festive_decorations: false },
    reduceMotion: false,
  });
  expect(resolved.themeId).toBe("sea");
  expect(resolved.campaign?.id).toBe("christmas-2026");
  expect(resolved.decorations).toEqual([]);
  expect(resolved.showSnow).toBe(false);
});

test("resolveAppearance: outside the window the user theme applies with no decorations", () => {
  for (const now of [
    Date.parse("2026-12-21T15:59:59.999Z"),
    Date.parse("2026-12-25T15:59:59.000Z") + 1,
  ]) {
    const resolved = resolveAppearance({
      now,
      preference: { theme: "sakura", mode: "light", festive_decorations: true },
      reduceMotion: false,
    });
    expect(resolved.themeId).toBe("sakura");
    expect(resolved.campaign).toBeNull();
    expect(resolved.decorations).toEqual([]);
    expect(resolved.showSnow).toBe(false);
  }
  // Window edges are inclusive.
  expect(resolveAppearance({ now: Date.parse("2026-12-21T16:00:00.000Z") }).themeId).toBe(
    "christmas",
  );
  expect(resolveAppearance({ now: Date.parse("2026-12-25T15:59:59.000Z") }).themeId).toBe(
    "christmas",
  );
});

test("resolveAppearance: reduced motion keeps static decorations and drops only snow", () => {
  const resolved = resolveAppearance({
    now: FESTIVE_TIME,
    preference: { ...DEFAULT_APPEARANCE, festive_decorations: true },
    reduceMotion: true,
  });
  expect(resolved.themeId).toBe("christmas");
  expect(resolved.showSnow).toBe(false);
  expect(resolved.decorations).toEqual(["snow", "santa_hat", "tree", "santa"]);
});

test("resolveAppearance: palette:false keeps the user theme while decorations stay", () => {
  const noPalette: AppearanceCampaign = {
    id: "no-palette",
    skin: "christmas",
    title: "测试限定",
    enabled: true,
    startsAt: "2026-12-20T00:00:00.000Z",
    endsAt: "2026-12-30T00:00:00.000Z",
    config: { palette: false, decorations: ["tree"] },
  };
  const resolved = resolveAppearance({
    now: FESTIVE_TIME,
    preference: { theme: "forest", mode: "system", festive_decorations: true },
    reduceMotion: false,
    campaigns: [noPalette],
  });
  expect(resolved.themeId).toBe("forest");
  expect(resolved.decorations).toEqual(["tree"]);
  expect(resolved.showSnow).toBe(false);
});

test("appearanceTimerDelay waits to the boundary, capped at 30 minutes, null after the last one", () => {
  const start = Date.parse("2026-12-21T16:00:00.000Z");
  const end = Date.parse("2026-12-25T15:59:59.000Z");
  expect(appearanceTimerDelay(start - 5000)).toBe(5000);
  expect(appearanceTimerDelay(start)).toBe(APPEARANCE_TIMER_MAX_MS);
  expect(appearanceTimerDelay(end - 60000)).toBe(60001);
  expect(appearanceTimerDelay(end)).toBe(1);
  expect(appearanceTimerDelay(end + 1)).toBeNull();
  expect(APPEARANCE_TIMER_MAX_MS).toBe(30 * 60 * 1000);
});
