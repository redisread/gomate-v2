import { expect, test } from "nsh/test";
import { openDeterministic as open } from "./test-fixtures";
import { guestColorsForTheme } from "@gomate/app/appearance";
import {
  OFF_CAMPAIGN_NOW,
  ORIGIN,
  SESSION_USER,
  appearanceProfile,
  baseShell,
  makeActivity,
  makePlace,
  type Net,
} from "./test-fixtures";

const FESTIVE_TIME = Date.parse("2026-12-25T04:00:00.000Z"); // Beijing 12:00

function baseNet(session: unknown = null): Net {
  return baseShell(
    {
      "GET */v1/me": { status: 200, body: appearanceProfile() },
      "GET */v1/locations?*": {
        status: 200,
        body: {
          items: [
            makePlace("loc-1", { name: "南头古城" }),
            makePlace("loc-2", { name: "深圳湾公园" }),
          ],
          next_cursor: null,
        },
      },
      "GET */v1/activities?*": {
        status: 200,
        body: {
          items: [
            makeActivity({ id: "act-1" }),
            makeActivity({ id: "act-2", title: "深圳湾日落骑行" }),
          ],
          next_cursor: null,
        },
      },
    },
    { session: session === null ? null : { user: session } },
  ) as Net;
}

async function launch(
  start: string,
  network: Net,
  options: {
    width?: number;
    height?: number;
    build?: string;
    reducedMotion?: boolean;
    now?: number;
    storage?: Record<string, string>;
  } = {},
) {
  return open("./oauth-test-entry.tsx", {
    platform: "web",
    width: options.width ?? 390,
    height: options.height ?? 844,
    host: {
      handlers: { "web.build": options.build ?? "" },
      params: { api_base: ORIGIN, start, now: options.now ?? OFF_CAMPAIGN_NOW },
    },
    network,
    reducedMotion: options.reducedMotion ?? false,
    ...(options.storage === undefined ? {} : { storage: options.storage }),
  });
}

type TestApp = Awaited<ReturnType<typeof launch>>;

function colorMatches(actual: string | null | undefined, expected: string): boolean {
  const value = (actual ?? "").trim().toLowerCase();
  const target = expected.toLowerCase();
  return value === target || value === `${target}ff`;
}

function hasText(app: TestApp, value: string): boolean {
  return app.texts().some((text) => text.includes(value));
}

function expectTexts(app: TestApp): void {
  const expected = [
    "关于 GoMate",
    "GoMate 是一个极简的「地点组队」平台，把值得探索的地点、明确的出发安排和合适的同行者放在一起。",
    "HOW IT WORKS",
    "一次清晰的出发",
    "找到想去的地方",
    "从城市与周边值得探索的地点里挑一个，或者让首页帮你随手抽一个。",
    "看清时间、地点与队伍状态",
    "出发时间、集合地点、还空着几个位，点开就能看明白。",
    "和节奏相符的人一起出发",
    "加入合适的队伍，或者自己发起一场，把同行的人凑齐。",
    "WHY GOMATE",
    "我们为什么做 GoMate",
    "降低从想法到出发之间的阻力",
    "一个地点可能来自朋友推荐、一张照片或一次临时起意，但真正出发还需要路线信息、时间安排和同行伙伴。GoMate 希望把这些分散的环节收拢成清楚、可行动的计划。",
    "WHAT YOU CAN DO",
    "GoMate 能帮你做什么",
    "发现地点",
    "浏览城市与周边值得探索的地点，提前了解路线特色、活动类型和实用信息。",
    "找到或发起队伍",
    "按地点和出发时间查看队伍，清楚掌握招募状态、人数和活动安排。",
    "一起准备出发",
    "加入后通过行动清单确认集合、装备与分工，让临行前的信息保持一致。",
    "COMMUNITY",
    "社区原则",
    "同行，从清楚和尊重开始。GoMate 不替你决定去哪，也不把陌生人简单地拼在一起。我们希望每次组队都建立在完整信息、真实沟通和彼此尊重之上。",
    "信息透明",
    "发布者尽量说清地点、时间、强度、人数与集合安排，参与者在加入前充分了解计划。",
    "尊重边界",
    "每个人都可以表达偏好、提出问题或退出计划；友善沟通比勉强同行更重要。",
    "安全优先",
    "根据天气、路线难度和个人状态做判断，准备必要装备，并为变化保留余地。",
    "出发前，请保持自己的判断",
    "GoMate 提供地点信息和组队协作工具，不是旅行社、户外领队或紧急救援服务。路线条件和队伍安排可能变化，请在出发前自行核实天气、交通、开放状态与风险，并对自己的决定负责。",
    "KEEP IN TOUCH",
    "一起把出发变得更简单",
    "如果你有产品反馈、内容纠错、社区建议或合作想法，欢迎发送邮件，我们会尽快回复。",
    "hi@gomate.live",
    "© 2026 GoMate 版权所有",
    "回到顶部",
  ];
  for (const text of expected) {
    expect(hasText(app, text)).toBe(true);
  }
}

