export interface ShenzhenLocationCoordinate {
  readonly id: string;
  readonly name: string;
  readonly previousLatitude: number;
  readonly previousLongitude: number;
  readonly latitude: number;
  readonly longitude: number;
  readonly sourceUrl: string;
  readonly sourceNote?: string;
}

/**
 * Coordinates are WGS-84 values read from OpenStreetMap features on 2026-12-25.
 * OSM stores geographic coordinates in WGS-84; no GCJ-02 conversion is applied.
 * Previous values are the production values observed before this correction.
 */
export const SHENZHEN_LOCATION_COORDINATES: readonly ShenzhenLocationCoordinate[] = [
  {
    id: "-4SWWa9JWDhvNeqQU8_0d",
    name: "大雁顶",
    previousLatitude: 22.4789,
    previousLongitude: 114.5678,
    latitude: 22.520713,
    longitude: 114.5838142,
    sourceUrl: "https://www.openstreetmap.org/node/5694536103",
  },
  {
    id: "18cc9167-bbba-4d89-8e5f-6894c67c6e4f",
    name: "深圳湾公园",
    previousLatitude: 22.486,
    previousLongitude: 113.9455,
    latitude: 22.499218,
    longitude: 113.9426964,
    sourceUrl: "https://www.openstreetmap.org/relation/8133384",
    sourceNote: "OSM 深圳湾公园 leisure=park relation center.",
  },
  {
    id: "3gg6eJC6wotvSqTKwneZ1",
    name: "壹方天地",
    previousLatitude: 22.6543,
    previousLongitude: 114.0321,
    latitude: 22.6491873,
    longitude: 114.0241217,
    sourceUrl: "https://www.openstreetmap.org/way/1299307175",
  },
  {
    id: "4KT7wxG41Lf1KJMcYbf_j",
    name: "大南山",
    previousLatitude: 22.5123,
    previousLongitude: 113.9234,
    latitude: 22.4999516,
    longitude: 113.9012367,
    sourceUrl: "https://www.openstreetmap.org/node/1169596262",
  },
  {
    id: "ALARwo1GBuwF-SuRV0mxJ",
    name: "阳台山",
    previousLatitude: 22.6789,
    previousLongitude: 113.9654,
    latitude: 22.6449694,
    longitude: 113.9651556,
    sourceUrl: "https://www.openstreetmap.org/relation/10961272",
    sourceNote: "OSM relation centroid for 阳台山森林公园.",
  },
  {
    id: "FKIOkqhS1UAP0tpE7ddW1",
    name: "七娘山",
    previousLatitude: 22.5289,
    previousLongitude: 114.5456,
    latitude: 22.5250945,
    longitude: 114.5438048,
    sourceUrl: "https://www.openstreetmap.org/node/1554828611",
  },
  {
    id: "MCpSM2OFiwnD17em5Oxvg",
    name: "凤凰山",
    previousLatitude: 22.7123,
    previousLongitude: 113.8567,
    latitude: 22.6760327,
    longitude: 113.8470673,
    sourceUrl: "https://www.openstreetmap.org/relation/15571014",
    sourceNote: "OSM relation centroid for 凤凰山森林公园.",
  },
  {
    id: "MMET9RdCtlXHRmfKmzLkM",
    name: "牛奶排",
    previousLatitude: 22.4234,
    previousLongitude: 114.5012,
    latitude: 22.4563413,
    longitude: 114.5153212,
    sourceUrl: "https://www.openstreetmap.org/node/6062366351",
    sourceNote:
      "OSM labels the mapped locality 牛奶牌; the location address identifies it as 牛奶排.",
  },
  {
    id: "PLBLsohhxp0ZVnx6rIRpw",
    name: "马峦山",
    previousLatitude: 22.6456,
    previousLongitude: 114.3456,
    latitude: 22.6397293,
    longitude: 114.33386,
    sourceUrl: "https://www.openstreetmap.org/node/8478269499",
    sourceNote: "OSM mapped 马峦山瀑布, a named feature inside 马峦山郊野公园.",
  },
  {
    id: "TAL5nwPsO3Csw8mnaPP4C",
    name: "深圳",
    previousLatitude: 22.5431,
    previousLongitude: 114.0579,
    latitude: 22.5445741,
    longitude: 114.0545429,
    sourceUrl: "https://www.openstreetmap.org/relation/3464353",
    sourceNote: "OSM administrative relation centroid for 深圳市.",
  },
  {
    id: "TCx0S_SREyl-wARMAlvhr",
    name: "大笔架山",
    previousLatitude: 22.6456,
    previousLongitude: 114.4123,
    latitude: 22.6711031,
    longitude: 114.4772177,
    sourceUrl: "https://www.openstreetmap.org/node/5627201025",
  },
  {
    id: "VG_eTzdrxfy6o9vWQsMtI",
    name: "东西涌",
    previousLatitude: 22.4765,
    previousLongitude: 114.5689,
    latitude: 22.4851692,
    longitude: 114.5471003,
    sourceUrl: "https://www.openstreetmap.org/way/1575790359",
    sourceNote: "OSM 东西涌穿越径 representative point; the trail spans the two beaches.",
  },
  {
    id: "bbv3epGZWsZvHXCdN22Sx",
    name: "梅沙尖",
    previousLatitude: 22.6012,
    previousLongitude: 114.289,
    latitude: 22.6180777,
    longitude: 114.2696354,
    sourceUrl: "https://www.openstreetmap.org/node/6353851591",
  },
  {
    id: "dYoJC0GnpzQznxDjmwR05",
    name: "Kuddo Coffee",
    previousLatitude: 22.6545,
    previousLongitude: 114.0323,
    latitude: 22.6491873,
    longitude: 114.0241217,
    sourceUrl: "https://www.openstreetmap.org/way/1299307175",
    sourceNote:
      "The OSM mall feature is the mapped location for the B区 address; no independent Kuddo Coffee feature is mapped.",
  },
  {
    id: "ef7da3a7-71f0-4c51-bc32-1cbaf363267f",
    name: "南头古城",
    previousLatitude: 22.5362,
    previousLongitude: 113.9238,
    latitude: 22.5462391,
    longitude: 113.9158929,
    sourceUrl: "https://www.openstreetmap.org/way/219961346",
    sourceNote: "OSM mapped 南头古城 area feature.",
  },
  {
    id: "f1782fbf-07f1-4bc4-8c60-31b18daf5e7c",
    name: "大鹏所城",
    previousLatitude: 22.596,
    previousLongitude: 114.5038,
    latitude: 22.5978742,
    longitude: 114.507692,
    sourceUrl: "https://www.openstreetmap.org/way/404249608",
  },
  {
    id: "hgIQruWnKPMJN-kq0YMGF",
    name: "莲花山",
    previousLatitude: 22.5534,
    previousLongitude: 114.0567,
    latitude: 22.5566275,
    longitude: 114.0532386,
    sourceUrl: "https://www.openstreetmap.org/way/41281446",
    sourceNote: "OSM mapped 莲花山公园 feature.",
  },
  {
    id: "location-shenzhen-wutongshan",
    name: "梧桐山",
    previousLatitude: 22.5964,
    previousLongitude: 114.2185,
    latitude: 22.582268,
    longitude: 114.2146672,
    sourceUrl: "https://www.openstreetmap.org/node/9131873008",
  },
];

