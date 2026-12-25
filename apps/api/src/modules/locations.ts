import type { Env } from "../env";
import { ApiError } from "../http/problem";

const LOCATION_QUERY_MAX_LENGTH = 50;
const LOCATION_QUERY_MAX_TERMS = 5;

function locationQueryTerms(raw: string | undefined): string[] {
  const trimmed = (raw ?? "").trim();
  if (trimmed.length === 0) return [];
  if (trimmed.length > LOCATION_QUERY_MAX_LENGTH) {
    throw new ApiError("validation_failed", {
      errors: [{ path: "query.q", code: "too_big" }],
    });
  }
  const terms = trimmed.split(/\s+/).filter((term) => term.length > 0);
  if (terms.length > LOCATION_QUERY_MAX_TERMS) {
    throw new ApiError("validation_failed", {
      errors: [{ path: "query.q", code: "too_many" }],
    });
  }
  return terms;
}

async function loadLocationTags(
  env: Env,
  locationIds: readonly string[],
): Promise<Map<string, { id: string; name: string }[]>> {
  const byLocation = new Map<string, { id: string; name: string }[]>();
  if (locationIds.length === 0) return byLocation;
  const placeholders = locationIds.map(() => "?").join(", ");
  const rows = await env.DB.prepare(
    `SELECT lt.location_id, t.id, t.name
     FROM location_tag lt JOIN tag t ON t.id = lt.tag_id
    WHERE lt.location_id IN (${placeholders})
    ORDER BY t.name COLLATE NOCASE, t.id`,
  )
    .bind(...locationIds)
    .all<{ location_id: string; id: string; name: string }>();
  for (const row of rows.results ?? []) {
    const list = byLocation.get(row.location_id);
    const tag = { id: row.id, name: row.name };
    if (list) list.push(tag);
    else byLocation.set(row.location_id, [tag]);
  }
  return byLocation;
}

const OPEN_ACTIVITY_COUNT_SQL = `(SELECT COUNT(*) FROM activity a
            WHERE a.primary_location_id = l.id AND a.cancelled_at IS NULL AND a.confirmed_at IS NULL
              AND a.recruitment_open = 1 AND a.starts_at > ?
              AND (1 + (SELECT COUNT(*) FROM activity_member m WHERE m.activity_id = a.id AND m.left_at IS NULL)) < a.capacity)`;

export async function listPublicLocations(
  env: Env,
  input: {
    cityId: string | undefined;
    q?: string | undefined;
    type?: string | undefined;
    hasOpen?: boolean | undefined;
    tagIds: string[];
    limit: number;
    cursor: string | null;
  },
) {
  const terms = locationQueryTerms(input.q);
  if (!input.cityId) {
    throw new ApiError("validation_failed", {
      errors: [{ path: "query.city_id", code: "invalid_type" }],
    });
  }
  const city = await env.DB.prepare(
    "SELECT id FROM region WHERE id = ? AND level = 'city' AND service_enabled = 1",
  )
    .bind(input.cityId)
    .first<{ id: string }>();
  if (!city) throw new ApiError("city_not_open");
  if (input.type === "other") return { items: [], next_cursor: null };
  const now = Date.now();
  const params: unknown[] = [now, input.cityId];
  let filters = "";
  for (const tagId of [...new Set(input.tagIds.filter((id) => id.length > 0))]) {
    filters += ` AND EXISTS (SELECT 1 FROM location_tag lt WHERE lt.location_id = l.id AND lt.tag_id = ?)`;
    params.push(tagId);
  }
  for (const term of terms) {
    // D1's SQLite rejects LIKE patterns longer than 50 bytes, but q allows 50-char terms.
    // instr(lower(...), lower(?)) is the same literal ASCII-insensitive substring match.
    filters += ` AND (instr(lower(l.name), lower(?)) > 0 OR instr(lower(l.description), lower(?)) > 0 OR instr(lower(coalesce(l.address, '')), lower(?)) > 0)`;
    params.push(term, term, term);
  }
  if (input.type !== undefined) {
    filters += ` AND EXISTS (SELECT 1 FROM json_each(l.suitable_activity_types) WHERE json_each.value = ?)`;
    params.push(input.type);
  }
  if (input.hasOpen === true) {
    filters += ` AND ${OPEN_ACTIVITY_COUNT_SQL} > 0`;
    params.push(now);
  }
  if (input.cursor) {
    filters += " AND l.id > ?";
    params.push(input.cursor);
  }
  const rows = await env.DB.prepare(
    `SELECT l.id, l.region_id, l.name, l.description, l.address, l.latitude, l.longitude,
          l.suitable_activity_types, l.images,
          ${OPEN_ACTIVITY_COUNT_SQL} AS open_activity_count
     FROM location l
    WHERE l.region_id = ? AND l.status = 'published'${filters}
    ORDER BY l.id ASC
    LIMIT ?`,
  )
    .bind(...params, input.limit + 1)
    .all<{
      id: string;
      region_id: string;
      name: string;
      description: string;
      address: string | null;
      latitude: number | null;
      longitude: number | null;
      suitable_activity_types: string;
      images: string;
      open_activity_count: number;
    }>();
  const all = rows.results ?? [];
  const page = all.slice(0, input.limit);
  const tagsByLocation = await loadLocationTags(
    env,
    page.map((row) => row.id),
  );
  const items = page.map((r) => ({
    id: r.id,
    region_id: r.region_id,
    name: r.name,
    description: r.description,
    address: r.address,
    latitude: r.latitude ?? null,
    longitude: r.longitude ?? null,
    suitable_activity_types: JSON.parse(r.suitable_activity_types) as string[],
    tags: tagsByLocation.get(r.id) ?? [],
    images: JSON.parse(r.images) as string[],
    open_activity_count: r.open_activity_count,
  }));
  const nextCursor = all.length > input.limit ? (page[page.length - 1]?.id ?? null) : null;
  return { items, next_cursor: nextCursor };
}

export async function getPublicLocation(env: Env, id: string) {
  const now = Date.now();
  const row = await env.DB.prepare(
    `SELECT l.id, l.region_id, l.name, l.description, l.address, l.latitude, l.longitude,
          l.suitable_activity_types, l.images,
          l.status,
          ${OPEN_ACTIVITY_COUNT_SQL} AS open_activity_count,
          EXISTS (SELECT 1 FROM activity a2 WHERE a2.primary_location_id = l.id) AS referenced
     FROM location l WHERE l.id = ?`,
  )
    .bind(now, id)
    .first<{
      id: string;
      region_id: string;
      name: string;
      description: string;
      address: string | null;
      latitude: number | null;
      longitude: number | null;
      suitable_activity_types: string;
      images: string;
      status: string;
      open_activity_count: number;
      referenced: number;
    }>();
  if (!row) throw new ApiError("not_found");
  if (row.status === "draft") throw new ApiError("not_found");
  if (row.status === "archived" && row.referenced !== 1) throw new ApiError("not_found");
  const tagsByLocation = await loadLocationTags(env, [row.id]);
  return {
    id: row.id,
    region_id: row.region_id,
    name: row.name,
    description: row.description,
    address: row.address,
    latitude: row.latitude ?? null,
    longitude: row.longitude ?? null,
    suitable_activity_types: JSON.parse(row.suitable_activity_types) as string[],
    tags: tagsByLocation.get(row.id) ?? [],
    images: JSON.parse(row.images) as string[],
    open_activity_count: row.open_activity_count,
  };
}
