import { expect, test } from "nsh/test";
import type { ActivityDetail, LocationPublic } from "@gomate/app/core";
import { POSTER_COPY } from "@gomate/app/core";
import {
  buildActivityPoster,
  buildPlacePoster,
  canPosterActivity,
  encodeQrMatrix,
  placeShareUrl,
  planQr,
  posterHostLine,
  posterSpotsText,
  posterSuitableText,
  QR_CARD,
  QR_MIN_BOX,
  QR_QUIET_MODULES,
} from "@gomate/app/poster";

const PREVIEW_ORIGIN = "https://gomate-v2-web-preview.wujiahong2013.workers.dev";
const PROD_ORIGIN = "https://gomate-v2-web.wujiahong2013.workers.dev";
const UUID = "5f0c1e9a-3b7d-4c2e-9a10-8d6f4b2c7e11";

function activity(overrides: Partial<ActivityDetail> = {}): ActivityDetail {
  return {
    id: "act-1",
    title: "南头古城巷弄散步",
    description: "从南门牌坊走到中山公园，约 2 公里。",
    type: "citywalk",
    tags: [],
    primary_location: {
      id: "loc-1",
      name: "南头古城",
      address: "深圳市南山区南头街道",
      cover_image: null,
    },
    is_multi_stop: false,
    starts_at: "2026-12-26T08:30:00.000Z",
    ends_at: "2026-12-26T10:00:00.000Z",
    timezone: "Asia/Shanghai",
    capacity: 5,
    going_count: 3,
    spots_left: 2,
    recruitment_open: true,
    lifecycle: "pending_confirmation",
    plan_revision: 1,
    confirmed_at: null,
    cancelled_at: null,
    host: { nickname: "阿晴", avatar_url: null },
    created_at: "2026-12-19T08:00:00.000Z",
    updated_at: "2026-12-19T08:00:00.000Z",
    viewer: null,
    ...overrides,
  };
}

function place(overrides: Partial<LocationPublic> = {}): LocationPublic {
  return {
    id: "loc-1",
    region_id: "region-sz",
    name: "南头古城",
    description: "街巷里是城墙遗迹、老屋和小店。",
    address: "深圳市南山区南头街道",
    suitable_activity_types: ["citywalk", "food_and_drink"],
    tags: [],
    images: [],
    open_activity_count: 2,
    ...overrides,
  };
}

function matrixRows(size: number, isDark: (row: number, col: number) => boolean): string[] {
  const rows: string[] = [];
  for (let r = 0; r < size; r += 1) {
    let line = "";
    for (let c = 0; c < size; c += 1) line += isDark(r, c) ? "#" : ".";
    rows.push(line);
  }
  return rows;
}

// ---- QR plan ---------------------------------------------------------------

test("qr: plan uses Q first when a short URL keeps box ≥ 5, and draws integer pixels", () => {
  const url = "https://gomate.test/activities/act-1";
  const outcome = planQr(url);
  expect(outcome.ok).toBe(true);
  if (!outcome.ok) return;
  const { plan } = outcome;
  expect(plan.level).toBe("Q");
  expect(plan.box).toBeGreaterThanOrEqual(QR_MIN_BOX);
  expect(Number.isInteger(plan.box)).toBe(true);
  expect(Number.isInteger(plan.offset)).toBe(true);
  expect(Number.isInteger(plan.darkX)).toBe(true);
  expect(Number.isInteger(plan.darkY)).toBe(true);
  expect(plan.quiet).toBe(QR_QUIET_MODULES);
  expect(plan.drawnSize).toBe(plan.box * (plan.matrix.size + QR_QUIET_MODULES * 2));
  expect(plan.drawnSize).toBeLessThanOrEqual(QR_CARD.size - 2 * QR_CARD.padding);
  expect(plan.offset).toBe(Math.floor((QR_CARD.size - plan.drawnSize) / 2));
  expect(plan.darkX).toBe(QR_CARD.x + plan.offset + QR_QUIET_MODULES * plan.box);
  expect(plan.darkY).toBe(QR_CARD.y + plan.offset + QR_QUIET_MODULES * plan.box);
  // Short URL: Q version 4 → 33 modules + 8 quiet cells = 41 cells → box 6, 246px.
  expect(plan.matrix.size).toBe(33);
  expect(plan.level).toBe("Q");
  expect(plan.box).toBe(6);
  expect(plan.drawnSize).toBe(246);
  expect(plan.offset).toBe(7);
});

