/// <reference types="@cloudflare/vitest-plugin/types" />
import { expect, it } from "vitest";
import { testEnv } from "./helpers";
import {
  descriptionCleanupSql,
  readDescriptionsSql,
} from "../src/scripts/clean-place-descriptions";
import { SHENZHEN_LEGACY_IMPORT_STATEMENTS } from "../src/scripts/import-shenzhen-legacy";
import { IMPORTED_LOCATIONS } from "../src/scripts/shenzhen-legacy-mapping";

const db = testEnv.DB;
const wutong = "location-shenzhen-wutongshan";
const coast = "MMET9RdCtlXHRmfKmzLkM";
const originals = [
  [
    wutong,
    "深圳第一高峰\n\n梧桐山风景名胜区位于深圳东部，包括东湖公园、仙湖植物园、沙头角林场等，是国内少有的邻近市区、以滨海、山地和自然植被为景观主体的国家级风景名胜区。主峰大梧桐海拔943.7米，为深圳第一高峰。\n\n另有路线：好汉坡线路（挑战/1.5-2.5h/4km）；百年古道（轻松/2.5-3.5h/6.5km）",
  ],
  [
    coast,
    "深圳最难海岸线\n\n牛奶排位于大鹏半岛最南端，是深圳难度最高的海岸线穿越路线。需要攀爬、绳降、泅渡等多种技能，被誉为深圳户外毕业线路。风景绝美但难度极高，仅限经验丰富的户外达人挑战。\n\n另有路线：牛奶排休闲观光线（适中/2-3h/3km）",
  ],
] as const;

async function seed() {
  const migration = testEnv.TEST_MIGRATIONS.find((m) => m.name.includes("0002_seed_shenzhen"))!;
  await db.batch(
    [...migration.queries, ...SHENZHEN_LEGACY_IMPORT_STATEMENTS].map((sql) => db.prepare(sql)),
  );
  await db.batch(
    originals.map(([id, text]) =>
      db.prepare("UPDATE location SET description = ? WHERE id = ?").bind(text, id),
    ),
  );
}

async function candidates() {
  return (await db.prepare(readDescriptionsSql).all()).results;
}

it("imports place copy without route names, grades, distances or durations", () => {
  for (const place of IMPORTED_LOCATIONS) {
    expect(place.description).not.toMatch(/路线|线路|三水线|穿越|环线|最难|公里|\dkm|\dh|小时/i);
  }
});

it("repairs a partial legacy import including merged 梧桐山, preserving all other fields", async () => {
  await seed();
  const all = () => db.prepare("SELECT * FROM location ORDER BY id").all();
  const before = (await all()).results;
  const rows = await candidates();
  expect(rows).toHaveLength(12);
  const sql = descriptionCleanupSql(rows)!;
  const result = await db.prepare(sql).all();
  expect(result.meta.changes).toBe(2);
  expect(result.results.map((row) => row.id).sort()).toEqual([coast, wutong]);
  expect((await all()).results).toEqual(
    before.map((row) => {
      if (row.id !== coast && row.id !== wutong) return row;
      const place = IMPORTED_LOCATIONS.find((place) => place.id === row.id)!;
      return { ...row, description: place.description };
    }),
  );
  expect(descriptionCleanupSql(await candidates())).toBeNull();
  expect((await db.prepare(sql).run()).meta.changes).toBe(0);
});

it("refuses missing or edited descriptions and guards against changes after preflight", async () => {
  await seed();
  const rows = await candidates();
  expect(() => descriptionCleanupSql(rows.slice(1))).toThrow(/Missing/);
  const sql = descriptionCleanupSql(rows)!;
  await db.prepare("UPDATE location SET description = '人工修订' WHERE id = ?").bind(coast).run();
  const edited = await candidates();
  expect(() => descriptionCleanupSql(edited)).toThrow(/refusing to overwrite/);
  await db.prepare(sql).run();
  expect(
    await db
      .prepare("SELECT description FROM location WHERE id = ?")
      .bind(coast)
      .first("description"),
  ).toBe("人工修订");
});
