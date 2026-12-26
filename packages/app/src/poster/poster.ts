/**
 * Share poster data model (task #63): turns an activity or a place into the
 * fixed "号外头版" poster content (copy fields + QR URL + cover palette).
 *
 * Pure data only: no network, no storage, no canvas. Every piece of copy is
 * derived from public detail-page fields with the same helpers the pages use;
 * private data (member lists, group chat, contact details) never enters.
 */

import { activityShareUrl, webOrigin } from "../app/api";
import { activityDateLine, activityTimeRange, cityDisplayName } from "../core/format";
import {
  GUEST_COVER_PALETTES,
  type GuestCoverPalette,
  coverInitial,
  coverPalette,
  hashPlaceId,
} from "../guest-home/guest-home";
import {
  ACTIVITY_TYPES,
  POSTER_COPY,
  activityTypeLabel,
  lifecycleLabel,
  spotsLabel,
} from "../core/messages";
import type { ActivityDetail, LocationPublic } from "../core/types";

export type PosterKind = "activity" | "place";

export type PosterPillTone = "amber" | "pink" | "card";

export type PosterInfoItem =
  | {
      kind: "pill";
      tone: PosterPillTone;
      text: string;
      /** May be truncated or dropped when the two info rows run out of room (address). */
      optional: boolean;
    }
  | { kind: "host"; text: string };

export interface PosterModel {
  kind: PosterKind;
  id: string;
  fileName: string;
  /** Public link; identical to the QR payload and the readable URL line. */
  url: string;
  /** Top-right badge, e.g. 「周末号外 · 深圳」 / 「周末号外 · 地点 · 深圳」. */
  badge: string;
  cover: {
    palette: GuestCoverPalette;
    initial: string;
    typeLabel: string;
  };
  title: string;
  info: PosterInfoItem[];
  description: string;
  qrHint: string;
  signLines: readonly [string, string];
  footerLeft: string;
  footerRight: string;
  /** Deterministic seed for the paper-texture dots. */
  textureSeed: number;
}

export interface PosterBuildOptions {
  /** Current city display name (from `cityName()`); omitted → no city shown. */
  cityName?: string | null | undefined;
  /** Override for the public link (tests); defaults to the shared URL helper. */
  url?: string | undefined;
  /** Reference clock for deterministic cross-year date formatting. */
  nowMs?: number | undefined;
}

/** Activities that can produce a poster: recruiting, confirmed or ongoing. */
export function canPosterActivity(activity: Pick<ActivityDetail, "lifecycle">): boolean {
  return (
    activity.lifecycle === "pending_confirmation" ||
    activity.lifecycle === "confirmed" ||
    activity.lifecycle === "in_progress"
  );
}

/** Public link of a place (route `/places/{id}` already exists on the Web). */
export function placeShareUrl(id: string): string {
  return `${webOrigin()}/places/${encodeURIComponent(id)}`;
}

/** Deterministic paper-texture seed derived from the content id. */
export function posterTextureSeed(kind: PosterKind, id: string): number {
  return hashPlaceId(`${kind}:${id}`);
}

function trimmed(value: string | null | undefined): string {
  return (value ?? "").trim();
}

function badgeFor(kind: PosterKind, cityName: string | null | undefined): string {
  const city = trimmed(cityName);
  const cityLabel = city.length > 0 ? cityDisplayName(city) : "";
  if (kind === "place") {
    return cityLabel.length > 0
      ? `${POSTER_COPY.issuePrefix} · ${POSTER_COPY.placeBadge} · ${cityLabel}`
      : `${POSTER_COPY.issuePrefix} · ${POSTER_COPY.placeBadge}`;
  }
  return cityLabel.length > 0
    ? `${POSTER_COPY.issuePrefix} · ${cityLabel}`
    : POSTER_COPY.issuePrefix;
}

/** 「发起人 阿晴」, or just 「发起人」 when the host has no nickname. */
export function posterHostLine(nickname: string | null | undefined): string {
  const name = trimmed(nickname);
  return name.length > 0 ? `${POSTER_COPY.hostPrefix} ${name}` : POSTER_COPY.hostPrefix;
}

/**
 * Spots pill copy: recruiting → 「N/M · 还空着 K 个位」; full → 「已满员 · N/M 人」;
 * confirmed / in progress → 「已成行 · N/M 人」 / 「进行中 · N/M 人」.
 */
export function posterSpotsText(
  activity: Pick<
    ActivityDetail,
    "lifecycle" | "going_count" | "capacity" | "spots_left" | "recruitment_open"
  >,
): string {
  if (activity.lifecycle === "pending_confirmation") {
    if (activity.spots_left <= 0) {
      return `已满员 · ${activity.going_count}/${activity.capacity} 人`;
    }
    return spotsLabel(activity.going_count, activity.capacity, Math.max(0, activity.spots_left));
  }
  return `${lifecycleLabel(activity.lifecycle)} · ${activity.going_count}/${activity.capacity} 人`;
}

function defaultActivityPalette(): GuestCoverPalette {
  return GUEST_COVER_PALETTES[0]!;
}

/**
 * Builds the poster model of an activity. Callers must gate on
 * `canPosterActivity` first; the copy still renders for any lifecycle.
 */
