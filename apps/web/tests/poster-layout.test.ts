import { expect, test } from "nsh/test";
import type { ActivityDetail, LocationPublic } from "@gomate/app/core";
import {
  buildActivityPoster,
  buildPlacePoster,
  layoutPoster,
  normalizeCopy,
  POSTER_LAYOUT,
  PosterLayoutError,
  truncateToWidth,
  wrapLines,
  wrapUrlLines,
  type PosterFont,
  type PosterLayout,
  type PosterMeasurer,
  type PosterModel,
} from "@gomate/app/poster";

const PREVIEW_ORIGIN = "https://gomate-v2-web-preview.wujiahong2013.workers.dev";
const PROD_ORIGIN = "https://gomate-v2-web.wujiahong2013.workers.dev";
const UUID = "5f0c1e9a-3b7d-4c2e-9a10-8d6f4b2c7e11";

/** Approximates Chrome canvas metrics: CJK 1em, ASCII ~0.6em. */
function makeMeasurer(): PosterMeasurer {
  return {
    measureText(text: string, font: PosterFont): number {
      let width = 0;
      for (const ch of Array.from(text)) {
        const code = ch.charCodeAt(0);
        if (ch === " ") width += font.size * 0.28;
        else if (/[A-Za-z]/u.test(ch)) width += font.size * 0.62;
        else if (/[0-9]/u.test(ch)) width += font.size * 0.56;
        else if (code < 128) width += font.size * 0.45;
        else width += font.size;
      }
      return width;
    },
  };
}

/** Every character is 1em wide (for URL overflow tests). */
function makeWideMeasurer(): PosterMeasurer {
  return {
    measureText(text: string, font: PosterFont): number {
      return Array.from(text).length * font.size;
    },
  };
}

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

function expectLayoutError(fn: () => unknown, code: string): void {
  let caught: unknown = null;
  try {
    fn();
  } catch (error) {
    caught = error;
  }
  expect(caught instanceof PosterLayoutError).toBe(true);
  if (caught instanceof PosterLayoutError) expect(caught.code).toBe(code);
}

/** Asserts every text op stays inside the horizontal safe area (72..1008). */
function expectTextInsideSafeArea(layout: PosterLayout, measurer: PosterMeasurer): void {
  const L = POSTER_LAYOUT;
  for (const op of layout.ops) {
    if (op.op !== "text") continue;
    const width = measurer.measureText(op.text, op.font);
    expect(op.x).toBeGreaterThanOrEqual(L.margin - 0.01);
    expect(op.x + width).toBeLessThanOrEqual(L.margin + L.contentWidth + 0.51);
    expect(op.top).toBeGreaterThanOrEqual(L.safeTop);
    if (op.top >= L.footer.y) {
      expect(op.top + op.font.size).toBeLessThanOrEqual(L.height);
    } else {
      expect(op.top + op.font.size).toBeLessThanOrEqual(L.safeBottom);
    }
  }
}

// ---- Copy helpers ----------------------------------------------------------

test("layout: normalizeCopy collapses whitespace and trims", () => {
  expect(normalizeCopy("  第一行\n第二行\t结尾  ")).toBe("第一行 第二行 结尾");
  expect(normalizeCopy("   ")).toBe("");
});

test("layout: truncateToWidth fits, cuts with ellipsis, trims trailing punctuation", () => {
  const measure = (text: string) => Array.from(text).length * 10;
  expect(truncateToWidth("你好世界", 40, measure)).toBe("你好世界");
  expect(truncateToWidth("你好世界你好", 40, measure)).toBe("你好世…");
  // Trailing punctuation is dropped before the ellipsis.
  expect(truncateToWidth("你好世界，你好", 40, measure)).toBe("你好世…");
  expect(truncateToWidth("你好，世界你好", 40, measure)).toBe("你好…");
  expect(truncateToWidth("   ", 40, measure)).toBe("");
  // Ellipsis itself does not fit: return empty rather than overflow.
  expect(truncateToWidth("你好", 5, measure)).toBe("");
});

