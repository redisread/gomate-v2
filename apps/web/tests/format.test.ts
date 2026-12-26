import { expect, test } from "nsh/test";
import {
  activityDateLine,
  activityDateTime,
  activityDurationLabel,
  activityTimeRange,
  tripDateLabel,
} from "@gomate/app/core";

const NOW_MS = Date.parse("2026-12-26T00:00:00.000Z");

test("format: uses compact Chinese date and omits the default Shenzhen timezone", () => {
  expect(activityDateLine("2026-12-26T08:30:00.000Z", "Asia/Shanghai", NOW_MS)).toBe(
    "12月26日 周六",
  );
  expect(activityDateTime("2026-12-26T08:30:00.000Z", "Asia/Shanghai", NOW_MS)).toBe(
    "12月26日 周六 16:30",
  );
  expect(activityDateTime("2026-12-26T08:30:00.000Z", "UTC", NOW_MS)).toBe(
    "12月26日 周六 08:30 · UTC",
  );
  expect(tripDateLabel("2026-12-26T08:30:00.000Z", "Asia/Shanghai", NOW_MS)).toBe("12月26日 周六");
});

test("format: includes the year when the activity crosses the current year", () => {
  expect(activityDateLine("2027-01-01T00:00:00.000Z", "Asia/Shanghai", NOW_MS)).toBe(
    "2027年1月1日 周五",
  );
});

test("format: keeps a non-default timezone label", () => {
  expect(activityDateLine("2026-12-26T08:30:00.000Z", "UTC", NOW_MS)).toBe("12月26日 周六 · UTC");
});

test("format: uses an en dash and a compact Chinese duration", () => {
  expect(
    activityTimeRange("2026-12-26T08:30:00.000Z", "2026-12-26T10:30:00.000Z", "Asia/Shanghai"),
  ).toBe("16:30 – 18:30");
  expect(activityDurationLabel("2026-12-26T08:30:00.000Z", "2026-12-26T16:30:00.000Z")).toBe(
    "8小时",
  );
  expect(activityDurationLabel("2026-12-26T08:30:00.000Z", "2026-12-26T10:00:00.000Z")).toBe(
    "1小时30分",
  );
  expect(activityDurationLabel("2026-12-26T08:30:00.000Z", "2026-12-26T09:15:00.000Z")).toBe(
    "45分钟",
  );
  expect(activityDurationLabel("2026-12-26T08:30:00.000Z", "2026-12-26T08:30:20.000Z")).toBe("");
});