export const SHENZHEN_LOCATION_REGION_ID = "a2636593-1472-4b0d-b439-5cdf4bc3c7c0";
export const TEXT_ONLY_LOCATION_NAME = "中心书城旧书摊";

export interface CoordinateRow {
  readonly id: string;
  readonly name: string;
  readonly region_id: string;
  readonly latitude: number | null;
  readonly longitude: number | null;
}

export interface CoordinateUpdate {
  readonly fix: ShenzhenLocationCoordinate;
  readonly action: "update" | "unchanged";
}

export function coordinateDistanceMeters(
  from: Pick<ShenzhenLocationCoordinate, "previousLatitude" | "previousLongitude">,
  to: Pick<ShenzhenLocationCoordinate, "latitude" | "longitude">,
): number {
  const radians = (degrees: number): number => (degrees * Math.PI) / 180;
  const earthRadiusMeters = 6_371_000;
  const latitudeDelta = radians(to.latitude - from.previousLatitude);
  const longitudeDelta = radians(to.longitude - from.previousLongitude);
  const a =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(radians(from.previousLatitude)) *
      Math.cos(radians(to.latitude)) *
      Math.sin(longitudeDelta / 2) ** 2;
  return 2 * earthRadiusMeters * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function sqlString(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

export function buildCoordinateUpdateSql(fix: ShenzhenLocationCoordinate): string {
  return `UPDATE location
SET latitude = ${fix.latitude}, longitude = ${fix.longitude}, updated_at = CAST(unixepoch() * 1000 AS INTEGER)
WHERE id = ${sqlString(fix.id)}
  AND name = ${sqlString(fix.name)}
  AND region_id = ${sqlString(SHENZHEN_LOCATION_REGION_ID)};`;
}

export function planCoordinateUpdates(rows: readonly CoordinateRow[]): CoordinateUpdate[] {
  const byId = new Map(rows.map((row) => [row.id, row]));
  if (rows.length !== SHENZHEN_LOCATION_COORDINATES.length) {
    throw new Error(
      `Expected ${SHENZHEN_LOCATION_COORDINATES.length} coordinate rows, got ${rows.length}.`,
    );
  }
  return SHENZHEN_LOCATION_COORDINATES.map((fix) => {
    const row = byId.get(fix.id);
    if (!row || row.name !== fix.name || row.region_id !== SHENZHEN_LOCATION_REGION_ID) {
      throw new Error(`Location identity mismatch for ${fix.id} (${fix.name}).`);
    }
    const isCurrent = row.latitude === fix.latitude && row.longitude === fix.longitude;
    const isPrevious =
      row.latitude === fix.previousLatitude && row.longitude === fix.previousLongitude;
    if (!isCurrent && !isPrevious) {
      throw new Error(
        `Refusing ${fix.name}: current coordinates ${row.latitude},${row.longitude} do not match the recorded previous or corrected coordinates.`,
      );
    }
    return { fix, action: isCurrent ? "unchanged" : "update" };
  });
}

export function buildCoordinateBatchUpdateSql(
  fixes: readonly ShenzhenLocationCoordinate[] = SHENZHEN_LOCATION_COORDINATES,
): string {
  const latitudeCases = fixes
    .map((fix) => `WHEN ${sqlString(fix.id)} THEN ${fix.latitude}`)
    .join(" ");
  const longitudeCases = fixes
    .map((fix) => `WHEN ${sqlString(fix.id)} THEN ${fix.longitude}`)
    .join(" ");
  const previousValues = fixes
    .map(
      (fix) =>
        `(${sqlString(fix.id)}, ${sqlString(fix.name)}, ${fix.previousLatitude}, ${fix.previousLongitude})`,
    )
    .join(", ");
  return `UPDATE location
SET latitude = CASE id ${latitudeCases} END,
    longitude = CASE id ${longitudeCases} END,
    updated_at = CAST(unixepoch() * 1000 AS INTEGER)
WHERE region_id = ${sqlString(SHENZHEN_LOCATION_REGION_ID)}
  AND (id, name, latitude, longitude) IN (${previousValues});`;
}

export function buildCoordinateSelectSql(): string {
  const ids = SHENZHEN_LOCATION_COORDINATES.map((fix) => sqlString(fix.id)).join(", ");
  return `SELECT id, name, region_id, latitude, longitude FROM location WHERE id IN (${ids}) ORDER BY id`;
}