test("about shows the version of the loaded Web build", async () => {
  const build = "Web 0.1.0-rc.1 · 01234567";
  const app = await launch("/about", baseNet(), { width: 320, build });
  await app.waitFor("id:about-web-version");
  expect(hasText(app, build)).toBe(true);
});

test("about page renders all sections in narrow and wide layouts", async () => {
  const narrow = await launch("/about", baseNet(), { width: 390, height: 844 });
  await narrow.waitFor("id:about-page");
  await narrow.waitFor("id:about-scroll");
  expectTexts(narrow);
  expect(narrow.shows("id:about-back-home")).toBe(true);
  expect(narrow.shows("id:about-login")).toBe(true);
  expect(narrow.shows("id:about-register")).toBe(false);
  expect(narrow.shows("id:about-topbar-tag")).toBe(false);
  expect(narrow.shows("id:about-email")).toBe(true);
  expect(narrow.shows("id:about-back-to-top")).toBe(true);
  expect(narrow.shows("id:festive-snow-drift-about")).toBe(false);
  const narrowH1 = narrow.accessibility("id:about-hero-title");
  expect(narrowH1?.level).toBe(1);
  expect(narrowH1?.name ?? "").toContain("让想去的地方，");
  expect(narrowH1?.name ?? "").toContain("变成一起出发。");
  expect(narrow.layout("id:about-hero-title")?.height).toBe(84);
  expect(narrow.layout("id:about-topbar")?.height).toBe(64);

  const nStep1 = narrow.layout("id:about-step-1");
  const nStep2 = narrow.layout("id:about-step-2");
  const nStep3 = narrow.layout("id:about-step-3");
  const nFeature1 = narrow.layout("id:about-feature-1");
  const nPrinciple1 = narrow.layout("id:about-principle-1");
  if (!nStep1 || !nStep2 || !nStep3 || !nFeature1 || !nPrinciple1) {
    throw new Error("narrow about cards missing");
  }
  expect(Math.abs(nStep1.x - nStep2.x)).toBeLessThan(1);
  expect(nStep2.y).toBeGreaterThan(nStep1.y + nStep1.height);
  expect(nStep3.y).toBeGreaterThan(nStep2.y + nStep2.height);
  expect(nStep1.width).toBeGreaterThan(300);
  expect(Math.abs(nFeature1.x - nPrinciple1.x)).toBeLessThan(1);
  expect(nFeature1.y).toBeGreaterThan(nStep3.y + nStep3.height);
  expect(nPrinciple1.y).toBeGreaterThan(nFeature1.y + nFeature1.height);
  const nBackTop = narrow.layout("id:about-back-to-top");
  const nCopy = narrow.layout("id:about-footer-copy");
  if (!nBackTop || !nCopy) throw new Error("narrow about footer missing");
  expect(nBackTop.x + nBackTop.width).toBeLessThanOrEqual(390);
  expect(nCopy.x + nCopy.width).toBeLessThanOrEqual(390);
  expect(nBackTop.height).toBeGreaterThanOrEqual(44);
  expect(Math.abs(nBackTop.y + nBackTop.height / 2 - (nCopy.y + nCopy.height / 2))).toBeLessThan(2);

  const wide = await launch("/about", baseNet(), { width: 1280, height: 900 });
  await wide.waitFor("id:about-page");
  await wide.waitFor("id:about-scroll");
  expectTexts(wide);
  expect(wide.shows("id:about-login")).toBe(true);
  expect(wide.shows("id:about-register")).toBe(true);
  expect(wide.shows("id:about-topbar-tag")).toBe(true);
  expect(wide.layout("id:about-hero-title")?.height).toBe(136);
  expect(wide.layout("id:about-topbar")?.height).toBe(78);

  const wStep1 = wide.layout("id:about-step-1");
  const wStep2 = wide.layout("id:about-step-2");
  const wStep3 = wide.layout("id:about-step-3");
  const wFeature1 = wide.layout("id:about-feature-1");
  const wFeature2 = wide.layout("id:about-feature-2");
  const wFeature3 = wide.layout("id:about-feature-3");
  const wPrinciple1 = wide.layout("id:about-principle-1");
  const wPrinciple2 = wide.layout("id:about-principle-2");
  const wPrinciple3 = wide.layout("id:about-principle-3");
  const wContact = wide.layout("id:about-contact");
  const wEmail = wide.layout("id:about-email");
  if (
    !wStep1 ||
    !wStep2 ||
    !wStep3 ||
    !wFeature1 ||
    !wFeature2 ||
    !wFeature3 ||
    !wPrinciple1 ||
    !wPrinciple2 ||
    !wPrinciple3 ||
    !wContact ||
    !wEmail
  ) {
    throw new Error("wide about cards missing");
  }
  expect(Math.abs(wStep1.y - wStep2.y)).toBeLessThan(1);
  expect(Math.abs(wStep2.y - wStep3.y)).toBeLessThan(1);
  expect(wStep3.x).toBeGreaterThan(wStep2.x + wStep2.width);
  expect(Math.abs(wStep1.width - wStep2.width)).toBeLessThan(2);
  expect(Math.abs(wFeature1.y - wFeature2.y)).toBeLessThan(1);
  expect(Math.abs(wFeature2.y - wFeature3.y)).toBeLessThan(1);
  expect(wFeature3.x).toBeGreaterThan(wFeature2.x + wFeature2.width);
  expect(Math.abs(wPrinciple1.y - wPrinciple2.y)).toBeLessThan(1);
  expect(Math.abs(wPrinciple2.y - wPrinciple3.y)).toBeLessThan(1);
  expect(wPrinciple3.x).toBeGreaterThan(wPrinciple2.x + wPrinciple2.width);
  expect(wPrinciple1.y).toBeGreaterThan(wFeature1.y + wFeature1.height);
  expect(wStep1.x).toBeGreaterThanOrEqual(0);
  expect(wStep3.x + wStep3.width).toBeLessThanOrEqual(1280);
  expect(wEmail.x).toBeGreaterThan(wContact.x + wContact.width / 2);
  expect(wEmail.y).toBeGreaterThanOrEqual(wContact.y);
  expect(wEmail.y + wEmail.height).toBeLessThanOrEqual(wContact.y + wContact.height);
  expect(wide.shows("id:app-shell")).toBe(false);
  expect(wide.shows("id:guest-home")).toBe(false);
});

