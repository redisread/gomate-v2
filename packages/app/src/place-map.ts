import type { LocationPublic } from "./types";
import { webOrigin } from "./api";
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
  return wgs84ToGcj02(place.latitude, place.longitude);
}

export function placeMapUrl(
  place: Pick<LocationPublic, "name" | "address" | "latitude" | "longitude">,
  origin = webOrigin(),
): string | null {
  const coordinates = placeMapCoordinates(place);
  if (coordinates === null) return null;
  const base = origin.length > 0 ? origin : "https://gomate.live";
  const url = new URL("/map", base);
  url.searchParams.set("lat", coordinates.latitude.toFixed(6));
  url.searchParams.set("lng", coordinates.longitude.toFixed(6));
  url.searchParams.set("name", place.name);
  if (place.address) url.searchParams.set("address", place.address);
  return url.toString();
}

export function placeExternalMapUrl(
  place: Pick<LocationPublic, "latitude" | "longitude">,
): string | null {
  if (
    typeof place.latitude !== "number" ||
    typeof place.longitude !== "number" ||
    !Number.isFinite(place.latitude) ||
    !Number.isFinite(place.longitude)
  ) {
    return null;
  }
  const latitude = place.latitude.toFixed(6);
  const longitude = place.longitude.toFixed(6);
  return `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=17/${latitude}/${longitude}`;
}
