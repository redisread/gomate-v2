import { expect, test } from "nsh/test";
import {
  accountAvatarUrl,
  avatarSrc,
  defaultAvatarUrl,
  randomAvatarSeed,
  sessionFromProfile,
} from "@gomate/app/profile";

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

test("loaded profile avatar_url null wins over a stale session image", () => {
  const staleRandom = defaultAvatarUrl(ORIGIN, "a".repeat(32));
  const stalePhoto = `${ORIGIN}/v1/media/avatars/${USER_ID}/0123456789abcdef.png`;
  for (const stale of [staleRandom, stalePhoto]) {
    // The API says default, so neither the me page nor the account card may
    // fall back to an older session snapshot of a random or photo avatar.
    expect(accountAvatarUrl({ avatar_url: null }, stale)).toBeNull();
    expect(avatarSrc(ORIGIN, USER_ID, accountAvatarUrl({ avatar_url: null }, stale))).toBe(
      defaultAvatarUrl(ORIGIN, USER_ID),
    );
    // Before the profile loads, the session snapshot is still the fallback.
    expect(accountAvatarUrl(null, stale)).toBe(stale);
    expect(accountAvatarUrl(undefined, stale)).toBe(stale);
  }
  const savedPhoto = `${ORIGIN}/v1/media/avatars/${USER_ID}/saved.png`;
  expect(accountAvatarUrl({ avatar_url: savedPhoto }, staleRandom)).toBe(savedPhoto);
});

test("session fields mirror a profile's avatar_url into image", () => {
  const savedRandom = defaultAvatarUrl(ORIGIN, "b".repeat(32));
  expect(
    sessionFromProfile({
      user_id: USER_ID,
      email: "linmo@example.com",
      name: "linmo",
      nickname: "林默",
      avatar_url: savedRandom,
    }),
  ).toEqual({
    id: USER_ID,
    email: "linmo@example.com",
    name: "linmo",
    nickname: "林默",
    image: savedRandom,
  });
  expect(
    sessionFromProfile({
      user_id: USER_ID,
      email: "linmo@example.com",
      name: "linmo",
      nickname: "林默",
      avatar_url: null,
    }).image,
  ).toBeNull();
});