test("qr: real preview/prod activity and place URLs fit on M v6 at box 5 (option D)", () => {
  const urls = [
    `${PREVIEW_ORIGIN}/activities/${UUID}`,
    `${PREVIEW_ORIGIN}/places/${UUID}`,
    `${PROD_ORIGIN}/activities/${UUID}`,
    `${PROD_ORIGIN}/places/${UUID}`,
  ];
  expect(urls.map((url) => url.length)).toEqual([103, 99, 95, 91]);
  for (const url of urls) {
    // Q cannot hold these at box ≥ 5 (v8: 49 modules → box 3).
    const q = encodeQrMatrix(url, "Q");
    expect(q === null || q.size >= 41).toBe(true);
    const outcome = planQr(url);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) continue;
    const { plan } = outcome;
    expect(plan.level).toBe("M");
    expect(plan.matrix.size).toBe(41);
    expect(plan.box).toBe(5);
    expect(plan.drawnSize).toBe(245);
    expect(plan.offset).toBe(7);
    expect(plan.darkX).toBe(72 + 7 + 4 * 5);
    expect(plan.darkY).toBe(1000 + 7 + 4 * 5);
  }
});

test("qr: level falls back from Q to M when Q is too dense for box ≥ 5", () => {
  // 79 bytes: Q needs version 7 (45 modules → box 4) → M needs version 5 (37 modules → box 5).
  const url = `https://gomate.test/activities/${UUID}abcdefghijkl`;
  expect(url.length).toBe(79);
  const q = encodeQrMatrix(url, "Q");
  expect(q !== null && q.size === 45).toBe(true);
  const outcome = planQr(url);
  expect(outcome.ok).toBe(true);
  if (!outcome.ok) return;
  expect(outcome.plan.level).toBe("M");
  expect(outcome.plan.matrix.size).toBe(37);
  expect(outcome.plan.box).toBe(5);
});

test("qr: 106 bytes passes on M v6; 107+ bytes fails instead of drawing a dense code", () => {
  const ok103 = `${PREVIEW_ORIGIN}/activities/${UUID}`;
  expect(ok103.length).toBe(103);
  const passedReal = planQr(ok103);
  expect(passedReal.ok).toBe(true);
  if (passedReal.ok) {
    expect(passedReal.plan.level).toBe("M");
    expect(passedReal.plan.matrix.size).toBe(41);
    expect(passedReal.plan.box).toBe(5);
  }

  const ok106 = `${PREVIEW_ORIGIN}/activities/${UUID}aaa`;
  expect(ok106.length).toBe(106);
  const passed = planQr(ok106);
  expect(passed.ok).toBe(true);
  if (passed.ok) {
    expect(passed.plan.level).toBe("M");
    expect(passed.plan.matrix.size).toBe(41);
    expect(passed.plan.box).toBe(5);
  }

  const tooDense = `${PREVIEW_ORIGIN}/activities/${UUID}aaaa`;
  expect(tooDense.length).toBe(107);
  const dense = planQr(tooDense);
  expect(dense.ok).toBe(false);
  if (!dense.ok) expect(dense.reason).toBe("qr_too_dense");

  const absurd = `${PREVIEW_ORIGIN}/activities/${"x".repeat(2400)}`;
  const long = planQr(absurd);
  expect(long.ok).toBe(false);
  if (!long.ok) expect(long.reason).toBe("qr_too_long");
});

test("qr: matrix snapshot for a known URL is deterministic", () => {
  const matrix = encodeQrMatrix("https://gomate.test/activities/act-1", "Q");
  expect(matrix !== null).toBe(true);
  if (matrix === null) return;
  expect(matrix.size).toBe(33);
  const rows = matrixRows(matrix.size, matrix.isDark);
  // 33×33 rows; corners have finder patterns (first 7 modules of row 0 all dark).
  expect(rows.length).toBe(33);
  expect(rows.every((row) => row.length === 33)).toBe(true);
  expect(rows[0]!.slice(0, 7)).toBe("#######");
  expect(rows[0]!.slice(7, 8)).toBe(".");
  expect(rows[7]!.slice(0, 7)).toBe(".......");
  expect(rows[7]![7]).toBe(".");
  // Deterministic: the same URL produces the same matrix.
  const again = encodeQrMatrix("https://gomate.test/activities/act-1", "Q");
  expect(again !== null && matrixRows(again.size, again.isDark)).toEqual(rows);
  // Different data changes the matrix.
  const other = encodeQrMatrix("https://gomate.test/activities/act-2", "Q");
  expect(other !== null && matrixRows(other.size, other.isDark)).not.toEqual(rows);
  // The three finder patterns: top-left, top-right and bottom-left corners.
  expect(rows[0]!.slice(26, 33)).toBe("#######");
  expect(rows[32]!.slice(0, 7)).toBe("#######");
  expect(rows[6]!.slice(26, 33)).toBe("#######");
  expect(rows[7]!.slice(26, 33)).toBe(".......");
  // The timing pattern (row 6) alternates dark/light between the finders.
  expect(rows[6]![8]).toBe("#");
  expect(rows[6]![9]).toBe(".");
});

