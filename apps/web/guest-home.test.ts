import { expect, test } from "nsh/test";
import type { ActivityPublic, LocationPublic, Paged } from "@gomate/app/types";
import {
  GUEST_COVER_PALETTES,
  GUEST_RECENT_KEY,
  GUEST_RECENT_MAX,
  coverInitial,
  coverPalette,
  drawPlace,
  fetchAllPages,
  hashPlaceId,
  hotActivities,
  hotPlaces,
  normalizeRecent,
  placeCoverSrc,
  readRecent,
  splitGuestDescription,
  writeRecent,
  type GuestRecentStorage,
} from "@gomate/app/guest-home";
import { hostCredit } from "@gomate/app/messages";

function place(id: string, overrides: Partial<LocationPublic> = {}): LocationPublic {
  return {
    id,
    region_id: "region-1",
    name: `地点 ${id}`,
    description: `描述 ${id}`,
    address: "深圳市南山区",
    suitable_activity_types: ["citywalk"],
    tags: [],
    images: [],
    open_activity_count: 0,
    ...overrides,
  };
}

function activity(id: string, overrides: Partial<ActivityPublic> = {}): ActivityPublic {
  return {
    id,
    title: `活动 ${id}`,
    description: "描述",
    type: "citywalk",
    tags: [],
    primary_location: {
      id: "loc-1",
      name: "南头古城",
      address: "深圳市南山区",
      cover_image: null,
    },
    is_multi_stop: false,
    starts_at: "2026-12-26T08:30:00.000Z",
    ends_at: "2026-12-26T10:00:00.000Z",
    timezone: "Asia/Shanghai",
    capacity: 5,
    going_count: 1,
    spots_left: 4,
    recruitment_open: true,
    lifecycle: "pending_confirmation",
    plan_revision: 1,
    confirmed_at: null,
    cancelled_at: null,
    host: { nickname: "阿晴", avatar_url: null },
    created_at: "2026-12-19T08:00:00.000Z",
    updated_at: "2026-12-19T08:00:00.000Z",
    ...overrides,
  };
}

function memoryStorage(initial: Record<string, string> = {}): GuestRecentStorage & {
  data: Record<string, string>;
} {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => (key in data ? (data[key] ?? null) : null),
    setItem: (key, value) => {
      data[key] = value;
    },
  };
}

test("drawPlace picks equally likely indexes from the candidates with the injected rng", () => {
  const pool = [place("a"), place("b"), place("c")];
  expect(drawPlace([], [])).toBe(null);
  expect(drawPlace(pool, [], () => 0)?.place.id).toBe("a");
  expect(drawPlace(pool, [], () => 0.3333)?.place.id).toBe("a");
  expect(drawPlace(pool, [], () => 1 / 3)?.place.id).toBe("b");
  expect(drawPlace(pool, [], () => 0.6666)?.place.id).toBe("b");
  expect(drawPlace(pool, [], () => 2 / 3)?.place.id).toBe("c");
  expect(drawPlace(pool, [], () => 0.999999)?.place.id).toBe("c");
  // Out-of-range rng values are clamped instead of indexing past the array.
  expect(drawPlace(pool, [], () => 1)?.place.id).toBe("c");
  expect(drawPlace(pool, [], () => -1)?.place.id).toBe("a");
  expect(drawPlace(pool, [], () => Number.NaN)?.place.id).toBe("a");
});

test("drawPlace avoids recently drawn places and reports how many were skipped", () => {
  const pool = [place("a"), place("b"), place("c")];
  const first = drawPlace(pool, ["a"], () => 0);
  expect(first?.place.id).toBe("b");
  expect(first?.avoided).toBe(1);
  expect(first?.recent).toEqual(["a", "b"]);

  const second = drawPlace(pool, ["a", "b"], () => 0.5);
  expect(second?.place.id).toBe("c");
  expect(second?.avoided).toBe(2);
  expect(second?.recent).toEqual(["a", "b", "c"]);

  // Ids not in the pool do not count as avoided pool places.
  const foreign = drawPlace(pool, ["somewhere-else"], () => 0);
  expect(foreign?.place.id).toBe("a");
  expect(foreign?.avoided).toBe(0);
  expect(foreign?.recent).toEqual(["somewhere-else", "a"]);
});

