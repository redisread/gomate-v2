import { signal } from "nsh";
import type { PreparedAvatarImage } from "../profile/avatar-image";
import { ME_COPY } from "../core/messages";
import type { Me } from "../core/types";
import { createRequestSequence } from "./sequence";

export interface MeLoadOptions {
  getProfile: () => Promise<Me>;
  isCurrent: () => boolean;
  errorText: (error: unknown) => string;
  isUnauthenticated: (error: unknown) => boolean;
  onUnauthenticated: () => void;
  onLoaded?: (profile: Me) => void;
}

export interface VerificationOptions {
  send: () => Promise<void>;
  isAlreadyVerified: (error: unknown) => boolean;
  reloadProfile: () => Promise<Me>;
  onProfile: (profile: Me) => void;
  isRateLimited: (error: unknown) => number | null;
}

export interface ProfileSaveOptions {
  getProfile: () => Me | null;
  uploadAvatar: (blob: Blob, fileName: string) => Promise<Me>;
  saveGeneratedAvatar: (seed: string) => Promise<Me>;
  deleteAvatar: () => Promise<Me>;
  patchProfile: (input: { nickname: string; bio: string | null }) => Promise<Me>;
  onProfile: (profile: Me) => void;
  isUnauthenticated: (error: unknown) => boolean;
  onUnauthenticated: () => void;
  errorText: (error: unknown) => string;
  avatarErrorText?: (error: unknown) => string | null;
  savedText: string;
}

export interface AppearanceSyncOptions {
  userId: string;
  currentUserId: () => string | null;
  getProfile: () => Promise<Me>;
  getAppearance: (profile: Me) => unknown;
  currentAppearance: () => unknown;
  isSameAppearance: (current: unknown, next: unknown) => boolean;
  applyAppearance: (appearance: unknown) => void;
  persistAppearance: (appearance: unknown) => void;
}

export interface MeStoreOptions {
  getProfile: () => Promise<Me>;
  isCurrent: () => boolean;
  errorText: (error: unknown) => string;
  isUnauthenticated: (error: unknown) => boolean;
  onUnauthenticated: () => void;
  onProfile: (profile: Me) => void;
  uploadAvatar: (blob: Blob, fileName: string) => Promise<Me>;
  saveGeneratedAvatar: (seed: string) => Promise<Me>;
  deleteAvatar: () => Promise<Me>;
  patchProfile: (input: { nickname: string; bio: string | null }) => Promise<Me>;
  avatarErrorText?: (error: unknown) => string | null;
  savedText: string;
  sendVerification: () => Promise<void>;
  isAlreadyVerified: (error: unknown) => boolean;
  isRateLimited: (error: unknown) => number | null;
}