// ---- Poster model ----------------------------------------------------------

test("poster: only recruiting, confirmed and ongoing activities are eligible", () => {
  expect(canPosterActivity({ lifecycle: "pending_confirmation" })).toBe(true);
  expect(canPosterActivity({ lifecycle: "confirmed" })).toBe(true);
  expect(canPosterActivity({ lifecycle: "in_progress" })).toBe(true);
  expect(canPosterActivity({ lifecycle: "ended" })).toBe(false);
  expect(canPosterActivity({ lifecycle: "cancelled" })).toBe(false);
  expect(canPosterActivity({ lifecycle: "unformed" })).toBe(false);
});

test("poster: spots pill copy covers recruiting, full, confirmed and ongoing", () => {
  const base: Pick<
    ActivityDetail,
    "lifecycle" | "going_count" | "capacity" | "spots_left" | "recruitment_open"
  > = {
    lifecycle: "pending_confirmation",
    going_count: 3,
    capacity: 5,
    spots_left: 2,
    recruitment_open: true,
  };
  expect(posterSpotsText(base)).toBe("3/5 · 还空着 2 个位");
  expect(posterSpotsText({ ...base, spots_left: 0, going_count: 5 })).toBe("已满员 · 5/5 人");
  expect(posterSpotsText({ ...base, lifecycle: "confirmed", recruitment_open: false })).toBe(
    "已成行 · 3/5 人",
  );
  expect(posterSpotsText({ ...base, lifecycle: "in_progress", spots_left: 0 })).toBe(
    "进行中 · 3/5 人",
  );
});

test("poster: host line and suitable types follow the agreed copy", () => {
  expect(posterHostLine("阿晴")).toBe("发起人 阿晴");
  expect(posterHostLine("  阿晴  ")).toBe("发起人 阿晴");
  expect(posterHostLine(null)).toBe("发起人");
  expect(posterHostLine("   ")).toBe("发起人");
  expect(posterSuitableText(["citywalk", "food_and_drink", "hiking"])).toBe("适合 城市漫步 · 美食");
  expect(posterSuitableText(["hiking"])).toBe("适合 徒步");
  expect(posterSuitableText([])).toBeNull();
  expect(posterSuitableText(["unknown"])).toBeNull();
});

test("poster: activity model carries the agreed fields and order", () => {
  const url = `${PREVIEW_ORIGIN}/activities/${UUID}`;
  const model = buildActivityPoster(activity({ id: UUID }), {
    cityName: "深圳市",
    nowMs: Date.parse("2026-12-26T00:00:00.000Z"),
    url,
  });
  expect(model.kind).toBe("activity");
  expect(model.fileName).toBe(`gomate-activity-${UUID}-poster.png`);
  expect(model.url).toBe(url);
  expect(model.badge).toBe("周末号外 · 深圳");
  expect(model.cover.initial).toBe("南");
  expect(model.cover.typeLabel).toBe("城市漫步");
  expect(model.title).toBe("南头古城巷弄散步");
  // Order: time → spots → location → host → (optional) address.
  expect(
    model.info.map((item) => (item.kind === "pill" ? item.text : `host:${item.text}`)),
  ).toEqual([
    "12月26日 周六 · 16:30 – 18:00",
    "3/5 · 还空着 2 个位",
    "地点 · 南头古城",
    "host:发起人 阿晴",
    "地址 · 深圳市南山区南头街道",
  ]);
  const tones = model.info.map((item) => (item.kind === "pill" ? item.tone : "host"));
  expect(tones).toEqual(["amber", "pink", "card", "host", "card"]);
  const address = model.info[model.info.length - 1]!;
  expect(address.kind === "pill" && address.optional).toBe(true);
  expect(model.description).toBe("从南门牌坊走到中山公园，约 2 公里。");
  expect(model.qrHint).toBe("长按扫码，一起去");
  expect(model.signLines).toEqual(["GoMate · 把周末想出去走走的人", "凑到一起"]);
  expect(model.footerLeft).toBe("周末号外 · GoMate");
  expect(model.footerRight).toBe("把周末想出去走走的人凑到一起");
});