test("drawPlace falls back to the whole pool when everything was drawn recently", () => {
  const pool = [place("a"), place("b")];
  const all = drawPlace(pool, ["a", "b"], () => 0);
  expect(all?.place.id).toBe("a");
  expect(all?.avoided).toBe(0);
  expect(all?.recent).toEqual(["b", "a"]);
});

test("the recent list dedupes with the newest last and keeps at most 10", () => {
  expect(normalizeRecent(["a", "b", "a"])).toEqual(["b", "a"]);
  expect(normalizeRecent([])).toEqual([]);
  const many = Array.from({ length: 12 }, (_, i) => `loc-${i}`);
  const kept = normalizeRecent(many);
  expect(kept).toEqual(many.slice(-GUEST_RECENT_MAX));
  expect(GUEST_RECENT_MAX).toBe(10);
  expect(normalizeRecent([...kept, kept[0]!])).toEqual([...kept.slice(1), kept[0]!]);
});

test("recent storage reads/writes JSON and degrades safely when unavailable or corrupt", () => {
  const storage = memoryStorage();
  expect(readRecent(storage)).toEqual([]);
  writeRecent(["a", "b", "a"], storage);
  expect(storage.data[GUEST_RECENT_KEY]).toBe(JSON.stringify(["b", "a"]));
  expect(readRecent(storage)).toEqual(["b", "a"]);

  expect(readRecent(memoryStorage({ [GUEST_RECENT_KEY]: "{not json" }))).toBe(null);
  expect(readRecent(memoryStorage({ [GUEST_RECENT_KEY]: '{"ids":["a"]}' }))).toBe(null);
  expect(readRecent(memoryStorage({ [GUEST_RECENT_KEY]: '["a", 2]' }))).toBe(null);
  expect(readRecent(null)).toBe(null);

  const throwing: GuestRecentStorage = {
    getItem: () => {
      throw new Error("blocked");
    },
    setItem: () => {
      throw new Error("quota");
    },
  };
  expect(readRecent(throwing)).toBe(null);
  expect(() => writeRecent(["a"], throwing)).not.toThrow();
  // Missing global sessionStorage (headless/node) must not throw either.
  expect(() => readRecent()).not.toThrow();
  expect(() => writeRecent(["a"])).not.toThrow();
});

test("hotActivities sorts by going_count desc, starts_at asc, id asc and takes 3", () => {
  const unsorted = [
    activity("act-5", { going_count: 1, starts_at: "2026-12-20T01:00:00.000Z" }),
    activity("act-4", { going_count: 3, starts_at: "2026-12-26T10:00:00.000Z" }),
    activity("act-3", { going_count: 3, starts_at: "2026-12-26T10:00:00.000Z" }),
    activity("act-2", { going_count: 3, starts_at: "2026-12-26T09:00:00.000Z" }),
    activity("act-1", { going_count: 5, starts_at: "2026-12-26T08:00:00.000Z" }),
  ];
  const ids = hotActivities(unsorted).map((item) => item.id);
  expect(ids).toEqual(["act-1", "act-2", "act-3"]);
  // The API order is preserved for callers that expand to the full list.
  expect(unsorted.map((item) => item.id)).toEqual(["act-5", "act-4", "act-3", "act-2", "act-1"]);
  expect(hotActivities(unsorted, 5).map((item) => item.id)).toEqual([
    "act-1",
    "act-2",
    "act-3",
    "act-4",
    "act-5",
  ]);
  // Fewer than 3 activities are shown as they are.
  expect(hotActivities([activity("only")]).map((item) => item.id)).toEqual(["only"]);
});

