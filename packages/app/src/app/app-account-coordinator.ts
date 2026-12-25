import { Picker } from "nsh";
import { ApiError } from "@gomate/api-client";
import {
  deleteMyAvatar,
  getMe,
  patchMe,
  saveGeneratedAvatar,
  sendVerificationEmail,
  signOutWeb,
  uploadAvatar,
} from "./api";
import type { AppRuntime, SessionUser } from "./runtime";
import { randomAvatarSeed, sessionFromProfile } from "../profile/avatar";
import { prepareAvatarImage, type AvatarImageIssue } from "../profile/avatar-image";
import { ME_COPY } from "../core/messages";
import type { PreferenceStorage } from "../core/preferences";
import type { Route, RouteInput } from "../navigation/routes";
import type { Me } from "../core/types";
import type { SignalBox } from "../screens/access";
import type {
  AppearanceStore,
  ConfirmDialog,
  ConfirmStore,
  DiscoverStore,
  MeStore,
  MessagingStore,
  TripsStore,
} from "../stores";

export interface AppAccountCoordinatorOptions {
  me: MeStore;
  appearance: AppearanceStore;
  confirm: ConfirmStore;
  discover: DiscoverStore;
  messaging: MessagingStore;
  trips: TripsStore;
  session: SignalBox<SessionUser | null>;
  runtime: AppRuntime | null;
  storage: PreferenceStorage | null | undefined;
  route: () => Route;
  navigate: (input: RouteInput) => void;
  clearPreferences: () => void;
  errorText: (error: unknown) => string;
}

