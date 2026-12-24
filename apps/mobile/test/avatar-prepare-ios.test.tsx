import { expect, test } from "nsh/test";
import { openDeterministic as open } from "../test-fixtures";

/**
 * Regression guard for the #51 iOS bug: with a real native canvas, re-encoding
 * the picked image produced a fully transparent PNG (drawImage loads
 * asynchronously). On NSH's native hosts the picker's bytes must pass through
 * as they are instead. Headless runs pass the same assertions; on the iOS
 * Simulator (`nsh test --target ios --device <UDID> test/avatar-prepare-ios.test.tsx`)
 * this fails against the old canvas path and passes with the native pass-through.
 */

const FIXTURE = "./fixtures/avatar-prepare-showcase.tsx";

interface PreparedCase {
  name: string;
  ok: boolean;
  issue?: string;
  type?: string;
  fileName?: string;
  width?: number;
  height?: number;
  size?: number;
  sameBytes?: boolean;
}

test("native avatar preparation keeps the picker bytes instead of the async canvas", async () => {
  const app = await open(FIXTURE, { platform: "ios" });
  await app.waitUntil(() => app.texts().some((text) => text.includes('"done":true')));
  const raw = app.texts().find((text) => text.includes('"done":true'));
  const parsed = JSON.parse(raw ?? "{}") as { done?: boolean; cases?: PreparedCase[] };
  expect(parsed.done).toBe(true);
  const cases = parsed.cases ?? [];
  expect(cases.map((entry) => entry.name)).toEqual(["photo", "camera"]);

  const [png, jpeg] = cases;
  expect(png?.ok).toBe(true);
  expect(png?.type).toBe("image/png");
  expect(png?.fileName).toBe("photo.png");
  expect(png?.width).toBe(4);
  expect(png?.height).toBe(4);
  expect(png?.sameBytes).toBe(true);

  expect(jpeg?.ok).toBe(true);
  expect(jpeg?.type).toBe("image/jpeg");
  expect(jpeg?.fileName).toBe("camera.jpg");
  expect(jpeg?.width).toBe(4);
  expect(jpeg?.height).toBe(4);
  expect(jpeg?.sameBytes).toBe(true);
});