export function buildActivityPoster(
  activity: ActivityDetail,
  options: PosterBuildOptions = {},
): PosterModel {
  const timezone = activity.timezone.length > 0 ? activity.timezone : "Asia/Shanghai";
  const location = activity.primary_location as
    | { id?: string | null; name?: string | null; address?: string | null }
    | null
    | undefined;
  const locationName = trimmed(location?.name);
  const locationId = trimmed(location?.id);
  const address = trimmed(location?.address);
  const palette = locationId.length > 0 ? coverPalette(locationId) : defaultActivityPalette();
  const initial = coverInitial(locationName.length > 0 ? locationName : activity.title);
  const url = options.url ?? activityShareUrl(activity.id);

  const timeLine =
    `${activityDateLine(activity.starts_at, timezone, options.nowMs)} · ${activityTimeRange(
      activity.starts_at,
      activity.ends_at,
      timezone,
    )}`
      .replace(/^ · /u, "")
      .replace(/ · $/u, "");

  const info: PosterInfoItem[] = [];
  info.push({ kind: "pill", tone: "amber", text: timeLine, optional: false });
  info.push({ kind: "pill", tone: "pink", text: posterSpotsText(activity), optional: false });
  if (locationName.length > 0) {
    info.push({
      kind: "pill",
      tone: "card",
      text: `${POSTER_COPY.locationPrefix}${locationName}`,
      optional: false,
    });
  }
  info.push({ kind: "host", text: posterHostLine(activity.host.nickname) });
  if (address.length > 0) {
    info.push({
      kind: "pill",
      tone: "card",
      text: `${POSTER_COPY.addressPrefix}${address}`,
      optional: true,
    });
  }

  return {
    kind: "activity",
    id: activity.id,
    fileName: `gomate-activity-${activity.id}-poster.png`,
    url,
    badge: badgeFor("activity", options.cityName),
    cover: { palette, initial, typeLabel: activityTypeLabel(activity.type) },
    title: activity.title,
    info,
    description: activity.description,
    qrHint: POSTER_COPY.qrHintActivity,
    signLines: [POSTER_COPY.signLine1, POSTER_COPY.signLine2],
    footerLeft: POSTER_COPY.footerLeft,
    footerRight: POSTER_COPY.footerRight,
    textureSeed: posterTextureSeed("activity", activity.id),
  };
}

/** 「适合 城市漫步 · 美食」 for up to two known suitable activity types. */
export function posterSuitableText(types: readonly string[]): string | null {
  const known = new Set(ACTIVITY_TYPES.map((item) => item.value));
  const labels = types
    .filter((type) => known.has(type))
    .slice(0, 2)
    .map(activityTypeLabel);
  return labels.length > 0 ? `${POSTER_COPY.suitablePrefix}${labels.join(" · ")}` : null;
}

/** Builds the poster model of a place (public detail fields only). */
export function buildPlacePoster(
  place: LocationPublic,
  options: PosterBuildOptions = {},
): PosterModel {
  const address = trimmed(place.address);
  const suitable = posterSuitableText(place.suitable_activity_types ?? []);
  const openCount = Math.max(0, place.open_activity_count ?? 0);
  const url = options.url ?? placeShareUrl(place.id);

  const info: PosterInfoItem[] = [];
  if (address.length > 0) {
    info.push({
      kind: "pill",
      tone: "card",
      text: `${POSTER_COPY.addressPrefix}${address}`,
      optional: true,
    });
  }
  if (suitable !== null) {
    info.push({ kind: "pill", tone: "card", text: suitable, optional: false });
  }
  info.push(
    openCount > 0
      ? {
          kind: "pill",
          tone: "pink",
          text: `${openCount}${POSTER_COPY.activitiesSuffix}`,
          optional: false,
        }
      : { kind: "pill", tone: "card", text: POSTER_COPY.noActivities, optional: false },
  );

  return {
    kind: "place",
    id: place.id,
    fileName: `gomate-place-${place.id}-poster.png`,
    url,
    badge: badgeFor("place", options.cityName),
    cover: {
      palette: coverPalette(place.id),
      initial: coverInitial(place.name),
      typeLabel: POSTER_COPY.typeTagPlace,
    },
    title: place.name,
    info,
    description: place.description,
    qrHint: POSTER_COPY.qrHintPlace,
    signLines: [POSTER_COPY.signLine1, POSTER_COPY.signLine2],
    footerLeft: POSTER_COPY.footerLeft,
    footerRight: POSTER_COPY.footerRight,
    textureSeed: posterTextureSeed("place", place.id),
  };
}

// Public entry (`@gomate/app/poster`): the shared poster layer for hosts
// (Web) and the native export shell (task ②).
export {
  posterCopy,
  posterExportCapabilities,
  posterSave,
  posterShare,
  registerPosterExportHost,
  type PosterActionResult,
  type PosterArtifact,
  type PosterExportCapabilities,
  type PosterExportHost,
  type PosterPlatform,
} from "./poster-export";
export {
  layoutPoster,
  normalizeCopy,
  POSTER_LAYOUT,
  PosterLayoutError,
  truncateToWidth,
  wrapLines,
  wrapUrlLines,
  type PosterFont,
  type PosterInfoPlacement,
  type PosterLayout,
  type PosterLayoutErrorCode,
  type PosterMeasurer,
  type PosterOp,
  type PosterQrPlacement,
} from "./poster-layout";
export { bytesToBase64, renderPoster, type PosterRenderResult } from "./poster-canvas";
export {
  encodeQrMatrix,
  planQr,
  planQrMatrix,
  QR_CARD,
  QR_LEVELS,
  QR_MIN_BOX,
  QR_QUIET_MODULES,
  type QrLevel,
  type QrMatrix,
  type QrPlanResult,
  type QrRenderPlan,
} from "./qr";