export function createAppAccountCoordinator(options: AppAccountCoordinatorOptions) {
  const { me, appearance, confirm, discover, messaging, trips, session, runtime } = options;

  function applyMe(profile: Me): void {
    me.profile.set(profile);
    appearance.adoptServerAppearance(profile);
    const current = session();
    const next = sessionFromProfile(profile);
    if (
      current === null ||
      current.id !== next.id ||
      current.nickname !== next.nickname ||
      current.name !== next.name ||
      current.email !== next.email ||
      (current.image ?? null) !== next.image
    ) {
      session.set(next);
    }
  }

  function avatarIssueText(issue: AvatarImageIssue): string {
    if (issue === "unsupported_type") return ME_COPY.avatarUnsupported;
    if (issue === "decode_failed") return ME_COPY.avatarDecodeFailed;
    return ME_COPY.avatarTooLarge;
  }

  me.configure({
    getProfile: getMe,
    isCurrent: () => options.route().name === "me" && session() !== null,
    errorText: options.errorText,
    isUnauthenticated: (error) => error instanceof ApiError && error.code === "unauthenticated",
    onUnauthenticated: () => {
      session.set(null);
      me.clearProfile();
    },
    onProfile: applyMe,
    uploadAvatar,
    saveGeneratedAvatar,
    deleteAvatar: deleteMyAvatar,
    patchProfile: (input) => patchMe(input),
    avatarErrorText: (error) => {
      if (!(error instanceof ApiError)) return null;
      if (error.code === "payload_too_large") return ME_COPY.avatarTooLarge;
      if (error.code === "validation_failed") return ME_COPY.avatarDecodeFailed;
      return null;
    },
    savedText: ME_COPY.saved,
    sendVerification: () => {
      const email = me.profile()?.email ?? session()?.email ?? null;
      if (email === null || email.length === 0) return Promise.resolve();
      return runtime !== null ? runtime.sendVerificationEmail() : sendVerificationEmail(email);
    },
    isAlreadyVerified: (error) => {
      if (!(error instanceof ApiError)) return false;
      if (error.code === "EMAIL_ALREADY_VERIFIED") return true;
      const issues = error.problem?.errors;
      return (
        Array.isArray(issues) && issues.some((issue) => issue.code === "EMAIL_ALREADY_VERIFIED")
      );
    },
    isRateLimited: (error) => {
      if (!(error instanceof ApiError)) return null;
      if (error.status !== 429 && error.code !== "rate_limited") return null;
      return error.retryAfter ?? 0;
    },
  });

  function loadMe(): Promise<void> {
    return me.reload();
  }
  function profileTextDirty(): boolean {
    return me.profileTextDirty();
  }
  function profileAvatarDirty(): boolean {
    return me.profileAvatarDirty();
  }
  function profileDirty(): boolean {
    return me.profileDirty();
  }
  function resetProfileDraft(): void {
    me.resetDraft();
  }
  function resetEmailVerification(): void {
    me.resetVerification();
  }
  function openProfileEdit(): void {
    me.beginEdit();
    options.appearance.appearanceSyncError.set(null);
  }
  function closeProfileEdit(): void {
    me.closeEdit();
  }
  function requestCloseProfileEdit(): void {
    if (me.saving() || me.avatarPicking()) return;
    if (me.profileDirty()) {
      confirm.open({ kind: "discard_profile" });
      return;
    }
    closeProfileEdit();
  }
  function discardProfileEdit(): void {
    confirm.close();
    closeProfileEdit();
  }
  async function pickProfileAvatar(): Promise<void> {
    if (me.saving() || me.avatarPicking()) return;
    me.saveError.set(null);
    me.notice.set(null);
    me.avatarPicking.set(true);
    try {
      let picked: Awaited<ReturnType<typeof Picker.pickImages>>;
      try {
        picked = await Picker.pickImages({
          multiple: false,
          maxDimension: 512,
          quality: 0.85,
          format: "compatible",
        });
      } catch {
        me.saveError.set(ME_COPY.avatarPickFailed);
        return;
      }
      const image = picked[0];
      if (!image) return;
      const result = await prepareAvatarImage({ file: image.file, size: image.size });
      if (!result.ok) {
        me.saveError.set(avatarIssueText(result.issue));
        return;
      }
      const previewUrl = URL.createObjectURL(result.avatar.blob);
      me.setAvatarFile({ ...result.avatar, previewUrl });
    } finally {
      me.avatarPicking.set(false);
    }
  }
  function resetProfileAvatar(): void {
    if (me.saving() || me.avatarPicking()) return;
    me.saveError.set(null);
    me.notice.set(null);
    me.resetAvatar();
  }
  function rollProfileAvatar(): void {
    if (me.saving() || me.avatarPicking()) return;
    me.saveError.set(null);
    me.notice.set(null);
    const current = me.avatarGeneratedSeed();
    let seed = randomAvatarSeed();
    while (seed === current) seed = randomAvatarSeed();
    me.rollAvatar(seed);
  }
  function saveProfile(): Promise<void> {
    return me.save();
  }
  function sendEmailVerification(): Promise<void> {
    return me.sendVerificationConfigured();
  }
  function requestSignOut(): void {
    if (messaging.localLifecycle.current() === null) {
      confirm.open({ kind: "signout" });
      return;
    }
    void messaging.localLifecycle.signOutDialog().then((dialog: ConfirmDialog | null) => {
      if (dialog !== null) confirm.open(dialog);
    });
  }
  async function signOut(): Promise<void> {
    if (discover.busy()) return;
    discover.busy.set(true);
    discover.pendingKind.set("signout");
    me.saveError.set(null);
    me.notice.set(null);
    confirm.close();
    const client = messaging.localLifecycle.pauseCurrent();
    try {
      if (runtime !== null) await runtime.signOut();
      else await signOutWeb();
      await messaging.localLifecycle.release();
      session.set(null);
      messaging.resetPrivateState();
      options.clearPreferences();
      me.cityId.set(null);
      me.profile.set(null);
      me.editing.set(false);
      me.resetDraft();
      me.resetVerification();
      trips.reset();
      if (runtime !== null)
        options.navigate({ name: "discover", cityId: null, type: null, tagIds: [] });
    } catch {
      messaging.localLifecycle.resumeIfCurrent(client);
      me.saveError.set(ME_COPY.signOutFailed);
    } finally {
      discover.busy.set(false);
      discover.pendingKind.set(null);
    }
  }

  return {
    applyMe,
    loadMe,
    profileTextDirty,
    profileAvatarDirty,
    profileDirty,
    resetProfileDraft,
    resetEmailVerification,
    openProfileEdit,
    requestCloseProfileEdit,
    discardProfileEdit,
    pickProfileAvatar,
    resetProfileAvatar,
    rollProfileAvatar,
    saveProfile,
    sendEmailVerification,
    requestSignOut,
    signOut,
  };
}

export type AppAccountCoordinator = ReturnType<typeof createAppAccountCoordinator>;