test("about page tokens follow a dark theme", async () => {
  const dark = guestColorsForTheme("forest", "dark");
  const app = await launch("/about", baseNet(), {
    storage: {
      "gm:appearance": JSON.stringify({
        theme: "forest",
        mode: "dark",
        festive_decorations: true,
      }),
    },
  });
  await app.waitFor("id:about-page");
  expect(colorMatches(app.viewStyle("id:about-page")?.backgroundColor, dark.bg)).toBe(true);
  expect(colorMatches(app.viewStyle("id:about-contact")?.backgroundColor, dark.amberSoft)).toBe(
    true,
  );
  expect(colorMatches(app.viewStyle("id:about-contact")?.borderColors?.[0], dark.amberBorder)).toBe(
    true,
  );
  expect(
    colorMatches(
      app.spanStyle("id:about-footer-copy >> text:© 2026 GoMate 版权所有").color,
      dark.muted,
    ),
  ).toBe(true);
});

test("about email button opens a mailto link", async () => {
  const app = await launch("/about", baseNet());
  await app.waitFor("id:about-email");
  await app.press("id:about-email");
  await app.waitUntil(() => app.openedUrls().length === 1);
  expect(app.openedUrls()).toEqual(["mailto:hi@gomate.live"]);
});

test("about back-to-top scrolls back to the top, also with reduced motion", async () => {
  const app = await launch("/about", baseNet(), { width: 390, height: 844 });
  await app.waitFor("id:about-page");
  await app.waitFor("id:about-scroll");
  const hero = app.layout("id:about-hero-title");
  if (!hero) throw new Error("about hero missing");
  await app.scroll("id:about-scroll", 5000);
  await app.waitUntil(() => {
    const current = app.layout("id:about-hero-title");
    return current !== null && current.y < hero.y;
  });
  const backTop = app.layout("id:about-back-to-top");
  expect(backTop).not.toBeNull();
  expect(backTop?.clipped).toBe(false);
  await app.press("id:about-back-to-top");
  await app.waitUntil(() => {
    const current = app.layout("id:about-hero-title");
    return current !== null && Math.abs(current.y - hero.y) < 1;
  });

  const reduced = await launch("/about", baseNet(), {
    width: 390,
    height: 844,
    reducedMotion: true,
  });
  await reduced.waitFor("id:about-page");
  await reduced.waitFor("id:about-scroll");
  const startHero = reduced.layout("id:about-hero-title");
  if (!startHero) throw new Error("about hero missing");
  await reduced.scroll("id:about-scroll", 5000);
  await reduced.waitUntil(() => {
    const current = reduced.layout("id:about-hero-title");
    return current !== null && current.y < startHero.y;
  });
  await reduced.press("id:about-back-to-top");
  const back = reduced.layout("id:about-hero-title");
  expect(Math.abs((back?.y ?? -1) - startHero.y)).toBeLessThan(1);
});