test("hotPlaces ranks places with open activities and fills the remaining slots in API order", () => {
  const places = [
    place("p1", { open_activity_count: 0 }),
    place("p2", { open_activity_count: 2 }),
    place("p3", { open_activity_count: 1 }),
    place("p4", { open_activity_count: 0 }),
    place("p5", { open_activity_count: 3 }),
  ];
  // Open-activity places by count desc: p5, p2, p3. API order within ties.
  expect(hotPlaces(places).map((item) => item.id)).toEqual(["p5", "p2", "p3"]);
  expect(places.map((item) => item.id)).toEqual(["p1", "p2", "p3", "p4", "p5"]);

  const sparse = [
    place("p1", { open_activity_count: 0 }),
    place("p2", { open_activity_count: 2 }),
    place("p3", { open_activity_count: 0 }),
    place("p4", { open_activity_count: 1 }),
    place("p5", { open_activity_count: 0 }),
  ];
  // p2, p4 ranked, then p1 fills the third slot (remaining places in API order).
  expect(hotPlaces(sparse).map((item) => item.id)).toEqual(["p2", "p4", "p1"]);

  const none = [place("q1"), place("q2"), place("q3"), place("q4")];
  expect(hotPlaces(none).map((item) => item.id)).toEqual(["q1", "q2", "q3"]);
  expect(hotPlaces([place("r1"), place("r2")]).map((item) => item.id)).toEqual(["r1", "r2"]);
  expect(hotPlaces([])).toEqual([]);
});

test("fetchAllPages follows cursors, dedupes ids, stops on repeated cursors and caps pages", async () => {
  const cursors: (string | null)[] = [];
  const pages: Record<string, Paged<{ id: string }>> = {
    "": { items: [{ id: "a" }, { id: "b" }], next_cursor: "c1" },
    c1: { items: [{ id: "b" }, { id: "c" }], next_cursor: "c2" },
    c2: { items: [{ id: "d" }], next_cursor: null },
  };
  const items = await fetchAllPages(async (cursor) => {
    cursors.push(cursor);
    return pages[cursor ?? ""]!;
  });
  expect(items.map((item) => item.id)).toEqual(["a", "b", "c", "d"]);
  expect(cursors).toEqual([null, "c1", "c2"]);

  let calls = 0;
  const looped = await fetchAllPages(async () => {
    calls++;
    return { items: [{ id: `x${calls}` }], next_cursor: "same" };
  });
  // null -> "same" -> "same" (repeated cursor stops before fetching it again).
  expect(calls).toBe(2);
  expect(looped.map((item) => item.id)).toEqual(["x1", "x2"]);

  let cappedCalls = 0;
  const capped = await fetchAllPages(async () => {
    cappedCalls++;
    return { items: [{ id: `n${cappedCalls}` }], next_cursor: `next-${cappedCalls}` };
  }, 3);
  expect(cappedCalls).toBe(3);
  expect(capped.map((item) => item.id)).toEqual(["n1", "n2", "n3"]);
});

test("cover placeholders are deterministic by place id and use the first character", () => {
  expect(hashPlaceId("loc-1")).toBe(hashPlaceId("loc-1"));
  expect(hashPlaceId("loc-1")).not.toBe(hashPlaceId("loc-2"));
  expect(coverPalette("loc-1")).toBe(coverPalette("loc-1"));
  expect(GUEST_COVER_PALETTES).toContain(coverPalette("loc-1"));
  expect(coverInitial("南头古城")).toBe("南");
  expect(coverInitial("  大鹏所城")).toBe("大");
  expect(coverInitial("")).toBe("?");
  expect(coverInitial("  ")).toBe("?");
  expect(coverInitial("𠮷野家")).toBe("𠮷");
});

