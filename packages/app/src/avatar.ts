/** Avatar URLs shared by the signed-in app and its tests. */

/** Public API route of the generated winkfold Doodles avatar for a user id. */
export function defaultAvatarUrl(origin: string, userId: string): string {
  return `${origin}/v1/avatars/${encodeURIComponent(userId)}.svg`;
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