test("layout: wrapLines wraps CJK greedily and applies kinsoku (no leading punctuation)", () => {
  const measure = (text: string) => Array.from(text).length * 10;
  const lines = wrapLines("一二三，四五", 30, 4, measure);
  expect(lines).toEqual(["一二", "三，四", "五"]);
  // A line never starts with closing punctuation.
  for (const line of lines) {
    expect("，。、；：！？）》」』】…·".includes(line[0] ?? "")).toBe(false);
  }
});

test("layout: wrapLines keeps ASCII words together and breaks overlong words", () => {
  const measure = (text: string) => Array.from(text).length * 10;
  expect(wrapLines("周末 GoMate 散步", 60, 4, measure)).toEqual(["周末", "GoMate", "散步"]);
  expect(wrapLines("abcdefghij", 40, 4, measure)).toEqual(["abcd", "efgh", "ij"]);
});

test("layout: wrapLines truncates the last kept line with ellipsis at maxLines", () => {
  const measure = (text: string) => Array.from(text).length * 10;
  const lines = wrapLines("一二三四五六七八九十", 40, 2, measure);
  expect(lines.length).toBe(2);
  expect(lines[0]).toBe("一二三四");
  expect(lines[1]).toBe("五六七…");
  expect(wrapLines("", 40, 2, measure)).toEqual([]);
});

test("layout: wrapUrlLines breaks at any character, never alters text, returns null when too long", () => {
  const measure = (text: string) => Array.from(text).length * 10;
  const url = "https://gomate.test/activities/abc";
  const lines = wrapUrlLines(url, 100, 5, measure);
  expect(lines).not.toBeNull();
  if (lines === null) return;
  expect(lines.length).toBeLessThanOrEqual(5);
  expect(lines.join("")).toBe(url);
  for (const line of lines) expect(line.length * 10).toBeLessThanOrEqual(100);
  // Needs more lines than allowed.
  expect(wrapUrlLines(url, 100, 2, measure)).toBeNull();
  // A single character wider than the line cannot be laid out.
  expect(wrapUrlLines(url, 5, 10, measure)).toBeNull();
});

// ---- Full layout -----------------------------------------------------------

