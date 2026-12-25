import { activityShareUrl } from "../app/api";
import { ACTION_COPY, POSTER_COPY } from "../core/messages";
import {
  buildActivityPoster,
  buildPlacePoster,
  canPosterActivity,
  placeShareUrl,
  type PosterModel,
} from "../poster/poster";
import {
  posterCopy,
  posterSave,
  posterShare,
  type PosterArtifact,
  type PosterExportHost,
} from "../poster/poster-export";
import { renderPoster } from "../poster/poster-canvas";
import type { ActivityDetail, LocationPublic } from "../core/types";
import type { NavigationStore } from "./navigation";

export interface SharingStoreOptions {
  navigation: NavigationStore;
  activity: () => ActivityDetail | null;
  place: () => LocationPublic | null;
  cityName: () => string;
  clipboardWriteText: (value: string) => Promise<"ok" | "failed">;
  systemShare?: (input: { title: string; url: string }) => Promise<void>;
  posterExportHost: PosterExportHost | null;
  onNotice: (message: string) => void;
}

export function createSharingStore(options: SharingStoreOptions) {
  let posterModel: PosterModel | null = null;

  const shareUrl = (): string => {
    const activity = options.activity();
    return activity === null ? "" : activityShareUrl(activity.id);
  };
  const placeShareUrlValue = (): string => {
    const place = options.place();
    return place === null ? "" : placeShareUrl(place.id);
  };
  const canSystemShare = (): boolean => options.systemShare !== undefined;
  const posterEntryVisible = (): boolean => {
    const activity = options.activity();
    return activity !== null && canPosterActivity(activity);
  };

  async function copyActivityLink(): Promise<void> {
    const url = shareUrl();
    if (url.length === 0) return;
    try {
      const outcome = await options.clipboardWriteText(url);
      if (outcome === "failed") {
        options.navigation.shareError.set(ACTION_COPY.shareCopyFailed);
        return;
      }
      options.navigation.shareError.set(null);
      options.navigation.shareOpen.set(false);
      options.onNotice(ACTION_COPY.shareCopied);
    } catch {
      options.navigation.shareError.set(ACTION_COPY.shareCopyFailed);
    }
  }

  async function shareActivitySystem(): Promise<void> {
    const url = shareUrl();
    const activity = options.activity();
    if (url.length === 0 || activity === null) return;
    if (options.systemShare === undefined) {
      options.navigation.shareError.set(ACTION_COPY.shareSystemFailed);
      return;
    }
    try {
      await options.systemShare({ title: activity.title, url });
      options.navigation.shareError.set(null);
      options.navigation.shareOpen.set(false);
      options.onNotice(ACTION_COPY.shareShared);
    } catch (error) {
      if ((error as { name?: string } | null)?.name === "AbortError") return;
      options.navigation.shareError.set(ACTION_COPY.shareSystemFailed);
    }
  }

  async function copyPlaceLink(): Promise<void> {
    const url = placeShareUrlValue();
    if (url.length === 0) return;
    try {
      const outcome = await options.clipboardWriteText(url);
      if (outcome === "failed") {
        options.navigation.placeShareError.set(POSTER_COPY.placeShareCopyFailed);
        return;
      }
      options.navigation.placeShareError.set(null);
      options.navigation.placeShareOpen.set(false);
      options.onNotice(POSTER_COPY.placeShareCopied);
    } catch {
      options.navigation.placeShareError.set(POSTER_COPY.placeShareCopyFailed);
    }
  }

  async function sharePlaceSystem(): Promise<void> {
    const url = placeShareUrlValue();
    const place = options.place();
    if (url.length === 0 || place === null) return;
    if (options.systemShare === undefined) {
      options.navigation.placeShareError.set(ACTION_COPY.shareSystemFailed);
      return;
    }
    try {
      await options.systemShare({ title: place.name, url });
      options.navigation.placeShareError.set(null);
      options.navigation.placeShareOpen.set(false);
      options.onNotice(ACTION_COPY.shareShared);
    } catch (error) {
      if ((error as { name?: string } | null)?.name === "AbortError") return;
      options.navigation.placeShareError.set(ACTION_COPY.shareSystemFailed);
    }
  }

  async function generatePoster(model: PosterModel): Promise<void> {
    const generation = options.navigation.beginPoster();
    posterModel = model;
    const result = await renderPoster(model);
    if (!options.navigation.isCurrentPosterGeneration(generation)) return;
    options.navigation.setPosterState(
      generation,
      result.ok
        ? { kind: "ready", artifact: result.artifact, title: model.title }
        : { kind: "error", message: result.message },
    );
  }

  function openActivityPoster(): void {
    const activity = options.activity();
    if (activity === null || !canPosterActivity(activity)) return;
    options.navigation.shareOpen.set(false);
    void generatePoster(buildActivityPoster(activity, { cityName: options.cityName() }));
  }

  function openPlacePoster(): void {
    const place = options.place();
    if (place === null) return;
    options.navigation.placeShareOpen.set(false);
    void generatePoster(buildPlacePoster(place, { cityName: options.cityName() }));
  }

  function retryPoster(): void {
    if (posterModel !== null) void generatePoster(posterModel);
  }

  async function runPosterAction(kind: "save" | "share" | "copy"): Promise<void> {
    const state = options.navigation.posterState();
    if (state.kind !== "ready") return;
    const artifact: PosterArtifact = state.artifact;
    const outcome =
      kind === "save"
        ? await posterSave(artifact, options.posterExportHost)
        : kind === "share"
          ? await posterShare(artifact, state.title, options.posterExportHost)
          : await posterCopy(artifact, options.posterExportHost);
    options.navigation.posterStatus.set(
      outcome.ok
        ? (outcome.message ??
            (kind === "save"
              ? POSTER_COPY.saved
              : kind === "share"
                ? POSTER_COPY.shared
                : POSTER_COPY.copied))
        : outcome.message,
    );
  }

  return {
    shareUrl,
    placeShareUrlValue,
    canSystemShare,
    posterEntryVisible,
    openShare: options.navigation.openShare,
    openPlaceShare: options.navigation.openPlaceShare,
    copyActivityLink,
    shareActivitySystem,
    copyPlaceLink,
    sharePlaceSystem,
    openActivityPoster,
    openPlacePoster,
    retryPoster,
    runPosterAction,
    closePoster: options.navigation.closePoster,
  };
}

export type SharingStore = ReturnType<typeof createSharingStore>;
