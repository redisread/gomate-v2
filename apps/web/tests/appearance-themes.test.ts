import { expect, test } from "nsh/test";
import { GUEST_COLORS } from "@gomate/app/guest-home";
import { guestColorsForTheme } from "@gomate/app/appearance";
import { THEME_TOKENS, themeTokens, type ThemeId } from "@gomate/app/appearance";
import themeFile from "../../../packages/app/theme.json";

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

const CHRISTMAS_LIGHT: Record<string, string> = {
  background: "#F5F9FC",
  foreground: "#17212B",
  card: "#FFFFFF",
  "card-foreground": "#17212B",
  popover: "#FFFFFF",
  "popover-foreground": "#17212B",
  primary: "#C0392B",
  "primary-foreground": "#FFFFFF",
  secondary: "#EAF1F6",
  "secondary-foreground": "#2A3A47",
  muted: "#EEF4F8",
  "muted-foreground": "#5A6B78",
  accent: "#E3F2EA",
  "accent-foreground": "#17212B",
  destructive: "#8A1F2E",
  "destructive-foreground": "#FFFFFF",
  border: "#DCE7EE",
  input: "#6F8594",
  ring: "#C0392B",
  "amber-deep": "#A62F22",
  "amber-line": "#2A7352",
  "amber-soft": "#E3F2EA",
  "amber-border": "#B9DDCB",
  "amber-ink": "#1F5B43",
  "bg-soft": "#EEF4F8",
  "ink-2": "#2A3A47",
  "line-2": "#E4EDF3",
  pink: "#FBDDD7",
  "pink-ink": "#9B2C1F",
  green: "#2A7352",
  "green-soft": "#E3F2EA",
  "deck-1": "#E3EDF5",
  "deck-2": "#D7E5EF",
  overlay: "rgba(15, 30, 45, 0.45)",
};

const CHRISTMAS_DARK: Record<string, string> = {
  background: "#0F1A22",
  foreground: "#E8EEF2",
  card: "#16232D",
  "card-foreground": "#E8EEF2",
  popover: "#16232D",
  "popover-foreground": "#E8EEF2",
  primary: "#F2796B",
  "primary-foreground": "#2A0B06",
  secondary: "#1B2A36",
  "secondary-foreground": "#C6D3DC",
  muted: "#1E2E3B",
  "muted-foreground": "#9DB0BD",
  accent: "#173B2E",
  "accent-foreground": "#DDF0E6",
  destructive: "#E0707F",
  "destructive-foreground": "#2A0B06",
  border: "#2A3D4A",
  input: "#6E8698",
  ring: "#F2796B",
  "amber-deep": "#DB6457",
  "amber-line": "#4FA57F",
  "amber-soft": "#183A28",
  "amber-border": "#2A5A43",
  "amber-ink": "#A9E5C4",
  "bg-soft": "#13202A",
  "ink-2": "#C6D3DC",
  "line-2": "#1E2E3B",
  pink: "#4B2B24",
  "pink-ink": "#FFC4B5",
  green: "#6FD39A",
  "green-soft": "#183A28",
  "deck-1": "#1F2F3C",
  "deck-2": "#273B4A",
  overlay: "rgba(4, 10, 16, 0.60)",
};

test("christmas light and dark match the snow-white / snowy-night palette token for token", () => {
  const warm = themeTokens("warm");
  const christmas = themeTokens("christmas");
  expect(christmas.cssVars.theme).toEqual(warm.cssVars.theme);
  expect(christmas.cssVars.light).toEqual(CHRISTMAS_LIGHT);
  expect(christmas.cssVars.dark).toEqual(CHRISTMAS_DARK);
  // The snowy-night dark table is its own palette, no longer the warm dark one.
  expect(christmas.cssVars.dark["primary"]).not.toBe(warm.cssVars.dark["primary"]);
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

test("christmas light and dark meet every contrast threshold (including the 6 key pairs)", () => {
  for (const scheme of ["light", "dark"] as const) {
    const table = themeTokens("christmas").cssVars[scheme];
    const color = (name: string): string => {
      const value = table[name];
      if (value === undefined) throw new Error(`missing ${scheme} token ${name}`);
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
        throw new Error(`${scheme} ${fg}/${bg} is ${ratio.toFixed(2)}:1, needs ${threshold}:1`);
      }
    }
    expect(CONTRAST_PAIRS.length).toBe(30);
  }
});

test("guest palette derives from the theme light table and preserves warm exactly", () => {
  expect(guestColorsForTheme("warm")).toEqual(GUEST_COLORS);
  const christmas = guestColorsForTheme("christmas");
  expect(Object.keys(christmas).sort()).toEqual(Object.keys(GUEST_COLORS).sort());
  expect(christmas.bg).toBe("#F5F9FC");
  expect(christmas.card).toBe("#FFFFFF");
  expect(christmas.amberSoft).toBe("#E3F2EA");
  expect(christmas.focus).toBe("#A62F22");
  for (const value of Object.values(christmas)) {
    expect(typeof value).toBe("string");
    expect(value.length).toBeGreaterThan(0);
  }
});
