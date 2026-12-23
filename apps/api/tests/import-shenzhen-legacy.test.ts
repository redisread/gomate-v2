/// <reference types="@cloudflare/vitest-plugin/types" />
import { describe, expect, it } from "vitest";
import { api, testEnv } from "./helpers";
import {
  SHENZHEN_LEGACY_IMPORT_STATEMENTS,
  resolveShenzhenLegacyImportTarget,
} from "../src/scripts/import-shenzhen-legacy";
import {
  IMPORTED_ACTIVITIES,
  IMPORTED_LOCATIONS,
  IMPORTED_LOCATION_TAGS,
  IMPORTED_TAGS,
  LEGACY_IMPORT_HOST,
  LEGACY_LOCATION_MERGE_MAP,
  SHENZHEN_LEGACY_EXPECTED_COUNTS,
  TARGET_SHENZHEN_REGION_ID,
} from "../src/scripts/shenzhen-legacy-mapping";

const SEED_CITY_ID = "a2636593-1472-4b0d-b439-5cdf4bc3c7c0";

async function applySeed(): Promise<void> {
  const migration = testEnv.TEST_MIGRATIONS.find((m) => m.name.includes("0002_seed_shenzhen"));
  if (!migration) throw new Error("0002_seed_shenzhen.sql migration not found");
  const db = testEnv.DB;
  await db.batch(migration.queries.map((query) => db.prepare(query)));
}

async function importLegacy(): Promise<void> {
  const db = testEnv.DB;
  await db.batch(SHENZHEN_LEGACY_IMPORT_STATEMENTS.map((sql) => db.prepare(sql)));
}

interface LocationItem {
  id: string;
  region_id: string;
  name: string;
  description: string;
  address: string | null;
  suitable_activity_types: string[];
  images: string[];
  open_activity_count: number;
}

interface ActivityItem {
  id: string;
  title: string;
  description: string;
  type: string;
  tags: { id: string; name: string }[];
  primary_location: {
    id: string;
    name: string;
    address: string | null;
    cover_image: string | null;
  };
  starts_at: string;
  ends_at: string;
  timezone: string;
  capacity: number;
  recruitment_open: boolean;
  lifecycle: string;
  confirmed_at: string | null;
  host: { nickname: string | null; avatar_url: string | null };
}