test("layout: activity poster (103-byte preview URL) uses M v6 at box 5 and integer QR pixels", () => {
  const measurer = makeMeasurer();
  const url = `${PREVIEW_ORIGIN}/activities/${UUID}`;
  expect(url.length).toBe(103);
  const model = buildActivityPoster(activity({ id: UUID }), {
    cityName: "深圳市",
    nowMs: Date.parse("2026-12-26T00:00:00.000Z"),
    url,
  });
  const layout = layoutPoster(model, measurer);
  const L = POSTER_LAYOUT;

  // Title: one line, 74/86, bottom 664; info rows start at 768.
  expect(layout.titleLines).toEqual(["南头古城巷弄散步"]);
  expect(layout.titleBottom).toBe(L.title.y + L.title.activity.lineHeight);
  expect(layout.titleBottom).toBeLessThanOrEqual(L.info.y);

  // Info: 2 rows max, 55 high, gap 8 → bottom 886, description starts 904.
  expect(layout.infoRows.length).toBeLessThanOrEqual(2);
  const infoBottom = layout.infoRows.reduce((bottom, row) => {
    for (const item of row) {
      expect(item.x).toBeGreaterThanOrEqual(L.margin);
      expect(item.x + item.w).toBeLessThanOrEqual(L.margin + L.contentWidth + 0.51);
      bottom = Math.max(bottom, item.y + item.h);
    }
    return bottom;
  }, 0);
  expect(infoBottom).toBeLessThanOrEqual(L.description.y - 18);

  // Description bottom ≤ 986, leaving ≥ 12px before the QR/right block at 1000.
  expect(layout.descriptionLines.length).toBeLessThanOrEqual(L.description.maxLines);
  expect(layout.descriptionBottom).toBeLessThanOrEqual(986);
  expect(L.qrCard.y - layout.descriptionBottom).toBeGreaterThanOrEqual(12);

  // QR card: 260×260 at (72,1000), M v6 → 41 modules, box 5, 245px drawn, offset 7.
  expect(layout.qr.cardX).toBe(72);
  expect(layout.qr.cardY).toBe(1000);
  expect(layout.qr.cardSize).toBe(260);
  expect(layout.qr.cardRadius).toBe(22);
  expect(layout.qr.level).toBe("M");
  expect(layout.qr.moduleCount).toBe(41);
  expect(layout.qr.box).toBe(5);
  expect(layout.qr.quiet).toBe(4);
  expect(layout.qr.drawnSize).toBe(245);
  expect(layout.qr.offset).toBe(7);
  expect(layout.qr.darkX).toBe(99);
  expect(layout.qr.darkY).toBe(1027);
  for (const key of [
    "cardX",
    "cardY",
    "cardSize",
    "box",
    "drawnSize",
    "offset",
    "darkX",
    "darkY",
  ] as const) {
    expect(Number.isInteger(layout.qr[key])).toBe(true);
  }
  // Every QR module rect is integer-aligned and inside the card.
  let darkModules = 0;
  for (const op of layout.ops) {
    if (op.op !== "rect" || op.w !== layout.qr.box || op.h !== layout.qr.box) continue;
    if (op.x < layout.qr.darkX || op.y < layout.qr.darkY) continue;
    if (op.x + op.w > layout.qr.darkX + layout.qr.moduleCount * layout.qr.box) continue;
    if (op.y + op.h > layout.qr.darkY + layout.qr.moduleCount * layout.qr.box) continue;
    darkModules += 1;
    for (const value of [op.x, op.y, op.x - layout.qr.darkX, op.y - layout.qr.darkY]) {
      expect(Number.isInteger(value)).toBe(true);
    }
  }
  expect(darkModules).toBeGreaterThan(0);
  expect(layout.qr.darkX - layout.qr.box * layout.qr.quiet).toBeGreaterThanOrEqual(layout.qr.cardX);
  expect(
    layout.qr.darkY + layout.qr.moduleCount * layout.qr.box + layout.qr.box * layout.qr.quiet,
  ).toBeLessThanOrEqual(layout.qr.cardY + layout.qr.cardSize);

  // URL text: break-anywhere at 28px, ≤ 3 lines, joins back to the QR payload.
  expect(layout.urlFontSize).toBe(28);
  expect(layout.urlLines.length).toBeGreaterThan(0);
  expect(layout.urlLines.length).toBeLessThanOrEqual(3);
  expect(layout.urlLines.join("")).toBe(model.url);
  expect(layout.urlTop).not.toBeNull();
  expect(layout.urlBottom).toBe(1188);
  expect(layout.urlTop!).toBeGreaterThanOrEqual(L.right.urlMinTop);
  expect(layout.urlLines.length * 34).toBe(layout.urlBottom! - layout.urlTop!);
  // Sign sits below the URL and ends at the safe-area bottom.
  const lastSignTop = L.right.signLineTops[1];
  expect(lastSignTop).toBeGreaterThan(layout.urlBottom!);
  expect(lastSignTop + L.right.signLineHeight).toBeLessThanOrEqual(L.safeBottom);
  // Hint starts at the top of the right block.
  const hint = layout.ops.find(
    (op) => op.op === "text" && op.text === model.qrHint && op.x === L.right.x,
  );
  expect(hint !== undefined).toBe(true);
  if (hint !== undefined && hint.op === "text") {
    expect(hint.top).toBeGreaterThanOrEqual(L.right.hintY);
    expect(hint.top).toBeLessThan(L.right.hintY + L.right.hintLineHeight);
  }

  expect(layout.footerBottom).toBeLessThanOrEqual(L.height);
  expectTextInsideSafeArea(layout, measurer);
});