test("wide guest footer about link opens /about and back returns home", async () => {
  const app = await launch("/", baseNet(), { width: 1280, height: 900 });
  await app.waitFor("id:guest-home-wide");
  await app.waitFor("id:guest-footer");
  await app.scroll("id:guest-scroll", 5000);
  await app.waitUntil(() => {
    const link = app.layout("id:guest-about-link");
    return link !== null && !link.clipped;
  });
  await app.press("id:guest-about-link");
  await app.waitFor("id:about-page");
  expect(app.shows("id:guest-home")).toBe(false);
  await app.press("id:about-back-home");
  await app.waitFor("id:guest-home-wide");
  expect(app.shows("id:about-page")).toBe(false);

  await app.scroll("id:guest-scroll", 5000);
  await app.waitUntil(() => {
    const link = app.layout("id:guest-about-link");
    return link !== null && !link.clipped;
  });
  await app.press("id:guest-about-link");
  await app.waitFor("id:about-page");
  await app.press("id:about-brand-home");
  await app.waitFor("id:guest-home-wide");
});

test("about login and register entries open the login page", async () => {
  const wide = await launch("/about", baseNet(), { width: 1280, height: 900 });
  await wide.waitFor("id:about-login");
  await wide.press("id:about-login");
  await wide.waitFor("id:login-title");
  expect(wide.shows("id:about-page")).toBe(false);
  expect(hasText(wide, "登录 GoMate")).toBe(true);

  const register = await launch("/about", baseNet(), { width: 1280, height: 900 });
  await register.waitFor("id:about-register");
  await register.press("id:about-register");
  await register.waitFor("id:login-title");
  expect(register.shows("id:about-page")).toBe(false);
  expect(hasText(register, "注册 GoMate")).toBe(true);

  const narrow = await launch("/about", baseNet(), { width: 390, height: 844 });
  await narrow.waitFor("id:about-login");
  await narrow.press("id:about-login");
  await narrow.waitFor("id:login-title");
  expect(narrow.shows("id:about-page")).toBe(false);
});

test("signed-in visitors see about without login or register and return to the app", async () => {
  const app = await launch("/about", baseNet(SESSION_USER), { width: 1280, height: 900 });
  await app.waitFor("id:about-page");
  expect(app.shows("id:about-login")).toBe(false);
  expect(app.shows("id:about-register")).toBe(false);
  expect(app.shows("id:about-back-home")).toBe(true);
  expect(app.shows("id:app-shell")).toBe(false);
  await app.press("id:about-back-home");
  await app.waitFor("id:discover-summary");
  expect(app.shows("id:app-shell")).toBe(true);
  expect(app.shows("id:about-page")).toBe(false);
  expect(app.shows("id:guest-home")).toBe(false);
});

test("about page shows the snow drift during the Christmas campaign", async () => {
  const festive = await launch("/about", baseNet(), { now: FESTIVE_TIME });
  await festive.waitFor("id:about-page");
  expect(festive.shows("id:festive-snow-drift-about")).toBe(true);
  expect(festive.shows("id:guest-festive-toggle")).toBe(false);
  await festive.scroll("id:about-scroll", 10000);
  await festive.waitUntil(() => {
    const backTop = festive.layout("id:about-back-to-top");
    return backTop !== null && !backTop.clipped;
  });
  const backTop = festive.layout("id:about-back-to-top");
  if (!backTop) throw new Error("about back-to-top missing");
  expect(backTop.y + backTop.height).toBeLessThanOrEqual(844 - 26);
});
