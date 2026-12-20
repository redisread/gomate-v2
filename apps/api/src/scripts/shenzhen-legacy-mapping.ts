/**
 * Pure mapping from the legacy GoMate Shenzhen snapshot to the v2 model.
 *
 * Decisions (confirmed for #38):
 * - Keep legacy ids for traceability and idempotency.
 * - Fold the duplicate 梧桐山 row into the retained, activity-referenced
 *   `location-shenzhen-wutongshan` row; keep the richer images/tags/fields.
 * - Map legacy activity types to the v2 enum; `leisure` becomes citywalk,
 *   except locations tagged as coffee/food in the legacy data.
 * - No old users are imported: teams point at the synthetic
 *   `legacy-import-gomate` placeholder host, which has no credentials.
 * - Fields with no v2 column (subtitle, requirements, meeting_point) are
 *   folded into description; legacy `slug` and `extra` are dropped.
 */
import {
  LEGACY_IMPORT_HOST,
  LEGACY_LOCATIONS,
  LEGACY_LOCATION_TAGS,
  LEGACY_TAGS,
  LEGACY_TEAMS,
  TARGET_SHENZHEN_REGION_ID,
  type LegacyLocation,
  type LegacyTeam,
} from "./shenzhen-legacy-data";

export const SHENZHEN_TIMEZONE = "Asia/Shanghai";
export const MAX_ACTIVITY_DESCRIPTION_LENGTH = 2000;

/** Old duplicate location ids folded into the retained id. */
export const LEGACY_LOCATION_MERGE_MAP: Readonly<Record<string, string>> = {
  Ha2v4QFa518e_geUuz9eC: "location-shenzhen-wutongshan",
};

const LOCATION_TYPE_MAP: Readonly<Record<string, string>> = {
  hiking: "hiking",
  explore: "citywalk",
  leisure: "citywalk",
};

const ACTIVITY_TYPE_MAP: Readonly<
  Record<string, "travel" | "citywalk" | "hiking" | "food_and_drink" | "other">
> = {
  hiking: "hiking",
  travel: "travel",
  explore: "citywalk",
  leisure: "other",
};

const COFFEE_OR_FOOD_TAG_IDS = new Set(["tag-coffee", "tag-food"]);

