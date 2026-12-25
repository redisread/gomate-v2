import { describe, expect, it } from "vitest";
import {
  buildCoordinateBatchUpdateSql,
  buildCoordinateSelectSql,
  buildCoordinateUpdateSql,
  coordinateDistanceMeters,
  planCoordinateUpdates,
  SHENZHEN_LOCATION_COORDINATES,
  SHENZHEN_LOCATION_REGION_ID,
  TEXT_ONLY_LOCATION_NAME,
  type CoordinateRow,
} from "../src/scripts/shenzhen-location-coordinates";
import { resolveCoordinateSyncTarget } from "../src/scripts/sync-location-coordinates";

const rowsFrom = (kind: "previous" | "corrected"): CoordinateRow[] =>
  SHENZHEN_LOCATION_COORDINATES.map((fix) => ({
    id: fix.id,
    name: fix.name,
    region_id: SHENZHEN_LOCATION_REGION_ID,
    latitude: kind === "previous" ? fix.previousLatitude : fix.latitude,
    longitude: kind === "previous" ? fix.previousLongitude : fix.longitude,
  }));

describe("Shenzhen location coordinate corrections", () => {
  it("contains exactly the 18 public fixes and excludes the text-only bookstore", () => {
    expect(SHENZHEN_LOCATION_COORDINATES).toHaveLength(18);
    expect(SHENZHEN_LOCATION_COORDINATES.map((fix) => fix.id)).toHaveLength(
      new Set(SHENZHEN_LOCATION_COORDINATES.map((fix) => fix.id)).size,
    );
    expect(SHENZHEN_LOCATION_COORDINATES.map((fix) => fix.name)).not.toContain(
      TEXT_ONLY_LOCATION_NAME,
    );
    for (const fix of SHENZHEN_LOCATION_COORDINATES) {
      expect(coordinateDistanceMeters(fix, fix)).toBeGreaterThan(0);
      expect(fix.latitude).toBeGreaterThan(22.4);
      expect(fix.latitude).toBeLessThan(22.8);
      expect(fix.longitude).toBeGreaterThan(113.8);
      expect(fix.longitude).toBeLessThan(114.7);
      expect(fix.sourceUrl).toMatch(/^https:\/\/www\.openstreetmap\.org\//);
      expect([fix.latitude, fix.longitude]).not.toEqual([
        fix.previousLatitude,
        fix.previousLongitude,
      ]);
    }
  });

  it("plans each old coordinate for one correction and becomes a no-op after rerun", () => {
    const firstRun = planCoordinateUpdates(rowsFrom("previous"));
    expect(firstRun).toHaveLength(18);
    expect(firstRun.every((plan) => plan.action === "update")).toBe(true);

    const secondRun = planCoordinateUpdates(rowsFrom("corrected"));
    expect(secondRun).toHaveLength(18);
    expect(secondRun.every((plan) => plan.action === "unchanged")).toBe(true);
  });

  it("refuses an unexpected current value instead of overwriting it", () => {
    const rows = rowsFrom("previous");
    rows[0] = { ...rows[0]!, latitude: 22.5, longitude: 114.5 };
    expect(() => planCoordinateUpdates(rows)).toThrow(/do not match/);
  });

  it("generates guarded UPDATE and fixed-ID SELECT SQL without the excluded location", () => {
    const updateSql = buildCoordinateUpdateSql(SHENZHEN_LOCATION_COORDINATES[0]!);
    const batchSql = buildCoordinateBatchUpdateSql(SHENZHEN_LOCATION_COORDINATES.slice(0, 2));
    const selectSql = buildCoordinateSelectSql();
    expect(updateSql).toContain("UPDATE location");
    expect(batchSql).toContain("UPDATE location");
    expect(batchSql.match(/UPDATE location/g)).toHaveLength(1);
    expect(batchSql).toContain("CASE id");
    expect(batchSql).toContain(
      `('${SHENZHEN_LOCATION_COORDINATES[0]!.id}', '${SHENZHEN_LOCATION_COORDINATES[0]!.name}', ${SHENZHEN_LOCATION_COORDINATES[0]!.previousLatitude}, ${SHENZHEN_LOCATION_COORDINATES[0]!.previousLongitude})`,
    );
    expect(updateSql).toContain(`id = '${SHENZHEN_LOCATION_COORDINATES[0]!.id}'`);
    expect(updateSql).toContain(`name = '${SHENZHEN_LOCATION_COORDINATES[0]!.name}'`);
    expect(updateSql).toContain(SHENZHEN_LOCATION_REGION_ID);
    expect(selectSql).toContain("WHERE id IN");
    expect(selectSql).not.toContain(TEXT_ONLY_LOCATION_NAME);
  });

  it("requires explicit targets and production confirmation", () => {
    expect(resolveCoordinateSyncTarget({})).toMatchObject({ kind: "refused" });
    expect(resolveCoordinateSyncTarget({ target: "local", env: "preview" })).toMatchObject({
      kind: "refused",
    });
    expect(resolveCoordinateSyncTarget({ target: "remote", env: "production" })).toMatchObject({
      kind: "refused",
    });
    expect(
      resolveCoordinateSyncTarget({ target: "remote", env: "production", yesProduction: true }),
    ).toMatchObject({ kind: "ok", remote: true, env: "production" });
  });
});
