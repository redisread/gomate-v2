import { expect, test } from "nsh/test";
import { avatarSrc, defaultAvatarUrl, randomAvatarSeed } from "@gomate/app/avatar";

const ORIGIN = "https://gomate.test";
// Better Auth's default user id: 32 random [A-Za-z0-9] characters.
const USER_ID = "AbCdEfGhIjKlMnOpQrStUvWxYz012345";
const UUID_USER_ID = "11111111-1111-4111-8111-111111111111";

test("default avatar URL is the public /v1/avatars/<user_id>.svg route", () => {
  expect(defaultAvatarUrl(ORIGIN, USER_ID)).toBe(`${ORIGIN}/v1/avatars/${USER_ID}.svg`);
  expect(defaultAvatarUrl(ORIGIN, UUID_USER_ID)).toBe(`${ORIGIN}/v1/avatars/${UUID_USER_ID}.svg`);
});

test("avatar src falls back to the generated default when avatar_url is null", () => {
  expect(avatarSrc(ORIGIN, USER_ID, null)).toBe(`${ORIGIN}/v1/avatars/${USER_ID}.svg`);
  expect(avatarSrc(ORIGIN, USER_ID, "")).toBe(`${ORIGIN}/v1/avatars/${USER_ID}.svg`);
  expect(avatarSrc(ORIGIN, USER_ID, undefined)).toBe(`${ORIGIN}/v1/avatars/${USER_ID}.svg`);
});

test("avatar src prefers an explicit avatar_url", () => {
  const custom = "https://cdn.example.com/avatars/custom.svg";
  expect(avatarSrc(ORIGIN, USER_ID, custom)).toBe(custom);
});

test("avatar src is null without a user id or avatar_url (initial fallback)", () => {
  expect(avatarSrc(ORIGIN, null, null)).toBeNull();
  expect(avatarSrc(ORIGIN, undefined, null)).toBeNull();
  expect(avatarSrc(ORIGIN, "", null)).toBeNull();
});

test("random avatar seeds are 32 lowercase alphanumeric characters and unique per call", () => {
  const seeds = new Set<string>();
  for (let i = 0; i < 50; i += 1) {
    const seed = randomAvatarSeed();
    expect(seed).toMatch(/^[a-z0-9]{32}$/);
    seeds.add(seed);
  }
  expect(seeds.size).toBe(50);
  const seed = randomAvatarSeed();
  expect(defaultAvatarUrl(ORIGIN, seed)).toBe(`${ORIGIN}/v1/avatars/${seed}.svg`);
  expect(avatarSrc(ORIGIN, USER_ID, defaultAvatarUrl(ORIGIN, seed))).toBe(
    `${ORIGIN}/v1/avatars/${seed}.svg`,
  );
});
