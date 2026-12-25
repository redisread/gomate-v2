import type { ActivityMember } from "../core/types";

/** Real accounts have no nickname until the profile is edited; render a role fallback. */
export function displayNickname(nickname: string | null | undefined, fallback: string): string {
  const trimmed = (nickname ?? "").trim();
  return trimmed.length > 0 ? trimmed : fallback;
}

export function memberNickname(member: ActivityMember): string {
  return displayNickname(member.nickname, member.role === "host" ? "发起人" : "同行者");
}
