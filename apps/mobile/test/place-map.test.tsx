import { expect, test } from "nsh/test";
import { openDeterministic as open } from "../test-fixtures";

async function launch(withCoordinates: boolean) {
  return open("./fixtures/place-map-showcase.tsx", {
    platform: "ios",
    width: 390,
    height: 844,
    host: {
      params: {
        api_base: "https://gomate.live",
        withCoordinates,
      },
    },
  });
}

test("mobile PlaceDetail renders the map card and external map action when coordinates exist", async () => {
  const app = await launch(true);
  await app.waitFor("id:place-map-card");
  expect(app.shows("id:place-map")).toBe(true);
  expect(app.shows("id:place-open-map")).toBe(true);
});

test("mobile PlaceDetail hides the map card when coordinates are absent", async () => {
  const app = await launch(false);
  expect(app.shows("id:place-map-card")).toBe(false);
  expect(app.shows("id:place-map")).toBe(false);
  expect(app.shows("id:place-open-map")).toBe(false);
});
