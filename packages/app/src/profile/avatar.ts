/** Avatar URLs shared by the signed-in app and its tests. */

/** Public API route of a generated winkfold Doodles avatar seed (user id or random seed). */
export function defaultAvatarUrl(origin: string, seed: string): string {
  return `${origin}/v1/avatars/${encodeURIComponent(seed)}.svg`;
}

/**
 * Random 32-character lowercase alphanumeric seed for "随机生成头像" drafts.
 * Previewing seeds is client-local; only saving sends the seed to the API.
 */
export function randomAvatarSeed(): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = new Uint8Array(32);
  const scope = globalThis as unknown as {
    crypto?: { getRandomValues?: (array: Uint8Array) => Uint8Array };
  };
  let out = "";
  if (typeof scope.crypto?.getRandomValues === "function") {
    scope.crypto.getRandomValues(bytes);
    for (const byte of bytes) out += alphabet[byte % alphabet.length];
    return out;
  }
  for (let i = 0; i < 32; i += 1) out += alphabet[Math.floor(Math.random() * alphabet.length)];
  return out;
}

export interface AccountProfileAvatar {
  avatar_url?: string | null;
}

export interface ProfileSessionFields {
  user_id: string;
  email?: string | null;
  name?: string | null;
  nickname?: string | null;
  avatar_url?: string | null;
}

/**
 * Avatar URL for the signed-in account's own surfaces (me page and account
 * card). A loaded `me` profile is authoritative: its `avatar_url: null` means
 * the generated default, never a stale `session.image` from an older avatar.
 * The session value is only a fallback while the profile has not loaded.
 */
export function accountAvatarUrl(
  profile: AccountProfileAvatar | null | undefined,
  sessionImage: string | null | undefined,
): string | null {
  if (profile !== null && profile !== undefined) return profile.avatar_url ?? null;
  return sessionImage ?? null;
}

/**
 * Session user fields derived from a `Me` profile. `image` mirrors
 * `avatar_url` so an older session snapshot never keeps a replaced avatar.
 */
export function sessionFromProfile(profile: ProfileSessionFields): {
  id: string;
  email: string | null;
  name: string | null;
  nickname: string | null;
  image: string | null;
} {
  return {
    id: profile.user_id,
    email: profile.email ?? null,
    name: profile.name ?? null,
    nickname: profile.nickname ?? null,
    image: profile.avatar_url ?? null,
  };
}

/**
 * Avatar image src: the user's `avatar_url` when set, else the generated
 * default keyed by `user_id`; null when neither is known (the avatar keeps its
 * initial fallback).
 */
export function avatarSrc(
  origin: string,
  userId: string | null | undefined,
  avatarUrl: string | null | undefined,
): string | null {
  if (typeof avatarUrl === "string" && avatarUrl.length > 0) return avatarUrl;
  if (typeof userId === "string" && userId.length > 0) return defaultAvatarUrl(origin, userId);
  return null;
}
