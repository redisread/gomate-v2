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
  return open("./app-test-entry.tsx", {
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
    "把想去的地方、说好的时间和合拍的人凑在一起，周末就这么出发。",
    "HOW IT WORKS",
    "三步，把周末安排上",
    "挑个顺眼的地方",
    "翻翻城里和周边的好去处；选择困难的话，直接让首页帮你抽一签。",
    "看清安排，不猜盲盒",
    "几点集合、去哪儿、还剩几个位，点开一目了然。",
    "找对节奏，一起出门",
    "看中哪场就加入；没碰上合心意的，自己攒个局也行。",
    "WHY GOMATE",
    "我们为什么做 GoMate",
    "让「改天去看看」，真的变成这周末",
    "刷到一张好看的照片、听朋友随口安利了一家老店，心里动了念头，却常常因为没人同行、懒得查路线而不了了之。我们想把「去哪、几点见、和谁去」摆到一页纸上，让出门变回一件轻松的小事。",
    "WHAT YOU CAN DO",
    "在这里，你可以",
    "逛逛城里的好去处",
    "看看每个地方有什么好玩的、怎么走最舒服，先种个草。",
    "加入队伍，或自己攒局",
    "挑一场时间合适的加入，或者把你想去的地方发出来，等合拍的人来碰头。",
    "在群里碰个头",
    "加入后进活动群和大家打个招呼，集合地点、见面方式提前在公告里对齐。",
    "COMMUNITY",
    "社区原则",
    "出门图的是开心和安心。我们不硬凑局，也不搞盲盒社交——说清计划、坦诚沟通、彼此舒服，才是最好的同行。",
    "把话说明白",
    "发起人写清楚去哪、几点见、大概要走多远；想加入的人先看明白再决定，谁都不踩坑。",
    "相处留余地",
    "出发前欢迎多问几句，临时去不了也直接说一声。合得来就一起走，不勉强最自在。",
    "安全放第一",
    "看天出门、量力而行；天气或路况不对劲时，果断改期不硬撑。",
    "安全提醒：出门前自己多留个心眼",
    "GoMate 只提供地点信息和约伴工具，不是旅行社，也不提供领队或救援服务。天气、交通和场地开放随时可能变化，出发前记得自己核实路况和风险，照顾好自己。",
    "KEEP IN TOUCH",
    "想聊聊？写封信给我们",
    "发现哪儿写错了、有想推荐的宝藏地点，或者单纯想聊聊产品想法，随时来信，我们都会认真看。",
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