test("layout: place poster uses 88px title line height and omits city in badge when absent", () => {
  const measurer = makeMeasurer();
  const url = `${PREVIEW_ORIGIN}/places/${UUID}`;
  expect(url.length).toBe(99);
  const model = buildPlacePoster(place({ id: UUID }), {
    cityName: "深圳市",
    nowMs: Date.parse("2026-12-26T00:00:00.000Z"),
    url,
  });
  expect(model.badge).toBe("周末号外 · 地点 · 深圳");
  const layout = layoutPoster(model, measurer);
  const L = POSTER_LAYOUT;
  expect(layout.titleLines.length).toBeGreaterThan(0);
  expect(layout.titleBottom).toBe(L.title.y + layout.titleLines.length * L.title.place.lineHeight);
  expect(L.title.place.lineHeight).toBe(88);
  // Preview place URL (99 bytes) still fits M v6 at box 5.
  expect(layout.qr.level).toBe("M");
  expect(layout.qr.moduleCount).toBe(41);
  expect(layout.qr.box).toBe(5);
  expect(layout.urlLines.join("")).toBe(url);
  expect(layout.urlBottom).toBe(1188);
  expect(layout.urlTop!).toBeGreaterThanOrEqual(L.right.urlMinTop);
  expectTextInsideSafeArea(layout, measurer);

  const noCity = buildPlacePoster(place({ id: UUID }), { cityName: null, url });
  expect(noCity.badge).toBe("周末号外 · 地点");
  expect(layoutPoster(noCity, measurer).titleLines.length).toBeGreaterThan(0);
});

test("layout: URL byte lengths — 95/103/106 pass on M v6, 107+ fails as qr_too_dense", () => {
  const measurer = makeMeasurer();
  const base = `${PROD_ORIGIN}/activities/${UUID}`;
  expect(base.length).toBe(95);
  const url103 = `${PREVIEW_ORIGIN}/activities/${UUID}`;
  expect(url103.length).toBe(103);
  const url106 = base + "?pad=123456";
  expect(url106.length).toBe(106);
  const url107 = base + "?pad=1234567";
  expect(url107.length).toBe(107);

  const layouts = [base, url103, url106].map((url) =>
    layoutPoster(
      buildActivityPoster(activity({ id: UUID }), {
        cityName: "深圳",
        nowMs: Date.parse("2026-12-26T00:00:00.000Z"),
        url,
      }),
      measurer,
    ),
  );
  for (const layout of layouts) {
    expect(layout.qr.level).toBe("M");
    expect(layout.qr.moduleCount).toBe(41);
    expect(layout.qr.box).toBe(5);
    expect(layout.qr.drawnSize).toBe(245);
    expect(layout.qr.offset).toBe(7);
    expect(layout.qr.darkX).toBe(99);
    expect(layout.qr.darkY).toBe(1027);
    expect(layout.urlLines.join("")).toBe(layout.model.url);
    expect(layout.urlBottom).toBe(1188);
    expect(layout.urlTop!).toBeGreaterThanOrEqual(POSTER_LAYOUT.right.urlMinTop);
  }

  const model107 = buildActivityPoster(activity({ id: UUID }), {
    cityName: "深圳",
    nowMs: Date.parse("2026-12-26T00:00:00.000Z"),

    url: url107,
  });
  expectLayoutError(() => layoutPoster(model107, measurer), "qr_too_dense");
});

test("layout: URL that fits the QR but not three lines at 22px fails as url_too_long", () => {
  const wide = makeWideMeasurer();
  // At 22px with 668px width only 30 chars fit per line → 90 chars over 3 lines.
  // 104 ASCII bytes still fit M v6 (41 modules, box 5), so the QR plan succeeds
  // but the readable URL cannot fit three lines.
  const url = `${PROD_ORIGIN}/activities/${UUID}?abcdefgh`;
  expect(url.length).toBe(104);
  const model = buildActivityPoster(activity({ id: UUID }), {
    cityName: "深圳",
    nowMs: Date.parse("2026-12-26T00:00:00.000Z"),
    url,
  });
  expectLayoutError(() => layoutPoster(model, wide), "url_too_long");
});