test("placeCoverSrc takes the first non-empty cover URL from a place's images", () => {
  expect(placeCoverSrc(["https://cos.gomate.live/a.jpg", "https://cos.gomate.live/b.jpg"])).toBe(
    "https://cos.gomate.live/a.jpg",
  );
  expect(placeCoverSrc(["  https://images.unsplash.com/photo-1?w=800&q=80  "])).toBe(
    "https://images.unsplash.com/photo-1?w=800&q=80",
  );
  expect(placeCoverSrc([])).toBe(null);
  expect(placeCoverSrc([""])).toBe(null);
  expect(placeCoverSrc(["   "])).toBe(null);
  expect(placeCoverSrc(null)).toBe(null);
  expect(placeCoverSrc(undefined)).toBe(null);
});

test("hostCredit falls back to 发起人 when the host has no nickname", () => {
  expect(hostCredit("阿晴")).toBe("阿晴发起");
  expect(hostCredit(null)).toBe("发起人");
  expect(hostCredit(undefined)).toBe("发起人");
  expect(hostCredit("   ")).toBe("发起人");
});

const realShenzhenDescriptions: readonly string[] = [
  "街巷里是城墙遗迹、老屋和小店。",
  "海滨栈道、红树林与晨光。",
  "从城门走进青石小巷。",
  "书城门口的旧书摊，翻翻旧书，淘一本带回家。",
  "深圳第三高峰\n\n大雁顶位于大鹏半岛七娘山系，海拔801米，是深圳第三高峰。山顶可俯瞰大鹏湾、排牙山等美景，是摄影爱好者的天堂。山势险峻，沿途风光壮丽，是户外挑战的绝佳选择。\n\n另有路线：鹿嘴山庄环线（适中/2-3h/5km）",
  "龙华最大商业综合体\n\n壹方天地是深圳龙华区最大的商业综合体，总建筑面积超过60万平方米，分为A、B、C、D四大主题商业区。这里汇集了国际时尚、潮流数码、餐饮美食、休闲娱乐等多种业态，是龙华区最热闹的社交聚集地。商场内设有IMAX影城、大型超市、儿童游乐中心等配套设施，是年轻人聚会、家庭休闲的理想场所。",
  "俯瞰深圳湾\n\n大南山海拔336米，位于深圳南山区。山顶可俯瞰深圳湾、香港元朗、前海自贸区等美景，是观赏城市夜景的绝佳地点。交通便捷，是市民休闲健身的热门选择。\n\n另有路线：大南山海关登山道（轻松/1-1.5h/3.5km）",
  "城市绿肺\n\n阳台山（原名羊台山）位于深圳市西北部，是深圳八景之一。主峰海拔587.3米，是深圳西部的最高峰。这里风景秀丽，森林覆盖率高，是市民休闲健身的好去处，也是深圳市重要的生态屏障。\n\n另有路线：大小阳台山穿越（适中/3-4h/8km）；阳台山大环线（挑战/4-6h/12km）",
  "360度观景平台\n\n梅沙尖海拔753米，是深圳第四高峰。山顶视野开阔，可360度俯瞰盐田港、大梅沙、梧桐山、七娘山等美景。山上常年云雾缭绕，如同仙境，是深圳不可多得的观景胜地。\n\n另有路线：三洲田线（适中/3-4h/6km）",
  "精品咖啡空间\n\nKuddo Coffee 是一家源自深圳的精品咖啡品牌，以其简约的工业风设计和优质的咖啡出品受到年轻人的喜爱。位于壹方天地的门店空间宽敞明亮，提供舒适的休闲环境，是商务会谈、朋友聚会、安静办公的理想场所。店内提供手冲咖啡、意式咖啡、创意特调等多种选择，还有精致的甜点和简餐搭配。",
  "深圳第二高峰\n\n七娘山位于大鹏半岛南岛，主峰海拔869米，是深圳第二高峰。山上七座山峰错落有致，山势险峻，山中森林茂盛，保存着未经人为破坏的常绿阔叶林。这里是户外爱好者的天堂，可以俯瞰大鹏半岛的壮丽海景。\n\n另有路线：七娘山科考线（适中/3-4h/6km）",
  "市中心绿肺\n\n莲花山海拔106米，位于深圳市中心区。山顶有邓小平铜像，可俯瞰整个福田中心区，是市民休闲健身的热门场所。地势平缓，适合老人小孩，也是放风筝的好地方。\n\n另有路线：莲花山环湖线（轻松/0.8-1.3h/3km）",
  "深圳第一高峰\n\n梧桐山风景名胜区位于深圳东部，包括东湖公园、仙湖植物园、沙头角林场等，是国内少有的邻近市区、以滨海、山地和自然植被为景观主体的国家级风景名胜区。主峰大梧桐海拔943.7米，为深圳第一高峰。\n\n另有路线：好汉坡线路（挑战/1.5-2.5h/4km）；百年古道（轻松/2.5-3.5h/6.5km）",
  "宝安第一山\n\n凤凰山海拔376米，被誉为宝安第一山。山上有凤岩古庙，是深圳著名的祈福圣地，也是休闲徒步的好去处。山势平缓，适合全家老少一同登山。\n\n另有路线：凤凰山大环线（轻松/1.5-2.5h/5km）",
  "深圳最难海岸线\n\n牛奶排位于大鹏半岛最南端，是深圳难度最高的海岸线穿越路线。需要攀爬、绳降、泅渡等多种技能，被誉为深圳户外毕业线路。风景绝美但难度极高，仅限经验丰富的户外达人挑战。\n\n另有路线：牛奶排休闲观光线（适中/2-3h/3km）",
  "深圳最大瀑布群\n\n马峦山位于深圳市东部山区，有深圳最大的瀑布群。这里谷深林茂，溪流潺潺，空气清新，是远离城市喧嚣的好去处。马峦山徒步路线平缓，适合各年龄段的户外爱好者，尤其是夏季避暑纳凉的好地方。\n\n另有路线：马峦山大环线（适中/4-5h/10km）",
  "创新之都\n\n深圳是中国改革开放的前沿城市，从一个小渔村发展成为国际化大都市。这里不仅有繁华的都市景观、现代化的建筑群，还有丰富的自然资源。深圳拥有众多山体公园和海岸线，如梧桐山、七娘山、东西涌等，是户外爱好者的天堂。同时，深圳也是一座充满活力的创新之城，汇集了来自全国各地的年轻人，夜生活丰富多彩，美食文化多元包容。",
  "深圳十峰之一\n\n大笔架山位于深圳与惠州交界处，海拔717米，是深圳十峰之一。山势起伏，是深圳经典的三水线的重要组成部分。这里原始生态保持完好，是户外爱好者的挑战圣地。\n\n另有路线：大笔架山环线（适中/3-4h/6km）",
  "中国最美八大海岸线之一\n\n东西涌海岸线位于大鹏半岛，是中国最美丽的八大海岸线之一，也是深圳最经典的海岸徒步线路。东涌到西涌的穿越路线全长约6公里，沿途可以欣赏到壮观的海蚀地貌、奇特的海岸礁石和清澈的海水。\n\n另有路线：东涌环线（轻松/1.5-2.5h/4km）",
];

