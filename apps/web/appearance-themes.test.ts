import { expect, test } from "nsh/test";
import { GUEST_COLORS } from "@gomate/app/guest-home";
import { guestColorsForTheme } from "@gomate/app/appearance";
import { THEME_TOKENS, themeTokens, type ThemeId } from "@gomate/app/themes";
import themeFile from "../../packages/app/theme.json";

interface ThemeFile {
  cssVars?: {
    theme?: Record<string, string>;
    light?: Record<string, string>;
    dark?: Record<string, string>;
  };
}

const THEME_IDS: ThemeId[] = ["warm", "forest", "sea", "sakura", "christmas"];
const base = themeFile as ThemeFile;

test("every theme has the same token key sets as theme.json (5 / 34 / 34)", () => {
  const baseTheme = base.cssVars?.theme ?? {};
  const baseLight = base.cssVars?.light ?? {};
  expect(Object.keys(baseTheme).sort()).toEqual([
    "radius",
    "radius-card",
    "radius-chip",
    "radius-field",
    "radius-panel",
  ]);
  expect(Object.keys(baseLight).length).toBe(34);
  // theme.json on main is light-only; the dark table mirrors the light key set.
  const expectedDark = [...Object.keys(baseLight)].sort();
  for (const id of THEME_IDS) {
    const tokens = THEME_TOKENS[id];
    expect(Object.keys(tokens.cssVars.theme).sort()).toEqual(Object.keys(baseTheme).sort());
    expect(Object.keys(tokens.cssVars.light).sort()).toEqual(Object.keys(baseLight).sort());
    expect(Object.keys(tokens.cssVars.dark).sort()).toEqual(expectedDark);
    expect(Object.keys(tokens.cssVars.light).length).toBe(34);
    expect(Object.keys(tokens.cssVars.dark).length).toBe(34);
  }
});

test("warm light matches theme.json term for term", () => {
  const warm = themeTokens("warm");
  const baseTheme = base.cssVars?.theme ?? {};
  const baseLight = base.cssVars?.light ?? {};
  for (const key of Object.keys(baseTheme)) {
    expect(warm.cssVars.theme[key]).toBe(baseTheme[key]);
  }
  for (const key of Object.keys(baseLight)) {
    expect(warm.cssVars.light[key]).toBe(baseLight[key]);
  }
});

test("christmas anchors, unchanged status hues and warm dark fallback", () => {
  const warm = themeTokens("warm");
  const christmas = themeTokens("christmas");
  expect(christmas.cssVars.light["background"]).toBe("#F6F4EF");
  expect(christmas.cssVars.light["card"]).toBe("#FFFFFF");
  expect(christmas.cssVars.light["popover"]).toBe("#FFFFFF");
  expect(christmas.cssVars.light["primary"]).toBe("#EAB54B");
  expect(christmas.cssVars.light["primary-foreground"]).toBe("#241A06");
  expect(christmas.cssVars.light["amber-soft"]).toBe("#FBEBC9");
  expect(christmas.cssVars.light["accent"]).toBe("#FBEBC9");
  expect(christmas.cssVars.light["amber-ink"]).toBe("#5C4210");
  // Status colours keep the warm hues; festive red/green stay in decorations.
  for (const key of [
    "destructive",
    "destructive-foreground",
    "green",
    "green-soft",
    "pink",
    "pink-ink",
  ]) {
    expect(christmas.cssVars.light[key]).toBe(warm.cssVars.light[key]);
  }
  // Festive red/green live only in decorations, never in theme tokens.
  for (const value of Object.values(christmas.cssVars.light)) {
    expect(value.toUpperCase()).not.toBe("#C0392B");
    expect(value.toUpperCase()).not.toBe("#2F6B4E");
  }
  expect(christmas.cssVars.dark).toEqual(warm.cssVars.dark);
  expect(christmas.cssVars.theme).toEqual(warm.cssVars.theme);
});