test("layout: long copy truncates title/description, keeps host and drops optional address first", () => {
  const measurer = makeMeasurer();
  const longText = "周末一起去南头古城散步看老房子喝咖啡逛小店拍照片聊聊天认识新朋友一起";
  const longName = "一个名字特别特别长的城市漫步地点用来测试高度截断与换行";
  const longHost = "昵称非常非常非常非常非常非常非常非常非常非常长的发起人".repeat(2);
  const longAddress = "广东省深圳市南山区南头街道某条特别长的巷子里面一栋老房子的详细地址说明";
  const base = buildActivityPoster(activity({ id: UUID }), { cityName: "深圳市" });
  const model: PosterModel = {
    ...base,
    title: longText + longText,
    description: longText + longText,
    info: [
      {
        kind: "pill",
        tone: "amber",
        text: "12月26日 周六 · 16:30 – 18:00",
        optional: false,
      },
      { kind: "pill", tone: "pink", text: "3/5 · 还空着 2 个位", optional: false },
      { kind: "pill", tone: "card", text: `地点 · ${longName}`, optional: false },
      { kind: "host", text: `发起人 ${longHost}` },
      { kind: "pill", tone: "card", text: `地址 · ${longAddress}`, optional: true },
    ],
  };
  const layout = layoutPoster(model, measurer);
  const L = POSTER_LAYOUT;

  expect(layout.titleLines.length).toBe(2);
  expect(layout.titleLines[1]!.endsWith("…")).toBe(true);
  expect(layout.titleBottom).toBe(L.title.y + 2 * L.title.activity.lineHeight);
  expect(layout.titleBottom).toBeLessThanOrEqual(L.info.y);

  expect(layout.descriptionLines.length).toBe(2);
  expect(layout.descriptionLines[1]!.endsWith("…")).toBe(true);
  expect(layout.descriptionBottom).toBe(L.description.y + 2 * L.description.lineHeight);
  expect(layout.descriptionBottom).toBe(986);
  expect(L.qrCard.y - layout.descriptionBottom).toBeGreaterThanOrEqual(12);

  expect(layout.infoRows.length).toBe(2);
  const placements = layout.infoRows.flat();
  for (const item of placements) {
    expect(item.x).toBeGreaterThanOrEqual(L.margin);
    expect(item.x + item.w).toBeLessThanOrEqual(L.margin + L.contentWidth + 0.51);
    expect(["pill", "host"].includes(item.kind)).toBe(true);
  }
  // At most two pills per row.
  for (const row of layout.infoRows) {
    expect(row.filter((item) => item.kind === "pill").length).toBeLessThanOrEqual(2);
  }
  // Host is never squeezed out; a long nickname is truncated at the tail with 「…」.
  const hosts = placements.filter((item) => item.kind === "host");
  expect(hosts.length).toBe(1);
  expect(hosts[0]!.text.startsWith("发起人 ")).toBe(true);
  expect(hosts[0]!.text.endsWith("…")).toBe(true);
  // The optional address pill is the one shortened/omitted first.
  const addresses = placements.filter(
    (item) => item.kind === "pill" && item.text.startsWith("地址 · "),
  );
  for (const address of addresses) {
    expect(address.text.endsWith("…")).toBe(true);
  }
  // Content row bottom stays clear of description.
  const infoBottom = placements.reduce((bottom, item) => Math.max(bottom, item.y + item.h), 0);
  expect(infoBottom).toBeLessThanOrEqual(L.description.y - 18);

  expect(layout.urlLines.join("")).toBe(model.url);
  expectTextInsideSafeArea(layout, measurer);
});

test("layout: an extremely long host nickname alone is truncated to the 936px content width", () => {
  const measurer = makeMeasurer();
  const base = buildActivityPoster(activity({ id: UUID }), { cityName: "深圳市" });
  const model: PosterModel = {
    ...base,
    info: [{ kind: "host", text: `发起人 ${"很长的昵称".repeat(40)}` }],
  };
  const layout = layoutPoster(model, measurer);
  expect(layout.infoRows.length).toBe(1);
  const host = layout.infoRows[0]![0]!;
  expect(host.kind).toBe("host");
  expect(host.text.startsWith("发起人 ")).toBe(true);
  expect(host.text.endsWith("…")).toBe(true);
  expect(host.x).toBe(POSTER_LAYOUT.margin);
  expect(host.x + host.w).toBeLessThanOrEqual(
    POSTER_LAYOUT.margin + POSTER_LAYOUT.contentWidth + 0.51,
  );
  expectTextInsideSafeArea(layout, measurer);
});