test("splitGuestDescription splits tagline, description body, and route paragraph", () => {
  const parts = splitGuestDescription(
    "深圳第三高峰\n\n大雁顶位于大鹏半岛七娘山系，海拔801米。\n\n另有路线：鹿嘴山庄环线（适中/2-3h/5km）",
  );
  expect(parts.tagline).toBe("深圳第三高峰");
  expect(parts.desc).toBe("大雁顶位于大鹏半岛七娘山系，海拔801米。");
  expect(parts.route).toBe("另有路线：鹿嘴山庄环线（适中/2-3h/5km）");
  expect(parts.desc).not.toContain("深圳第三高峰");
  expect(parts.desc).not.toContain("另有路线");
});

test("splitGuestDescription keeps descriptions without a route or a tagline intact", () => {
  const noRoute = splitGuestDescription("精品咖啡空间\n\n一家源自深圳的精品咖啡品牌。");
  expect(noRoute.tagline).toBe("精品咖啡空间");
  expect(noRoute.desc).toBe("一家源自深圳的精品咖啡品牌。");
  expect(noRoute.route).toBe(null);

  // A single short paragraph is the description body, not a tagline.
  const short = splitGuestDescription("街巷里是城墙遗迹、老屋和小店。");
  expect(short.tagline).toBe(null);
  expect(short.desc).toBe("街巷里是城墙遗迹、老屋和小店。");
  expect(short.route).toBe(null);

  // With more text, a long first paragraph is body copy rather than a tagline.
  const longFirst = splitGuestDescription("这是一段超过十二个字的开头\n\n后面的正文内容");
  expect(longFirst.tagline).toBe(null);
  expect(longFirst.desc).toBe("这是一段超过十二个字的开头\n后面的正文内容");
  expect(longFirst.route).toBe(null);

  // A short lead with only a route paragraph stays in the description body.
  const routeOnly = splitGuestDescription("短句正文\n\n另有路线：环线（轻松/1h/2km）");
  expect(routeOnly.tagline).toBe(null);
  expect(routeOnly.desc).toBe("短句正文");
  expect(routeOnly.route).toBe("另有路线：环线（轻松/1h/2km）");
});

