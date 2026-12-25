import { expect, test } from "nsh/test";
import { openDeterministic as open } from "./test-fixtures";
import { wgs84ToGcj02 } from "@gomate/app/geo";
import { placeExternalMapUrl, placeMapCoordinates, placeMapUrl } from "@gomate/app/place-map";

const SHENZHEN = {
  name: "南头古城",
  address: "深圳市南山区南头古城",
  latitude: 22.543096,
  longitude: 114.057865,
};

test("WGS-84 coordinates outside mainland China are unchanged", () => {
  expect(wgs84ToGcj02(51.5074, -0.1278)).toEqual({ latitude: 51.5074, longitude: -0.1278 });
});

test("WGS-84 coordinates inside mainland China are converted to GCJ-02", () => {
  const converted = wgs84ToGcj02(SHENZHEN.latitude, SHENZHEN.longitude);
  expect(converted.latitude).not.toBe(SHENZHEN.latitude);
  expect(converted.longitude).not.toBe(SHENZHEN.longitude);
  expect(converted.latitude).toBeGreaterThan(22);
  expect(converted.latitude).toBeLessThan(23);
  expect(converted.longitude).toBeGreaterThan(114);
  expect(converted.longitude).toBeLessThan(115);
});

test("place map URL keeps WGS-84 coordinates and carries the requested theme", () => {
  const coordinates = placeMapCoordinates(SHENZHEN);
  const url = placeMapUrl(SHENZHEN, "https://gomate.live", "dark");
  expect(coordinates).toEqual({ latitude: SHENZHEN.latitude, longitude: SHENZHEN.longitude });
  expect(url).not.toBe(null);
  const parsed = new URL(url ?? "");
  expect(parsed.pathname).toBe("/map");
  expect(parsed.searchParams.get("name")).toBe(SHENZHEN.name);
  expect(parsed.searchParams.get("address")).toBe(SHENZHEN.address);
  expect(parsed.searchParams.get("lat")).toBe(SHENZHEN.latitude.toFixed(6));
  expect(parsed.searchParams.get("lng")).toBe(SHENZHEN.longitude.toFixed(6));
  expect(parsed.searchParams.get("theme")).toBe("dark");
});

test("places without both coordinates hide map links", () => {
  const withoutLatitude = { ...SHENZHEN, latitude: null };
  const withoutLongitude = { ...SHENZHEN, longitude: null };
  expect(placeMapCoordinates(withoutLatitude)).toBe(null);
  expect(placeMapCoordinates(withoutLongitude)).toBe(null);
  expect(placeMapUrl(withoutLatitude, "https://gomate.live")).toBe(null);
  expect(placeExternalMapUrl(withoutLongitude)).toBe(null);
});

test("external map action uses GCJ-02 coordinates with the AMap marker URL", () => {
  const url = placeExternalMapUrl(SHENZHEN);
  const converted = wgs84ToGcj02(SHENZHEN.latitude, SHENZHEN.longitude);
  expect(url).not.toBe(null);
  const parsed = new URL(url ?? "");
  expect(parsed.origin).toBe("https://uri.amap.com");
  expect(parsed.pathname).toBe("/marker");
  expect(parsed.searchParams.get("position")).toBe(
    `${converted.longitude.toFixed(6)},${converted.latitude.toFixed(6)}`,
  );
  expect(parsed.searchParams.get("name")).toBe(SHENZHEN.name);
  expect(parsed.searchParams.get("src")).toBe("gomate");
  expect(parsed.searchParams.get("coordinate")).toBe("gaode");
  expect(parsed.searchParams.get("callnative")).toBe("1");
});

test("Web PlaceDetail renders the map card and map action with complete coordinates", async () => {
  const app = await open("./component-test-entry.tsx", {
    platform: "web",
    width: 390,
    height: 844,
    host: { params: { component: "place-detail-map", withCoordinates: true } },
  });
  await app.waitFor("id:place-map-card");
  expect(app.shows("id:place-map")).toBe(true);
  expect(app.shows("id:place-open-map")).toBe(true);
});

test("Web PlaceDetail omits the map card when coordinates are incomplete", async () => {
  const app = await open("./component-test-entry.tsx", {
    platform: "web",
    width: 390,
    height: 844,
    host: { params: { component: "place-detail-map", withCoordinates: false } },
  });
  expect(app.shows("id:place-map-card")).toBe(false);
  expect(app.shows("id:place-map")).toBe(false);
  expect(app.shows("id:place-open-map")).toBe(false);
});