describe("legacy Shenzhen catalog import", () => {
  it("imports the mapped catalog idempotently without legacy users or duplicates", async () => {
    await applySeed();
    await importLegacy();
    await importLegacy();

    expect(LEGACY_LOCATION_MERGE_MAP).toEqual({
      Ha2v4QFa518e_geUuz9eC: "location-shenzhen-wutongshan",
    });
    expect(SHENZHEN_LEGACY_EXPECTED_COUNTS).toEqual({
      hosts: 1,
      locations: 15,
      tags: 14,
      locationTags: 46,
      activities: 5,
      activityTags: 0,
      activityMembers: 0,
    });
    expect(IMPORTED_LOCATIONS).toHaveLength(15);
    expect(IMPORTED_TAGS).toHaveLength(14);
    expect(IMPORTED_LOCATION_TAGS).toHaveLength(46);
    expect(IMPORTED_ACTIVITIES).toHaveLength(5);
    expect(SHENZHEN_LEGACY_IMPORT_STATEMENTS).toHaveLength(81);

    const counts = await testEnv.DB.prepare(
      `SELECT (SELECT COUNT(*) FROM region) AS regions,
              (SELECT COUNT(*) FROM location) AS locations,
              (SELECT COUNT(*) FROM tag) AS tags,
              (SELECT COUNT(*) FROM location_tag) AS links,
              (SELECT COUNT(*) FROM activity) AS activities,
              (SELECT COUNT(*) FROM activity_tag) AS activity_tags,
              (SELECT COUNT(*) FROM activity_member) AS activity_members,
              (SELECT COUNT(*) FROM users) AS users`,
    ).first<Record<string, number>>();
    expect(counts).toEqual({
      regions: 3,
      locations: 19,
      tags: 17,
      links: 52,
      activities: 5,
      activity_tags: 0,
      activity_members: 0,
      users: 1,
    });

    const host = await testEnv.DB.prepare(
      "SELECT id, name, nickname, email, email_verified, role, status, extra FROM users WHERE id = ?",
    )
      .bind(LEGACY_IMPORT_HOST.id)
      .first<Record<string, unknown>>();
    expect(host).toEqual({
      id: LEGACY_IMPORT_HOST.id,
      name: LEGACY_IMPORT_HOST.name,
      nickname: LEGACY_IMPORT_HOST.nickname,
      email: LEGACY_IMPORT_HOST.email,
      email_verified: 0,
      role: "user",
      status: "active",
      extra: "{}",
    });
    const credentials = await testEnv.DB.prepare(
      `SELECT (SELECT COUNT(*) FROM accounts WHERE user_id = ?) + (SELECT COUNT(*) FROM sessions WHERE user_id = ?) AS n`,
    )
      .bind(LEGACY_IMPORT_HOST.id, LEGACY_IMPORT_HOST.id)
      .first<{ n: number }>();
    expect(credentials?.n).toBe(0);

    const removed = await testEnv.DB.prepare(
      "SELECT COUNT(*) AS n FROM location WHERE id = 'Ha2v4QFa518e_geUuz9eC'",
    ).first<{ n: number }>();
    expect(removed?.n).toBe(0);

    const wutong = await testEnv.DB.prepare(
      `SELECT id, name, description, address, latitude, longitude, suitable_activity_types, images,
              status, first_published_at, created_by
         FROM location WHERE id = 'location-shenzhen-wutongshan'`,
    ).first<{
      id: string;
      name: string;
      description: string;
      address: string;
      latitude: number;
      longitude: number;
      suitable_activity_types: string;
      images: string;
      status: string;
      first_published_at: number;
      created_by: string | null;
    }>();
    expect(wutong).toMatchObject({
      id: "location-shenzhen-wutongshan",
      name: "梧桐山",
      address: "深圳市罗湖区莲塘街道梧桐山风景区",
      latitude: 22.5964,
      longitude: 114.2185,
      status: "published",
      created_by: null,
    });
    expect(wutong?.description.startsWith("深圳第一高峰\n\n梧桐山风景名胜区")).toBe(true);
    expect(JSON.parse(wutong?.suitable_activity_types ?? "[]")).toEqual(["hiking", "citywalk"]);
    expect(JSON.parse(wutong?.images ?? "[]")).toHaveLength(6);
    expect(JSON.parse(wutong?.images ?? "[]")[0]).toBe(
      "https://cos.gomate.live/locations/hiking/wutong-mountain/wutongshan_01.jpg",
    );

    const wutongTags = await testEnv.DB.prepare(
      `SELECT t.id FROM location_tag lt JOIN tag t ON t.id = lt.tag_id
        WHERE lt.location_id = 'location-shenzhen-wutongshan' ORDER BY t.id`,
    ).all<{ id: string }>();
    expect((wutongTags.results ?? []).map((r) => r.id)).toEqual([
      "tag-hiking",
      "tag-mountain",
      "tag-nature",
      "tag-weekend",
    ]);

    const kuddo = await testEnv.DB.prepare(
      "SELECT suitable_activity_types FROM location WHERE id = 'dYoJC0GnpzQznxDjmwR05'",
    ).first<{ suitable_activity_types: string }>();
    expect(JSON.parse(kuddo?.suitable_activity_types ?? "[]")).toEqual(["food_and_drink"]);
    const mall = await testEnv.DB.prepare(
      "SELECT suitable_activity_types FROM location WHERE id = '3gg6eJC6wotvSqTKwneZ1'",
    ).first<{ suitable_activity_types: string }>();
    expect(JSON.parse(mall?.suitable_activity_types ?? "[]")).toEqual(["citywalk"]);
    const qiniang = await testEnv.DB.prepare(
      "SELECT images FROM location WHERE id = 'FKIOkqhS1UAP0tpE7ddW1'",
    ).first<{ images: string }>();
    const qiniangImages = JSON.parse(qiniang?.images ?? "[]") as string[];
    expect(qiniangImages).toHaveLength(10);
    expect(qiniangImages[0]).toBe(
      "https://cos.gomate.live/locations/hiking/qiniang-mountain/qiniangshan_06.jpg",
    );

    const activities = await testEnv.DB.prepare(
      `SELECT id, host_user_id, primary_location_id, is_multi_stop, type, title, description,
              starts_at, ends_at, timezone, capacity, recruitment_open, confirmed_at, cancelled_at,
              plan_revision, created_at, updated_at
         FROM activity ORDER BY id`,
    ).all<Record<string, unknown>>();
    expect(activities.results).toHaveLength(5);
    for (const activity of activities.results ?? []) {
      expect(activity["host_user_id"]).toBe(LEGACY_IMPORT_HOST.id);
      expect(activity["timezone"]).toBe("Asia/Shanghai");
      expect(activity["is_multi_stop"]).toBe(0);
      expect(String(activity["description"])).toContain("集合地点：");
      expect(String(activity["description"])).toContain("注意事项：");
      expect(String(activity["description"]).length).toBeLessThanOrEqual(2000);
    }
    const byId = new Map((activities.results ?? []).map((row) => [row["id"], row]));
    expect(byId.get("54172dab-3fa7-43c3-96ba-c5cc827e06d3")).toMatchObject({
      type: "travel",
      primary_location_id: "-4SWWa9JWDhvNeqQU8_0d",
      timezone: "Asia/Shanghai",
      capacity: 6,
      recruitment_open: 1,
    });
    expect(byId.get("9247881e-cf94-485f-9ba6-4f462324b210")).toMatchObject({
      type: "other",
      primary_location_id: "dYoJC0GnpzQznxDjmwR05",
      capacity: 4,
      recruitment_open: 1,
    });
    expect(byId.get("ef64276f-b980-4cc0-b96a-deea346ebf3b")).toMatchObject({
      type: "citywalk",
      primary_location_id: "TAL5nwPsO3Csw8mnaPP4C",
      capacity: 8,
      recruitment_open: 1,
    });
    expect(byId.get("c5c9acfc-c4a9-4905-9f13-d8dc85936b9b")).toMatchObject({
      type: "hiking",
      primary_location_id: "hgIQruWnKPMJN-kq0YMGF",
      recruitment_open: 0,
      plan_revision: 2,
    });
    expect(byId.get("ea82a7d7-e1a6-4289-916e-6db15ad1c37f")).toMatchObject({
      type: "hiking",
      primary_location_id: "location-shenzhen-wutongshan",
      capacity: 6,
      recruitment_open: 0,
      confirmed_at: 1792326473013,
    });
  });

  it("serves the imported Shenzhen locations, tags and activities through public reads", async () => {
    await applySeed();
    await importLegacy();

    const cities = await api("/v1/cities");
    expect(cities.status).toBe(200);
    expect(await cities.json()).toEqual({
      items: [{ id: TARGET_SHENZHEN_REGION_ID, name: "深圳市" }],
    });

    const tags = await api("/v1/tags");
    expect(tags.status).toBe(200);
    const tagItems = ((await tags.json()) as { items: { id: string; name: string }[] }).items;
    expect(tagItems).toHaveLength(17);
    const tagNames = new Set(tagItems.map((tag) => tag.name));
    for (const name of ["看日落", "老城漫步", "适合初次参加", "徒步", "山野", "咖啡", "海岸"]) {
      expect(tagNames.has(name)).toBe(true);
    }

    const listed = await api(`/v1/locations?city_id=${SEED_CITY_ID}&limit=50`);
    expect(listed.status).toBe(200);
    const locationBody = (await listed.json()) as { items: LocationItem[] };
    expect(locationBody.items).toHaveLength(19);
    expect(locationBody.items.filter((l) => l.name === "梧桐山")).toHaveLength(1);
    const allowedTypes = new Set(["travel", "citywalk", "hiking", "food_and_drink"]);
    for (const item of locationBody.items) {
      expect(item.region_id).toBe(TARGET_SHENZHEN_REGION_ID);
      expect(item).not.toHaveProperty("latitude");
      expect(item).not.toHaveProperty("longitude");
      for (const type of item.suitable_activity_types) expect(allowedTypes.has(type)).toBe(true);
      expect(Array.isArray(item.images)).toBe(true);
      expect(item.description.length).toBeGreaterThan(0);
    }
    const wutong = locationBody.items.find((l) => l.id === "location-shenzhen-wutongshan");
    expect(wutong).toMatchObject({
      name: "梧桐山",
      suitable_activity_types: ["hiking", "citywalk"],
      open_activity_count: 0,
    });
    expect(wutong?.images).toHaveLength(6);
    expect(wutong?.images[0]).toBe(
      "https://cos.gomate.live/locations/hiking/wutong-mountain/wutongshan_01.jpg",
    );
    expect(wutong?.description.startsWith("深圳第一高峰\n\n")).toBe(true);
    expect(locationBody.items.find((l) => l.id === "dYoJC0GnpzQznxDjmwR05")).toMatchObject({
      name: "Kuddo Coffee",
      suitable_activity_types: ["food_and_drink"],
    });

    const hiking = await api(`/v1/locations?city_id=${SEED_CITY_ID}&tag_ids=tag-hiking&limit=50`);
    expect(hiking.status).toBe(200);
    const hikingItems = ((await hiking.json()) as { items: LocationItem[] }).items;
    expect(hikingItems).toHaveLength(12);
    expect(hikingItems.some((l) => l.id === "location-shenzhen-wutongshan")).toBe(true);

    const detail = await api("/v1/locations/location-shenzhen-wutongshan");
    expect(detail.status).toBe(200);
    expect(await detail.json()).toEqual(wutong);

    const now = Date.now();
    const expectedOpen = IMPORTED_ACTIVITIES.filter(
      (activity) =>
        activity.startsAt > now && activity.recruitmentOpen === 1 && activity.cancelledAt === null,
    ).sort((a, b) => a.startsAt - b.startsAt || a.id.localeCompare(b.id));
    const activities = await api(`/v1/activities?city_id=${SEED_CITY_ID}&limit=50`);
    expect(activities.status).toBe(200);
    const activityItems = ((await activities.json()) as { items: ActivityItem[] }).items;
    expect(activityItems.map((item) => item.id)).toEqual(expectedOpen.map((item) => item.id));
    for (const item of activityItems) {
      expect(item.host.nickname).toBe(LEGACY_IMPORT_HOST.nickname);
      expect(item.primary_location.cover_image).not.toBeNull();
      expect(item.recruitment_open).toBe(true);
      expect(item.description).toContain("集合地点：");
      expect(item.description).toContain("注意事项：");
    }

    for (const expected of IMPORTED_ACTIVITIES) {
      const response = await api(`/v1/activities/${expected.id}`);
      expect(response.status).toBe(200);
      const activity = (await response.json()) as ActivityItem;
      expect(activity.id).toBe(expected.id);
      expect(activity.title).toBe(expected.title);
      expect(activity.type).toBe(expected.type);
      expect(activity.capacity).toBe(expected.capacity);
      expect(activity.timezone).toBe("Asia/Shanghai");
      expect(activity.recruitment_open).toBe(expected.recruitmentOpen === 1);
      expect(activity.starts_at).toBe(new Date(expected.startsAt).toISOString());
      expect(activity.ends_at).toBe(new Date(expected.endsAt).toISOString());
      expect(activity.host.nickname).toBe(LEGACY_IMPORT_HOST.nickname);
      expect(activity.primary_location.id).toBe(expected.primaryLocationId);
      expect(activity.description).toContain("集合地点：");
      expect(activity.description).toContain("注意事项：");
    }
  });
});

