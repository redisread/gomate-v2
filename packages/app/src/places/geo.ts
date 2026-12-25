const PI = Math.PI;
const AXIS = 6378245.0;
const ECCENTRICITY = 0.00669342162296594323;

export interface Coordinates {
  latitude: number;
  longitude: number;
}

function isOutsideChina(latitude: number, longitude: number): boolean {
  return longitude < 72.004 || longitude > 137.8347 || latitude < 0.8293 || latitude > 55.8271;
}

function transformLatitude(x: number, y: number): number {
  let result =
    -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
  result += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0;
  result += ((20.0 * Math.sin(y * PI) + 40.0 * Math.sin((y / 3.0) * PI)) * 2.0) / 3.0;
  result += ((160.0 * Math.sin((y / 12.0) * PI) + 320 * Math.sin((y * PI) / 30.0)) * 2.0) / 3.0;
  return result;
}

function transformLongitude(x: number, y: number): number {
  let result = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
  result += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0;
  result += ((20.0 * Math.sin(x * PI) + 40.0 * Math.sin((x / 3.0) * PI)) * 2.0) / 3.0;
  result += ((150.0 * Math.sin((x / 12.0) * PI) + 300.0 * Math.sin((x / 30.0) * PI)) * 2.0) / 3.0;
  return result;
}

/** Converts WGS-84 coordinates to GCJ-02 for map display in mainland China. */
export function wgs84ToGcj02(latitude: number, longitude: number): Coordinates {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return { latitude, longitude };
  }
  if (isOutsideChina(latitude, longitude)) {
    return { latitude, longitude };
  }

  const deltaLatitude = transformLatitude(longitude - 105.0, latitude - 35.0);
  const deltaLongitude = transformLongitude(longitude - 105.0, latitude - 35.0);
  const radians = (latitude / 180.0) * PI;
  const sine = Math.sin(radians);
  const magic = 1 - ECCENTRICITY * sine * sine;
  const squareRootMagic = Math.sqrt(magic);
  const adjustedLatitude =
    latitude +
    (deltaLatitude * 180.0) / (((AXIS * (1 - ECCENTRICITY)) / (magic * squareRootMagic)) * PI);
  const adjustedLongitude =
    longitude + (deltaLongitude * 180.0) / ((AXIS / squareRootMagic) * Math.cos(radians) * PI);
  return { latitude: adjustedLatitude, longitude: adjustedLongitude };
}
