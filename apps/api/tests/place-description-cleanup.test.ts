/// <reference types="@cloudflare/vitest-plugin/types" />
import { describe, expect, it } from "vitest";
import { testEnv } from "./helpers";
import { SHENZHEN_LEGACY_IMPORT_STATEMENTS } from "../src/scripts/import-shenzhen-legacy";
import {
  IMPORTED_LOCATIONS,
  LEGACY_LOCATION_MERGE_MAP,
} from "../src/scripts/shenzhen-legacy-mapping";
import {
  PLACE_DESCRIPTION_UPDATES,
  ROUTE_CLEANED_LOCATION_IDS,
  buildPlaceDescriptionCleanupStatements,
} from "../src/scripts/clean-place-route-descriptions";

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

describe("place description route cleanup", () => {
  it("updates the twelve legacy places and clears every route keyword from the source data", () => {
    expect(ROUTE_CLEANED_LOCATION_IDS).toHaveLength(12);
    expect(new Set(ROUTE_CLEANED_LOCATION_IDS).size).toBe(12);
    expect(PLACE_DESCRIPTION_UPDATES).toHaveLength(12);
    expect(buildPlaceDescriptionCleanupStatements()).toHaveLength(12);

    // The duplicate 梧桐山 id is mapped to its merged target row.
    expect(LEGACY_LOCATION_MERGE_MAP["Ha2v4QFa518e_geUuz9eC"]).toBe("location-shenzhen-wutongshan");
    expect(ROUTE_CLEANED_LOCATION_IDS).toContain("location-shenzhen-wutongshan");
    expect(ROUTE_CLEANED_LOCATION_IDS).not.toContain("Ha2v4QFa518e_geUuz9eC");

    const cleaned = new Set(ROUTE_CLEANED_LOCATION_IDS);
    for (const location of IMPORTED_LOCATIONS) {
      expect(location.description).not.toMatch(/另有路线|路线|线路|穿越|公里|\d+\s*km/);
      if (cleaned.has(location.id)) {
        expect(
          buildPlaceDescriptionCleanupStatements().some((sql) => sql.includes(location.id)),
        ).toBe(true);
      }
    }
    // Unaffected imported places keep their descriptions and are not touched.
    const untouched = IMPORTED_LOCATIONS.filter((location) => !cleaned.has(location.id));
    expect(untouched).toHaveLength(3);
    for (const location of untouched) {
      expect(
        buildPlaceDescriptionCleanupStatements().some((sql) => sql.includes(location.id)),
      ).toBe(false);
    }
  });

  it("rewrites outdated descriptions idempotently and leaves updated_at untouched", async () => {
    await applySeed();
    await importLegacy();
    const db = testEnv.DB;

    const before = await db
      .prepare(
        `SELECT id, description, updated_at FROM location WHERE id IN (${ROUTE_CLEANED_LOCATION_IDS.map(() => "?").join(", ")})`,
      )
      .bind(...ROUTE_CLEANED_LOCATION_IDS)
      .all<{ id: string; description: string; updated_at: number }>();
    const beforeRows = before.results ?? [];
    expect(beforeRows).toHaveLength(12);
    const timestamps = new Map(beforeRows.map((row) => [row.id, row.updated_at]));
    expect(beforeRows.every((row) => !row.description.includes("另有路线"))).toBe(true);

    // Simulate rows imported before the route text was removed from the source.
    const legacyText = "\n\n另有路线：旧线路（适中/2-3h/6km）";
    for (const update of PLACE_DESCRIPTION_UPDATES) {
      await db
        .prepare("UPDATE location SET description = ? WHERE id = ?")
        .bind(`${update.description}${legacyText}`, update.id)
        .run();
    }

    const statements = buildPlaceDescriptionCleanupStatements();
    const firstRun = await db.batch(statements.map((sql) => db.prepare(sql)));
    expect(firstRun.every((result) => result.meta.changes === 1)).toBe(true);

    const after = await db
      .prepare(
        `SELECT id, description, updated_at FROM location WHERE id IN (${ROUTE_CLEANED_LOCATION_IDS.map(() => "?").join(", ")})`,
      )
      .bind(...ROUTE_CLEANED_LOCATION_IDS)
      .all<{ id: string; description: string; updated_at: number }>();
    const afterRows = after.results ?? [];
    const expectedById = new Map(PLACE_DESCRIPTION_UPDATES.map((u) => [u.id, u.description]));
    for (const row of afterRows) {
      expect(row.description).toBe(expectedById.get(row.id));
      expect(row.description).not.toContain("另有路线");
      expect(row.updated_at).toBe(timestamps.get(row.id));
    }

    const secondRun = await db.batch(statements.map((sql) => db.prepare(sql)));
    expect(secondRun.every((result) => result.meta.changes === 0)).toBe(true);
  });
});