describe("legacy Shenzhen import target guard", () => {
  it("keeps local and preview as the defaults", () => {
    expect(resolveShenzhenLegacyImportTarget({ target: "local" })).toEqual({
      kind: "ok",
      env: "local",
      envArgs: [],
      label: "local D1",
    });
    expect(resolveShenzhenLegacyImportTarget({ target: "remote" })).toEqual({
      kind: "ok",
      env: "preview",
      envArgs: ["--env", "preview"],
      label: "preview D1 (gomate-v2-db-preview)",
    });
    expect(
      resolveShenzhenLegacyImportTarget({ target: "remote", env: "preview", yesProduction: true }),
    ).toEqual({
      kind: "ok",
      env: "preview",
      envArgs: ["--env", "preview"],
      label: "preview D1 (gomate-v2-db-preview)",
    });
    expect(resolveShenzhenLegacyImportTarget({ target: "local", yesProduction: true })).toEqual({
      kind: "ok",
      env: "local",
      envArgs: [],
      label: "local D1",
    });
  });

  it("refuses production unless --remote --env production --yes-production are all given", () => {
    const refused = resolveShenzhenLegacyImportTarget({ target: "remote", env: "production" });
    expect(refused.kind).toBe("refused");
    if (refused.kind === "refused") expect(refused.message).toContain("--yes-production");

    for (const options of [
      { target: "local" as const, env: "production" },
      { target: "local" as const, env: "production", yesProduction: true },
      { target: "local" as const, env: "preview" },
    ]) {
      expect(resolveShenzhenLegacyImportTarget(options)).toMatchObject({ kind: "refused" });
    }

    expect(resolveShenzhenLegacyImportTarget({ target: "remote", env: "staging" })).toMatchObject({
      kind: "refused",
    });
    expect(
      resolveShenzhenLegacyImportTarget({ target: "remote", env: "staging", yesProduction: true }),
    ).toMatchObject({ kind: "refused" });

    expect(
      resolveShenzhenLegacyImportTarget({
        target: "remote",
        env: "production",
        yesProduction: true,
      }),
    ).toEqual({
      kind: "ok",
      env: "production",
      envArgs: [],
      label: "production D1 (gomate-v2-db)",
    });
  });
});