function channel(value: number): number {
  const s = value / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  const match = /^#([0-9a-fA-F]{6})$/.exec(hex.trim());
  if (match === null) throw new Error(`not a hex colour: ${hex}`);
  const raw = match[1]!;
  const r = Number.parseInt(raw.slice(0, 2), 16);
  const g = Number.parseInt(raw.slice(2, 4), 16);
  const b = Number.parseInt(raw.slice(4, 6), 16);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(foreground: string, background: string): number {
  const a = luminance(foreground);
  const b = luminance(background);
  const lighter = Math.max(a, b);
  const darker = Math.min(a, b);
  return (lighter + 0.05) / (darker + 0.05);
}

// The 30 pairs from the palette audit (deliverables/theme-palettes-20261221):
// body/emphasis text 7:1, secondary/accent text 4.5:1, ring/border 3:1.
const CONTRAST_PAIRS: [string, string, number][] = [
  ["foreground", "background", 7],
  ["foreground", "card", 7],
  ["card-foreground", "card", 7],
  ["popover-foreground", "popover", 7],
  ["ink-2", "background", 7],
  ["ink-2", "card", 7],
  ["secondary-foreground", "secondary", 7],
  ["muted-foreground", "background", 4.5],
  ["muted-foreground", "card", 4.5],
  ["muted-foreground", "muted", 4.5],
  ["accent-foreground", "accent", 4.5],
  ["primary-foreground", "primary", 4.5],
  ["primary-foreground", "amber-deep", 4.5],
  ["amber-ink", "background", 4.5],
  ["amber-ink", "card", 4.5],
  ["amber-ink", "amber-soft", 4.5],
  ["destructive", "background", 4.5],
  ["destructive", "card", 4.5],
  ["destructive-foreground", "destructive", 4.5],
  ["pink-ink", "pink", 4.5],
  ["green", "green-soft", 4.5],
  ["green", "background", 4.5],
  ["green", "card", 4.5],
  ["ring", "background", 3],
  ["ring", "card", 3],
  ["ring", "amber-soft", 3],
  ["input", "background", 3],
  ["input", "card", 3],
  ["amber-line", "card", 3],
  ["amber-line", "amber-soft", 3],
];

test("christmas light meets every contrast threshold (including the 6 key pairs)", () => {
  const light = themeTokens("christmas").cssVars.light;
  const color = (name: string): string => {
    const value = light[name];
    if (value === undefined) throw new Error(`missing token ${name}`);
    return value;
  };
  // Steve's explicit key pairs.
  expect(contrast(color("foreground"), color("background"))).toBeGreaterThanOrEqual(7);
  expect(contrast(color("muted-foreground"), color("card"))).toBeGreaterThanOrEqual(4.5);
  expect(contrast(color("ink-2"), color("card"))).toBeGreaterThanOrEqual(4.5);
  expect(contrast(color("primary-foreground"), color("primary"))).toBeGreaterThanOrEqual(4.5);
  expect(contrast(color("destructive"), color("card"))).toBeGreaterThanOrEqual(4.5);
  expect(contrast(color("ring"), color("background"))).toBeGreaterThanOrEqual(3);

  for (const [fg, bg, threshold] of CONTRAST_PAIRS) {
    const ratio = contrast(color(fg), color(bg));
    if (ratio < threshold) {
      throw new Error(`${fg}/${bg} is ${ratio.toFixed(2)}:1, needs ${threshold}:1`);
    }
  }
  expect(CONTRAST_PAIRS.length).toBe(30);
});

test("guest palette derives from the theme light table and preserves warm exactly", () => {
  expect(guestColorsForTheme("warm")).toEqual(GUEST_COLORS);
  const christmas = guestColorsForTheme("christmas");
  expect(Object.keys(christmas).sort()).toEqual(Object.keys(GUEST_COLORS).sort());
  expect(christmas.bg).toBe("#F6F4EF");
  expect(christmas.card).toBe("#FFFFFF");
  expect(christmas.amberSoft).toBe("#FBEBC9");
  expect(christmas.focus).toBe("#D69C2A");
  for (const value of Object.values(christmas)) {
    expect(typeof value).toBe("string");
    expect(value.length).toBeGreaterThan(0);
  }
});
