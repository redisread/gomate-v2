// Node test runner guards for the user-theme work (#60): theme-driven React
// surfaces must read tokens instead of literal colours. Run with
// `node --test scripts/source.test.mjs` from apps/web.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const read = (path) => readFileSync(join(repoRoot, path), "utf8");
const HEX = /#[0-9a-fA-F]{3,8}\b/;
const RGB = /\brgba?\(/;

test("theme-driven app surfaces contain no literal colours", () => {
  for (const file of [
    "packages/app/src/guest-home/GuestHome.tsx",
    "packages/app/src/guest-home/GuestCards.tsx",
    "packages/app/src/guest-home/GuestChrome.tsx",
    "packages/app/src/guest-home/GuestDrawPanel.tsx",
    "packages/app/src/appearance/AppearancePage.tsx",
    "packages/app/src/App.tsx",
  ]) {
    const text = read(file);
    assert.equal(HEX.test(text), false, `${file}: hex colour literal`);
    assert.equal(RGB.test(text), false, `${file}: rgb()/rgba() literal`);
  }
});

test("warm-ui colours come from tokens; only the static shadow constants keep rgba", () => {
  const text = read("packages/app/src/appearance/warm-ui.tsx");
  assert.equal(HEX.test(text), false, "warm-ui.tsx: hex colour literal");
  for (const line of text.split("\n")) {
    if (RGB.test(line)) {
      assert.match(line, /^export const WARM_SHADOW_/, `unexpected colour literal: ${line.trim()}`);
    }
  }
  for (const needle of ['token("primary")', 'token("primary-foreground")', 'token("amber-ink")']) {
    assert.ok(text.includes(needle), `warm-ui.tsx should read ${needle}`);
  }
  assert.ok(!text.includes("GUEST_COLORS"), "warm-ui.tsx must not freeze the warm palette");
});

test("guest-home GUEST_COLORS is derived from the warm light theme table", () => {
  const text = read("packages/app/src/guest-home/guest-home.ts");
  assert.match(
    text,
    /export const GUEST_COLORS: GuestColorPalette = guestColorsForTheme\("warm", "light"\)/,
  );
  // No second palette table: only the decorative cover gradients keep hexes.
  for (const line of text.split("\n")) {
    if (/seen|GUEST_COLORS|Bg|background/i.test(line)) {
      assert.equal(HEX.test(line), false, `palette literal: ${line.trim()}`);
    }
  }
});
