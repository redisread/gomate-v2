import type { LocationPublic } from "../core/types";
import { webOrigin } from "../app/api";
import { wgs84ToGcj02, type Coordinates } from "./geo";

export function placeMapCoordinates(
  place: Pick<LocationPublic, "latitude" | "longitude">,
): Coordinates | null {
  if (
    typeof place.latitude !== "number" ||
    typeof place.longitude !== "number" ||
    !Number.isFinite(place.latitude) ||
    !Number.isFinite(place.longitude)
  ) {
    return null;
  }
  return { latitude: place.latitude, longitude: place.longitude };
}

export function placeMapUrl(
  place: Pick<LocationPublic, "name" | "address" | "latitude" | "longitude">,
  origin = webOrigin(),
  theme: "light" | "dark" = "light",
): string | null {
  const coordinates = placeMapCoordinates(place);
  if (coordinates === null) return null;
  const base = origin.length > 0 ? origin : "https://gomate.live";
  const url = new URL("/map", base);
  url.searchParams.set("lat", coordinates.latitude.toFixed(6));
  url.searchParams.set("lng", coordinates.longitude.toFixed(6));
  url.searchParams.set("name", place.name);
  url.searchParams.set("theme", theme);
  if (place.address) url.searchParams.set("address", place.address);
  return url.toString();
}

export function placeExternalMapUrl(
  place: Pick<LocationPublic, "name" | "latitude" | "longitude">,
): string | null {
  const coordinates = placeMapCoordinates(place);
  if (coordinates === null) return null;
  const gcj = wgs84ToGcj02(coordinates.latitude, coordinates.longitude);
  const position = `${gcj.longitude.toFixed(6)},${gcj.latitude.toFixed(6)}`;
  return `https://uri.amap.com/marker?position=${position}&name=${encodeURIComponent(place.name)}&src=gomate&coordinate=gaode&callnative=1`;
}