export type MeStore = ReturnType<typeof createMeStore>;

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
  let configured: MeStoreOptions | null = null;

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

  async function sendVerification(options: VerificationOptions): Promise<void> {
    if (verificationSending() || verificationCooldown() > 0) return;
    const seq = verificationSequence.next();
    verificationSending.set(true);
    try {
      await options.send();
      if (!verificationSequence.isCurrent(seq)) return;
      verificationSent.set(true);
      verificationCooldown.set(60);
      emailFeedback.set("sent");
    } catch (errorValue) {
      if (!verificationSequence.isCurrent(seq)) return;
      if (options.isAlreadyVerified(errorValue)) {
        try {
          const next = await options.reloadProfile();
          if (!verificationSequence.isCurrent(seq)) return;
          options.onProfile(next);
          emailFeedback.set("sent");
        } catch {
          emailFeedback.set("failed");
        }
      } else {
        const retryAfter = options.isRateLimited(errorValue);
        if (retryAfter !== null) {
          emailFeedback.set("rate_limited");
          if (retryAfter > 0) verificationCooldown.set(retryAfter);
        } else {
          emailFeedback.set("failed");
        }
      }
    } finally {
      if (verificationSequence.isCurrent(seq)) verificationSending.set(false);
    }
  }

  function clearProfile(): void {
    profileSequence.reset();
    profile.set(null);
    loading.set(false);
    error.set(null);
  }

  function profileTextDirty(): boolean {
    return draftNickname() !== originalNickname() || draftBio() !== originalBio();
  }

  function profileAvatarDirty(): boolean {
    return avatarFile() !== null || avatarGeneratedSeed() !== null || avatarRemoved();
  }

  function profileDirty(): boolean {
    return profileTextDirty() || profileAvatarDirty();
  }

  function beginEdit(): void {
    const current = profile();
    if (current === null || saving() || avatarPicking()) return;
    const nickname = current.nickname ?? "";
    const bio = current.bio ?? "";
    resetDraft();
    draftNickname.set(nickname);
    draftBio.set(bio);
    originalNickname.set(nickname);
    originalBio.set(bio);
    saveError.set(null);
    notice.set(null);
    editing.set(true);
  }

  function closeEdit(): void {
    editing.set(false);
    saveError.set(null);
    resetDraft();
  }

  function setAvatarFile(next: PreparedAvatarImage & { previewUrl: string }): void {
    const previous = avatarFile();
    if (previous !== null) URL.revokeObjectURL(previous.previewUrl);
    avatarFile.set(next);
    avatarGeneratedSeed.set(null);
    avatarRemoved.set(false);
  }

  function resetAvatar(): void {
    const draft = avatarFile();
    if (draft !== null) URL.revokeObjectURL(draft.previewUrl);
    avatarFile.set(null);
    avatarGeneratedSeed.set(null);
    avatarRemoved.set((profile()?.avatar_url ?? null) !== null);
  }

  function rollAvatar(seed: string): void {
    const draft = avatarFile();
    if (draft !== null) URL.revokeObjectURL(draft.previewUrl);
    avatarFile.set(null);
    avatarGeneratedSeed.set(seed);
    avatarRemoved.set(false);
  }

  async function saveProfile(options: ProfileSaveOptions): Promise<void> {
    if (saving() || avatarPicking() || !profileDirty()) return;
    saveError.set(null);
    notice.set(null);
    const textDirty = profileTextDirty();
    const pendingAvatar = avatarFile();
    const pendingGeneratedSeed = avatarGeneratedSeed();
    const pendingRemoval = avatarRemoved();
    let nickname = "";
    let bio: string | null = null;
    if (textDirty) {
      nickname = draftNickname().trim();
      const bioRaw = draftBio();
      bio = bioRaw.trim().length === 0 ? null : bioRaw;
      if (nickname.length < 1) {
        saveError.set("昵称不能为空");
        return;
      }
      if (nickname.length > 30) {
        saveError.set("昵称不能超过 30 字");
        return;
      }
      if (bio !== null && bio.length > 200) {
        saveError.set("简介不能超过 200 字");
        return;
      }
    }
    saving.set(true);
    try {
      try {
        if (pendingAvatar !== null) {
          const updated = await options.uploadAvatar(pendingAvatar.blob, pendingAvatar.fileName);
          options.onProfile(updated);
          URL.revokeObjectURL(pendingAvatar.previewUrl);
          avatarFile.set(null);
          avatarGeneratedSeed.set(null);
          avatarRemoved.set(false);
        } else if (pendingGeneratedSeed !== null) {
          const updated = await options.saveGeneratedAvatar(pendingGeneratedSeed);
          options.onProfile(updated);
          avatarGeneratedSeed.set(null);
          avatarRemoved.set(false);
        } else if (pendingRemoval) {
          const updated = await options.deleteAvatar();
          options.onProfile(updated);
          avatarRemoved.set(false);
        }
      } catch (errorValue) {
        if (options.isUnauthenticated(errorValue)) throw errorValue;
        const avatarMessage = options.avatarErrorText?.(errorValue);
        if (avatarMessage !== undefined && avatarMessage !== null) {
          saveError.set(avatarMessage);
          return;
        }
        throw errorValue;
      }
      if (textDirty) options.onProfile(await options.patchProfile({ nickname, bio }));
      editing.set(false);
      resetDraft();
      saveError.set(null);
      notice.set(options.savedText);
    } catch (errorValue) {
      if (options.isUnauthenticated(errorValue)) {
        options.onUnauthenticated();
        profile.set(null);
        editing.set(false);
        resetDraft();
      } else {
        saveError.set(options.errorText(errorValue));
      }
    } finally {
      saving.set(false);
    }
  }

  async function syncAppearance(options: AppearanceSyncOptions): Promise<void> {
    if (options.currentUserId() !== options.userId) return;
    try {
      const nextProfile = await options.getProfile();
      if (options.currentUserId() !== options.userId) return;
      const next = options.getAppearance(nextProfile);
      if (next === null || next === undefined) return;
      if (!options.isSameAppearance(options.currentAppearance(), next)) {
        options.applyAppearance(next);
      }
      options.persistAppearance(next);
    } catch {
      // Offline or failed: keep the cached preference silently.
    }
  }

  function configure(options: MeStoreOptions): void {
    configured = options;
  }

  async function reload(): Promise<void> {
    const options = configured;
    if (options === null) return;
    await load({
      getProfile: options.getProfile,
      isCurrent: options.isCurrent,
      errorText: options.errorText,
      isUnauthenticated: options.isUnauthenticated,
      onUnauthenticated: options.onUnauthenticated,
      onLoaded: options.onProfile,
    });
  }

  async function save(): Promise<void> {
    const options = configured;
    if (options === null) return;
    await saveProfile({
      getProfile: profile,
      uploadAvatar: options.uploadAvatar,
      saveGeneratedAvatar: options.saveGeneratedAvatar,
      deleteAvatar: options.deleteAvatar,
      patchProfile: options.patchProfile,
      onProfile: options.onProfile,
      isUnauthenticated: options.isUnauthenticated,
      onUnauthenticated: options.onUnauthenticated,
      errorText: options.errorText,
      avatarErrorText: options.avatarErrorText,
      savedText: options.savedText,
    });
  }

  async function sendVerificationConfigured(): Promise<void> {
    const options = configured;
    const email = profile()?.email;
    if (options === null || email === null || email === undefined || email.length === 0) return;
    await sendVerification({
      send: options.sendVerification,
      isAlreadyVerified: options.isAlreadyVerified,
      reloadProfile: options.getProfile,
      onProfile: options.onProfile,
      isRateLimited: options.isRateLimited,
    });
  }

  function saveDisabled(): boolean {
    return !profileDirty() || saving() || avatarPicking();
  }

  function avatarPreview(getDefaultUrl: (seed: string) => string): string | null {
    const draft = avatarFile();
    if (draft !== null) return draft.previewUrl;
    const seed = avatarGeneratedSeed();
    if (seed !== null) return getDefaultUrl(seed);
    if (avatarRemoved()) return null;
    return profile()?.avatar_url ?? null;
  }

  function avatarResetVisible(): boolean {
    if (avatarFile() !== null || avatarGeneratedSeed() !== null) return true;
    if (avatarRemoved()) return false;
    return (profile()?.avatar_url ?? null) !== null;
  }

  function emailNoteText(): string {
    const feedback = emailFeedback();
    if (feedback === "sent") return ME_COPY.verificationSent;
    if (feedback === "rate_limited") return ME_COPY.verificationRateLimited;
    if (feedback === "failed") return ME_COPY.verificationFailed;
    return ME_COPY.unverifiedNote;
  }

  function emailNoteIsError(): boolean {
    const feedback = emailFeedback();
    return feedback === "rate_limited" || feedback === "failed";
  }

  function verificationLinkDisabled(): boolean {
    return verificationSending() || verificationCooldown() > 0;
  }

  function verificationLinkLabel(): string {
    if (verificationSending()) return ME_COPY.verificationSending;
    const seconds = verificationCooldown();
    if (seconds > 0) return ME_COPY.verificationCooldown(seconds);
    return verificationSent() ? ME_COPY.resendVerification : ME_COPY.sendVerification;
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
    profileTextDirty,
    profileAvatarDirty,
    profileDirty,
    beginEdit,
    closeEdit,
    setAvatarFile,
    resetAvatar,
    rollAvatar,
    saveProfile,
    sendVerification,
    syncAppearance,
    configure,
    reload,
    save,
    sendVerificationConfigured,
    saveDisabled,
    avatarPreview,
    avatarResetVisible,
    emailNoteText,
    emailNoteIsError,
    verificationLinkDisabled,
    verificationLinkLabel,
    resetDraft,
    resetVerification,
    reset,
  };
}