test("poster: activity edge cases — empty description/address, no nickname, no city", () => {
  const model = buildActivityPoster(
    activity({
      description: "",
      host: { nickname: null, avatar_url: null },
      primary_location: { id: "loc-2", name: "深圳湾公园", address: null, cover_image: null },
    }),
    { cityName: null },
  );
  expect(model.badge).toBe("周末号外");
  expect(model.description).toBe("");
  expect(model.info.some((item) => item.kind === "pill" && item.text.startsWith("地址 · "))).toBe(
    false,
  );
  expect(model.info.some((item) => item.kind === "host" && item.text === "发起人")).toBe(true);
  expect(model.info.some((item) => item.kind === "pill" && item.text === "地点 · 深圳湾公园")).toBe(
    true,
  );
  // Default URL comes from activityShareUrl(id) when no override is given.
  expect(model.url.endsWith("/activities/act-1")).toBe(true);
});

test("poster: place model carries address, suitable types, activity count and badge", () => {
  const url = `${PREVIEW_ORIGIN}/places/${UUID}`;
  const model = buildPlacePoster(place({ id: UUID }), {
    cityName: "深圳",
    nowMs: Date.parse("2026-12-26T00:00:00.000Z"),
    url,
  });
  expect(model.kind).toBe("place");
  expect(model.fileName).toBe(`gomate-place-${UUID}-poster.png`);
  expect(model.url).toBe(url);
  expect(model.badge).toBe("周末号外 · 地点 · 深圳");
  expect(model.cover.typeLabel).toBe("地点");
  expect(model.cover.initial).toBe("南");
  expect(model.title).toBe("南头古城");
  expect(
    model.info.map((item) => (item.kind === "pill" ? `${item.tone}:${item.text}` : "host")),
  ).toEqual([
    "card:地址 · 深圳市南山区南头街道",
    "card:适合 城市漫步 · 美食",
    "pink:2 个活动可加入",
  ]);
  expect(model.qrHint).toBe("长按扫码，看看这儿");
  expect(model.description).toBe("街巷里是城墙遗迹、老屋和小店。");
});

test("poster: place with zero open activities, no address, no suitable types, no city", () => {
  const model = buildPlacePoster(
    place({
      address: null,
      suitable_activity_types: [],
      open_activity_count: 0,
      description: "",
    }),
    { cityName: null },
  );
  expect(model.badge).toBe("周末号外 · 地点");
  expect(model.info).toEqual([
    { kind: "pill", tone: "card", text: "暂无活动，先去踩个点", optional: false },
  ]);
  expect(model.description).toBe("");
  expect(model.url).toBe(placeShareUrl("loc-1"));
});

test("poster: place link uses the public /places/{id} route with encoded id", () => {
  const built = buildPlacePoster(place({ id: "loc 1/2" }));
  expect(built.url.endsWith("/places/loc%201%2F2")).toBe(true);
});

test("poster: visible copy has no emoji, contact details or internal ids", () => {
  const model = buildActivityPoster(activity(), {
    cityName: "深圳",
    nowMs: Date.parse("2026-12-26T00:00:00.000Z"),
    url: `${PREVIEW_ORIGIN}/activities/${UUID}`,
  });
  const emoji = /\p{Extended_Pictographic}/u;
  const copyStrings: string[] = [];
  const collect = (value: unknown): void => {
    if (typeof value === "string") copyStrings.push(value);
    else if (Array.isArray(value)) value.forEach(collect);
    else if (typeof value === "object" && value !== null) Object.values(value).forEach(collect);
  };
  collect(model.info.map((item) => item.text));
  collect([model.badge, model.title, model.description, model.qrHint, model.signLines]);
  collect([model.footerLeft, model.footerRight, model.cover.typeLabel]);
  for (const text of copyStrings) {
    expect(emoji.test(text)).toBe(false);
    expect(/@|\b1[3-9]\d{9}\b|微信|电话/u.test(text)).toBe(false);
  }
  for (const value of Object.values(POSTER_COPY)) {
    // ↗ on the place share entry mirrors the existing 「分享活动 ↗」 label and
    // is a text arrow, not an emoji presentation character.
    if (typeof value === "string" && value !== POSTER_COPY.placeShare) {
      expect(emoji.test(value)).toBe(false);
    }
  }
  // Internal ids only appear in the URL / file name, never in the visible copy.
  expect(copyStrings.some((text) => text.includes(UUID))).toBe(false);
  expect(POSTER_COPY.brand).toBe("GoMate");
  expect(POSTER_COPY.entry).toBe("生成海报");
  expect(POSTER_COPY.saveWeb).toBe("下载图片");
  expect(POSTER_COPY.copy).toBe("复制图片");
});
