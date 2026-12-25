import { signal } from "nsh";
import { ACTION_COPY, actionCopy, ME_COPY } from "../core/messages";

export type ConfirmDialog =
  | { kind: "leave" }
  | { kind: "confirm" }
  | { kind: "cancel" }
  | { kind: "remove"; userId: string; nickname: string }
  | { kind: "signout" }
  | { kind: "signout_unsent"; count: number }
  | { kind: "discard_profile" };

export interface ConfirmActions {
  leave: () => Promise<void>;
  confirm: () => Promise<void>;
  cancel: () => Promise<void>;
  removeMember: (userId: string, nickname: string) => Promise<void>;
  signOut: () => Promise<void>;
  discardProfile: () => void;
}

export interface ConfirmStoreOptions {
  isBusy: () => boolean;
  profileTextDirty: () => boolean;
  profileAvatarDirty: () => boolean;
  actions: ConfirmActions;
}

export function createConfirmStore(options: ConfirmStoreOptions) {
  const dialog = signal<ConfirmDialog | null>(null);

  function open(next: ConfirmDialog): void {
    if (options.isBusy()) return;
    dialog.set(next);
  }
  function close(): void {
    dialog.set(null);
  }
  function title(): string {
    const current = dialog();
    if (current === null) return "";
    if (current.kind === "leave") return ACTION_COPY.leaveTitle;
    if (current.kind === "confirm") return ACTION_COPY.confirmTitle;
    if (current.kind === "cancel") return ACTION_COPY.cancelTitle;
    if (current.kind === "signout") return ME_COPY.signOutTitle;
    if (current.kind === "signout_unsent") return "还有消息没发出去";
    if (current.kind === "discard_profile") return ME_COPY.discardTitle;
    return actionCopy(ACTION_COPY.removeTitle, { nickname: current.nickname });
  }
  function body(): string {
    const current = dialog();
    if (current === null) return "";
    if (current.kind === "leave") return ACTION_COPY.leaveBody;
    if (current.kind === "confirm") return ACTION_COPY.confirmBody;
    if (current.kind === "cancel") return ACTION_COPY.cancelBody;
    if (current.kind === "signout") return ME_COPY.signOutBody;
    if (current.kind === "signout_unsent") {
      return `还有 ${current.count} 条消息正在排队发送，现在退出登录会一并清空，确定要退吗？`;
    }
    if (current.kind === "discard_profile") {
      const avatarChanged = options.profileAvatarDirty();
      const textChanged = options.profileTextDirty();
      if (avatarChanged && textChanged) return ME_COPY.discardAvatarAndTextBody;
      if (avatarChanged) return ME_COPY.discardAvatarBody;
      return ME_COPY.discardBody;
    }
    return ACTION_COPY.removeBody;
  }
  function actionLabel(): string {
    const current = dialog();
    if (current === null) return "";
    if (current.kind === "leave") return ACTION_COPY.leaveConfirm;
    if (current.kind === "confirm") return ACTION_COPY.confirmAction;
    if (current.kind === "cancel") return ACTION_COPY.cancelAction;
    if (current.kind === "signout") return ME_COPY.signOutConfirm;
    if (current.kind === "signout_unsent") return "仍要退出";
    if (current.kind === "discard_profile") return ME_COPY.discardConfirm;
    return ACTION_COPY.removeAction;
  }
  function cancelLabel(): string {
    const current = dialog();
    if (current === null) return "";
    if (current.kind === "leave") return ACTION_COPY.leaveCancel;
    if (current.kind === "confirm") return ACTION_COPY.confirmCancel;
    if (current.kind === "cancel") return ACTION_COPY.cancelCancel;
    if (current.kind === "signout" || current.kind === "signout_unsent")
      return ME_COPY.signOutCancel;
    if (current.kind === "discard_profile") return ME_COPY.discardCancel;
    return ACTION_COPY.removeCancel;
  }
  function run(): void {
    const current = dialog();
    if (current === null || options.isBusy()) return;
    if (current.kind === "leave") void options.actions.leave();
    else if (current.kind === "confirm") void options.actions.confirm();
    else if (current.kind === "cancel") void options.actions.cancel();
    else if (current.kind === "signout" || current.kind === "signout_unsent") {
      void options.actions.signOut();
    } else if (current.kind === "discard_profile") options.actions.discardProfile();
    else void options.actions.removeMember(current.userId, current.nickname);
  }

  return {
    dialog,
    open,
    close,
    title,
    body,
    actionLabel,
    cancelLabel,
    run,
  };
}

export type ConfirmStore = ReturnType<typeof createConfirmStore>;