test("splitGuestDescription trims, drops empty segments, and joins multiple routes", () => {
  expect(splitGuestDescription("")).toEqual({ tagline: null, desc: "", route: null });
  expect(splitGuestDescription("\n\n  \n")).toEqual({ tagline: null, desc: "", route: null });

  const parts = splitGuestDescription(
    "  深圳第一高峰  \n\n  梧桐山主峰大梧桐。  \n\n另有路线：好汉坡线路（挑战/1.5-2.5h/4km）\n\n另有路线：百年古道（轻松/2.5-3.5h/6.5km）",
  );
  expect(parts.tagline).toBe("深圳第一高峰");
  expect(parts.desc).toBe("梧桐山主峰大梧桐。");
  expect(parts.route).toBe(
    "另有路线：好汉坡线路（挑战/1.5-2.5h/4km）；另有路线：百年古道（轻松/2.5-3.5h/6.5km）",
  );
});

test("splitGuestDescription handles all 19 real Shenzhen place descriptions", () => {
  const parts = realShenzhenDescriptions.map(splitGuestDescription);
  expect(parts.length).toBe(19);
  // The four seed places have only a short description body, no tagline or route.
  expect(parts.slice(0, 4).map((part) => part.tagline)).toEqual([null, null, null, null]);
  expect(parts.slice(0, 4).map((part) => part.desc)).toEqual(realShenzhenDescriptions.slice(0, 4));
  expect(parts.slice(0, 4).map((part) => part.route)).toEqual([null, null, null, null]);
  // The 15 imported descriptions all split out their short tagline.
  expect(parts.filter((part) => part.tagline !== null).length).toBe(15);
  expect(parts.filter((part) => part.route !== null).length).toBe(12);
  for (const part of parts) {
    expect(part.desc.length).toBeGreaterThan(0);
    expect(part.desc.startsWith("另有路线")).toBe(false);
    expect(part.desc).not.toContain("另有路线");
    if (part.tagline !== null) {
      expect(Array.from(part.tagline).length).toBeLessThanOrEqual(12);
      expect(part.desc).not.toBe(part.tagline);
    }
    if (part.route !== null) expect(part.route.startsWith("另有路线")).toBe(true);
  }
});
