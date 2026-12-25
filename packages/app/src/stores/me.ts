import { signal } from "nsh";
import type { PreparedAvatarImage } from "../avatar-image";
import type { Me } from "../types";
import { createRequestSequence } from "./sequence";

export interface MeLoadOptions {
  getProfile: () => Promise<Me>;
  isCurrent: () => boolean;
  errorText: (error: unknown) => string;
  isUnauthenticated: (error: unknown) => boolean;
  onUnauthenticated: () => void;
  onLoaded?: (profile: Me) => void;
}

export function createMeStore(preferredCityId: string | null) {
  const profile = signal<Me | null>(null);
  const loading = signal(false);
  const error = signal<string | null>(null);
  const editing = signal(false);
  const draftNickname = signal("");
  const draftBio = signal("");
  const originalNickname = signal("");
  const originalBio = signal("");
  const saving = signal(false);
  const saveError = signal<string | null>(null);
  const notice = signal<string | null>(null);
  const avatarFile = signal<(PreparedAvatarImage & { previewUrl: string }) | null>(null);
  const avatarGeneratedSeed = signal<string | null>(null);
  const avatarRemoved = signal(false);
  const avatarPicking = signal(false);
  const verificationSending = signal(false);
  const verificationSent = signal(false);
  const verificationCooldown = signal(0);
  const emailFeedback = signal<"idle" | "sent" | "rate_limited" | "failed">("idle");
  const cityId = signal<string | null>(preferredCityId);
  const profileSequence = createRequestSequence();
  const verificationSequence = createRequestSequence();

  async function load(options: MeLoadOptions): Promise<void> {
    const seq = profileSequence.next();
    loading.set(true);
    error.set(null);
    try {
      const next = await options.getProfile();
      if (!profileSequence.isCurrent(seq) || !options.isCurrent()) return;
      profile.set(next);
      options.onLoaded?.(next);
    } catch (errorValue) {
      if (!profileSequence.isCurrent(seq)) return;
      if (options.isUnauthenticated(errorValue)) {
        options.onUnauthenticated();
        return;
      }
      error.set(options.errorText(errorValue));
    } finally {
      if (profileSequence.isCurrent(seq)) loading.set(false);
    }
  }

  function resetDraft(): void {
    const draft = avatarFile();
    if (draft !== null) URL.revokeObjectURL(draft.previewUrl);
    draftNickname.set("");
    draftBio.set("");
    originalNickname.set("");
    originalBio.set("");
    avatarFile.set(null);
    avatarGeneratedSeed.set(null);
    avatarRemoved.set(false);
  }

  function resetVerification(): void {
    verificationSequence.next();
    verificationSending.set(false);
    verificationSent.set(false);
    verificationCooldown.set(0);
    emailFeedback.set("idle");
  }

  function clearProfile(): void {
    profileSequence.reset();
    profile.set(null);
    loading.set(false);
    error.set(null);
  }

  function reset(): void {
    clearProfile();
    loading.set(false);
    error.set(null);
    editing.set(false);
    resetDraft();
    saving.set(false);
    saveError.set(null);
    notice.set(null);
    avatarPicking.set(false);
    resetVerification();
    cityId.set(null);
  }

  return {
    profile,
    loading,
    error,
    editing,
    draftNickname,
    draftBio,
    originalNickname,
    originalBio,
    saving,
    saveError,
    notice,
    avatarFile,
    avatarGeneratedSeed,
    avatarRemoved,
    avatarPicking,
    verificationSending,
    verificationSent,
    verificationCooldown,
    emailFeedback,
    cityId,
    profileSequence,
    verificationSequence,
    load,
    clearProfile,
    resetDraft,
    resetVerification,
    reset,
  };
}