export interface ImportedLocation {
  readonly id: string;
  readonly regionId: string;
  readonly name: string;
  readonly description: string;
  readonly address: string | null;
  readonly latitude: number;
  readonly longitude: number;
  readonly suitableActivityTypes: readonly string[];
  readonly images: readonly string[];
  readonly status: "published";
  readonly firstPublishedAt: number;
  readonly createdBy: null;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface ImportedTag {
  readonly id: string;
  readonly name: string;
}

export interface ImportedLocationTag {
  readonly locationId: string;
  readonly tagId: string;
}

export type ImportedActivityType = "travel" | "citywalk" | "hiking" | "food_and_drink" | "other";

export interface ImportedActivity {
  readonly id: string;
  readonly hostUserId: string;
  readonly primaryLocationId: string;
  readonly isMultiStop: 0;
  readonly type: ImportedActivityType;
  readonly title: string;
  readonly description: string;
  readonly startsAt: number;
  readonly endsAt: number;
  readonly timezone: string;
  readonly capacity: number;
  readonly recruitmentOpen: 0 | 1;
  readonly confirmedAt: number | null;
  readonly cancelledAt: number | null;
  readonly planRevision: number;
  readonly createdAt: number;
  readonly updatedAt: number;
}

function remapLocationId(id: string): string {
  return LEGACY_LOCATION_MERGE_MAP[id] ?? id;
}

function normalizeImages(images: readonly string[], coverImageUrl: string | null): string[] {
  const cover = coverImageUrl?.trim() || null;
  const cleaned = images.filter((image) => image.length > 0);
  if (cover) return [cover, ...cleaned.filter((image) => image !== cover)];
  return [...new Set(cleaned)];
}

function mergeLocationRows(rows: readonly LegacyLocation[]): LegacyLocation {
  if (rows.length === 1) return rows[0]!;
  const withDescription = rows.reduce((best, row) =>
    row.description.length > best.description.length ? row : best,
  );
  const subtitle = rows
    .map((row) => row.subtitle?.trim() ?? "")
    .sort((a, b) => b.length - a.length)[0]!;
  const address = rows
    .map((row) => row.address?.trim() ?? "")
    .sort((a, b) => b.length - a.length)[0]!;
  const withImages = rows.reduce((best, row) =>
    row.images.length > best.images.length ? row : best,
  );
  const cover =
    withImages.coverImageUrl ?? rows.find((row) => row.coverImageUrl)?.coverImageUrl ?? null;
  const supportedActivityTypes = [
    ...new Set(rows.flatMap((row) => [...row.supportedActivityTypes])),
  ];
  return {
    id: rows[0]!.id,
    name: rows.find((row) => row.name.trim().length > 0)!.name,
    subtitle: subtitle.length > 0 ? subtitle : null,
    description: withDescription.description,
    address: address.length > 0 ? address : null,
    latitude: withDescription.latitude,
    longitude: withDescription.longitude,
    supportedActivityTypes,
    coverImageUrl: cover,
    images: normalizeImages(withImages.images, cover),
    status: "published",
    createdAt: Math.min(...rows.map((row) => row.createdAt)),
    updatedAt: Math.max(...rows.map((row) => row.updatedAt)),
  };
}

function mergeLocationsById(): LegacyLocation[] {
  const groups = new Map<string, LegacyLocation[]>();
  for (const row of LEGACY_LOCATIONS) {
    const targetId = remapLocationId(row.id);
    const group = groups.get(targetId);
    if (group) group.push(row);
    else groups.set(targetId, [row]);
  }
  return [...groups.entries()]
    .map(([targetId, rows]) => {
      const merged = mergeLocationRows(rows);
      return { ...merged, id: targetId };
    })
    .sort((a, b) => a.id.localeCompare(b.id));
}

function mapLocationActivityTypes(types: readonly string[], tagIds: ReadonlySet<string>): string[] {
  const mapped: string[] = [];
  for (const legacyType of types) {
    let target = LOCATION_TYPE_MAP[legacyType];
    if (!target) throw new Error(`Unsupported legacy location activity type: ${legacyType}`);
    if (
      legacyType === "leisure" &&
      [...tagIds].some((tagId) => COFFEE_OR_FOOD_TAG_IDS.has(tagId))
    ) {
      target = "food_and_drink";
    }
    if (!mapped.includes(target)) mapped.push(target);
  }
  return mapped;
}

function locationDescription(subtitle: string | null, description: string): string {
  const cleanSubtitle = subtitle?.trim();
  if (!cleanSubtitle) return description;
  if (description.startsWith(cleanSubtitle)) return description;
  return `${cleanSubtitle}\n\n${description}`;
}

function activityDescription(
  description: string,
  meetingPoint: string | null,
  requirements: readonly string[],
): string {
  const sections: string[] = [];
  if (description.trim().length > 0) sections.push(description);
  const cleanMeetingPoint = meetingPoint?.trim();
  if (cleanMeetingPoint) sections.push(`集合地点：${cleanMeetingPoint}`);
  const cleanRequirements = requirements
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  if (cleanRequirements.length > 0) {
    sections.push(`注意事项：\n${cleanRequirements.map((item) => `- ${item}`).join("\n")}`);
  }
  return sections.join("\n\n");
}

function mapRecruitmentStatus(status: LegacyTeam["recruitmentStatus"]): 0 | 1 {
  if (status === "open") return 1;
  if (status === "closed") return 0;
  throw new Error(`Unsupported legacy recruitment status: ${String(status)}`);
}

function buildImportedLocations(): ImportedLocation[] {
  const tagsByTargetLocation = new Map<string, Set<string>>();
  for (const link of LEGACY_LOCATION_TAGS) {
    const locationId = remapLocationId(link.locationId);
    const tags = tagsByTargetLocation.get(locationId) ?? new Set<string>();
    tags.add(link.tagId);
    tagsByTargetLocation.set(locationId, tags);
  }
  return mergeLocationsById().map((row) => {
    if (row.latitude == null || row.longitude == null) {
      throw new Error(`Legacy location ${row.id} is missing coordinates`);
    }
    const description = locationDescription(row.subtitle, row.description);
    if (description.trim().length === 0) {
      throw new Error(`Legacy location ${row.id} has an empty description`);
    }
    const tagIds = tagsByTargetLocation.get(row.id) ?? new Set<string>();
    return {
      id: row.id,
      regionId: TARGET_SHENZHEN_REGION_ID,
      name: row.name,
      description,
      address: row.address,
      latitude: row.latitude,
      longitude: row.longitude,
      suitableActivityTypes: mapLocationActivityTypes(row.supportedActivityTypes, tagIds),
      images: normalizeImages(row.images, row.coverImageUrl),
      status: "published",
      firstPublishedAt: row.createdAt,
      createdBy: null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  });
}

function buildImportedTags(): ImportedTag[] {
  const tags = LEGACY_TAGS.map((tag) => ({ id: tag.id, name: tag.name }));
  const seenNames = new Set<string>();
  for (const tag of tags) {
    const normalized = tag.name.trim().toLowerCase();
    if (normalized.length === 0) throw new Error(`Legacy tag ${tag.id} has an empty name`);
    if (seenNames.has(normalized)) throw new Error(`Duplicate legacy tag name: ${tag.name}`);
    seenNames.add(normalized);
  }
  return tags.sort((a, b) => a.id.localeCompare(b.id));
}

function buildImportedLocationTags(locations: readonly ImportedLocation[]): ImportedLocationTag[] {
  const locationIds = new Set(locations.map((location) => location.id));
  const tagIds = new Set(LEGACY_TAGS.map((tag) => tag.id));
  const byKey = new Map<string, ImportedLocationTag>();
  for (const link of LEGACY_LOCATION_TAGS) {
    const locationId = remapLocationId(link.locationId);
    if (!locationIds.has(locationId)) {
      throw new Error(`Legacy location_tag references unknown location: ${link.locationId}`);
    }
    if (!tagIds.has(link.tagId)) {
      throw new Error(`Legacy location_tag references unknown tag: ${link.tagId}`);
    }
    byKey.set(`${locationId}\u0000${link.tagId}`, { locationId, tagId: link.tagId });
  }
  return [...byKey.values()].sort(
    (a, b) => a.locationId.localeCompare(b.locationId) || a.tagId.localeCompare(b.tagId),
  );
}

function buildImportedActivities(locations: readonly ImportedLocation[]): ImportedActivity[] {
  const locationIds = new Set(locations.map((location) => location.id));
  return LEGACY_TEAMS.map((team): ImportedActivity => {
    const primaryLocationId = remapLocationId(team.locationId);
    if (!locationIds.has(primaryLocationId)) {
      throw new Error(`Legacy team ${team.id} references unknown location: ${team.locationId}`);
    }
    const type = ACTIVITY_TYPE_MAP[team.activityType];
    if (!type) throw new Error(`Unsupported legacy team activity type: ${team.activityType}`);
    if (team.endAt <= team.startAt) {
      throw new Error(`Legacy team ${team.id} has ends_at <= starts_at`);
    }
    if (team.maxParticipants < 2) {
      throw new Error(`Legacy team ${team.id} has capacity below 2`);
    }
    const description = activityDescription(team.description, team.meetingPoint, team.requirements);
    if (description.length > MAX_ACTIVITY_DESCRIPTION_LENGTH) {
      throw new Error(
        `Legacy team ${team.id} description exceeds ${MAX_ACTIVITY_DESCRIPTION_LENGTH} characters`,
      );
    }
    return {
      id: team.id,
      hostUserId: LEGACY_IMPORT_HOST.id,
      primaryLocationId,
      isMultiStop: 0,
      type,
      title: team.title,
      description,
      startsAt: team.startAt,
      endsAt: team.endAt,
      timezone: SHENZHEN_TIMEZONE,
      capacity: team.maxParticipants,
      recruitmentOpen: mapRecruitmentStatus(team.recruitmentStatus),
      confirmedAt: team.formedAt,
      cancelledAt: team.cancelledAt,
      planRevision: Math.max(1, Math.trunc(team.version)),
      createdAt: team.createdAt,
      updatedAt: team.updatedAt,
    };
  }).sort((a, b) => a.id.localeCompare(b.id));
}

export const IMPORTED_LOCATIONS: readonly ImportedLocation[] = buildImportedLocations();
export const IMPORTED_TAGS: readonly ImportedTag[] = buildImportedTags();
export const IMPORTED_LOCATION_TAGS: readonly ImportedLocationTag[] =
  buildImportedLocationTags(IMPORTED_LOCATIONS);
export const IMPORTED_ACTIVITIES: readonly ImportedActivity[] =
  buildImportedActivities(IMPORTED_LOCATIONS);

export const SHENZHEN_LEGACY_EXPECTED_COUNTS = {
  hosts: 1,
  locations: IMPORTED_LOCATIONS.length,
  tags: IMPORTED_TAGS.length,
  locationTags: IMPORTED_LOCATION_TAGS.length,
  activities: IMPORTED_ACTIVITIES.length,
  activityTags: 0,
  activityMembers: 0,
} as const;

export { LEGACY_IMPORT_HOST, TARGET_SHENZHEN_REGION_ID };
