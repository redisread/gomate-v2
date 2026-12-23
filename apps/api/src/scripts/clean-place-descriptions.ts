/** One-off repair for existing Shenzhen imports. New imports already use the cleaned copy. */
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { queryRows, shenzhenCommand, sqlString } from "./import-shenzhen-legacy";
import { IMPORTED_LOCATIONS, TARGET_SHENZHEN_REGION_ID } from "./shenzhen-legacy-mapping";

// SHA-256 of the mapped descriptions in b620a1e (including subtitle and merged 梧桐山).
// Only these exact originals may be replaced. Never overwrite an editor's changes.
const originalHashes: Record<string, string> = {
  "-4SWWa9JWDhvNeqQU8_0d": "8412d33736f54a0665bd12af57bb6d9820d3d4ddb8704d5c2707363598e45328", // 大雁顶
  "4KT7wxG41Lf1KJMcYbf_j": "1ce901e17faf5bac5131693805860f4c4fbbd393ecd038e1c40e06182036aceb", // 大南山
  "ALARwo1GBuwF-SuRV0mxJ": "008fc23052cd0cb2f85979da36f1958be84b6f1b5ad12a276a687b64a4caf9d1", // 阳台山
  bbv3epGZWsZvHXCdN22Sx: "271abb1363e2f4a2c5ae7f812881bd2031e49955ae07c0f0d15145bb38ac6392", // 梅沙尖
  FKIOkqhS1UAP0tpE7ddW1: "1d96c36267696bd11de245f5f501b496b7d8724ab5967392828e861599fd8fc2", // 七娘山
  "hgIQruWnKPMJN-kq0YMGF": "f5aa749cb34cd81d840f7c4b23fab132387df3775ff0c37b55aa88a3eb525d93", // 莲花山
  "location-shenzhen-wutongshan":
    "13a08960b8b76865a6e26220e4f12e4737079cc903ac52fd213e5690c277fe91", // 梧桐山
  MCpSM2OFiwnD17em5Oxvg: "7cb197ec585d4691f516694884708ce7d708a6a54fa4c517863abd212643807e", // 凤凰山
  MMET9RdCtlXHRmfKmzLkM: "d4b9c73d0fe5f6caffae9bf30fe8105cdf060839745f8659f2761da62e540a43", // 牛奶排
  PLBLsohhxp0ZVnx6rIRpw: "fb058e3c299687bc5575d2416b82f57728d9e7576b8f80b16dff434a18fdc53f", // 马峦山
  "TCx0S_SREyl-wARMAlvhr": "619c226fced54d7d2140a80fa7e0acb463b8614af6c729d88445d732be554414", // 大笔架山
  VG_eTzdrxfy6o9vWQsMtI: "9326af65410c69f02c2aa4238e4342991be74419b5664a463ecee8284fe81d88", // 东西涌
};

const ids = Object.keys(originalHashes);
export const readDescriptionsSql = `SELECT id, description, updated_at FROM location
  WHERE region_id = ${sqlString(TARGET_SHENZHEN_REGION_ID)} AND id IN (${ids.map(sqlString).join(", ")})`;

type Row = Record<string, unknown>;

/** Validate the complete set before writing, then recheck the old text in the UPDATE itself. */
export function descriptionCleanupSql(rows: Row[]): string | null {
  const edits: string[] = [];
  for (const id of ids) {
    const current = rows.find((row) => row.id === id)?.description;
    const cleaned = IMPORTED_LOCATIONS.find((place) => place.id === id)?.description;
    if (typeof current !== "string" || !cleaned) throw new Error(`Missing Shenzhen place: ${id}`);
    if (current === cleaned) continue;
    if (createHash("sha256").update(current).digest("hex") !== originalHashes[id]) {
      throw new Error(`Unexpected description for ${id}; refusing to overwrite edits.`);
    }
    edits.push(`(${sqlString(id)}, ${sqlString(current)}, ${sqlString(cleaned)})`);
  }
  if (!edits.length) return null;
  return `WITH edits(place_id, original, cleaned) AS (VALUES ${edits.join(", ")})
    UPDATE location SET description = edits.cleaned FROM edits
    WHERE location.id = edits.place_id AND location.description = edits.original
      AND location.region_id = ${sqlString(TARGET_SHENZHEN_REGION_ID)} RETURNING id`;
}

function main(): void {
  const { options, envArgs, label } = shenzhenCommand("clean:place-descriptions");
  const query = (sql: string) => queryRows(sql, options, envArgs);
  const before = query(readDescriptionsSql);
  const sql = descriptionCleanupSql(before);
  const updated = sql ? query(sql).length : 0;
  const after = query(readDescriptionsSql);
  if (
    descriptionCleanupSql(after) ||
    before.some((row) => after.find((item) => item.id === row.id)?.updated_at !== row.updated_at)
  ) {
    throw new Error(`Place description verification failed in ${label}.`);
  }
  console.log(`Place descriptions in ${label}: ${updated} updated, ${after.length} verified.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
