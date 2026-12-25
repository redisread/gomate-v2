import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";

const site = "https://gomate.live";
const dist = "apps/web/dist";

async function get(url, accept) {
  const response = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(10000),
    headers: { accept, "cache-control": "no-cache" },
  });
  if (response.status !== 200) throw new Error(`${url}: HTTP ${response.status}`);
  return response;
}

async function checkPreview(commit) {
  const checks = [
    [
      "api preview health",
      async () => {
        const body = await (
          await get("https://api-preview.gomate.live/healthz", "application/json")
        ).json();
        if (body?.ok !== true || body?.environment !== "preview" || body.commit !== commit) {
          throw new Error(`unexpected health body: ${JSON.stringify(body)}`);
        }
      },
    ],
    [
      "web preview",
      async () => {
        const html = await (await get("https://web-preview.gomate.live/", "text/html")).text();
        if (!html.includes(`<meta name="gomate-commit" content="${commit}">`)) {
          throw new Error("response is not GoMate HTML");
        }
      },
    ],
    [
      "legacy web preview fallback",
      async () => {
        await get("https://gomate-v2-web-preview.wujiahong2013.workers.dev/", "text/html");
      },
    ],
    [
      "legacy api preview fallback",
      async () => {
        await get(
          "https://gomate-v2-api-preview.wujiahong2013.workers.dev/healthz",
          "application/json",
        );
      },
    ],
  ];
  const results = await Promise.allSettled(
    checks.map(async ([name, check]) => {
      try {
        await check();
        return `ok: ${name}`;
      } catch (error) {
        throw new Error(`${name}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }),
  );
  const failures = results
    .filter((result) => result.status === "rejected")
    .map((result) => result.reason.message);
  if (failures.length > 0) throw new Error(failures.join("; "));
  for (const result of results) console.log(result.value);
}

export async function smoke(component, version, commit, read = readFileSync) {
  if (!version || !commit) throw new Error("Missing release identity");
  if (component === "preview") {
    await checkPreview(commit);
    return;
  }
  if (component === "api") {
    const body = await (await get("https://api.gomate.live/healthz", "application/json")).json();
    if (
      body.ok !== true ||
      body.service !== "gomate-v2-api" ||
      body.environment !== "production" ||
      body.version !== version ||
      body.commit !== commit
    )
      throw new Error("Unexpected API build");
    return;
  }
  if (component !== "web") throw new Error("Unknown Worker");
  const bundle = read(`${dist}/index.html`, "utf8").match(/\/app\.[a-f0-9]+\.js\b/)?.[0];
  if (!bundle) throw new Error("Missing local Web bundle");
  for (const route of ["/", "/about"]) {
    const html = await (await get(site + route, "text/html")).text();
    if (
      !html.includes(`<meta name="gomate-version" content="${version}">`) ||
      !html.includes(`<meta name="gomate-commit" content="${commit}">`) ||
      !html.includes(bundle)
    )
      throw new Error(`Unexpected Web build on ${route}`);
  }
  const bytes = await (await get(site + bundle, "application/javascript")).arrayBuffer();
  if (!read(dist + bundle).equals(Buffer.from(bytes)))
    throw new Error("Web bundle content mismatch");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const end = Date.now() + 90000;
  for (;;) {
    try {
      await smoke(process.argv[2], process.env.RELEASE_VERSION, process.env.RELEASE_COMMIT);
      console.log(
        `Verified ${process.argv[2]} ${process.env.RELEASE_VERSION} ${process.env.RELEASE_COMMIT}`,
      );
      break;
    } catch (error) {
      if (Date.now() + 5000 >= end) throw error;
      console.warn(error.message);
      await delay(5000);
    }
  }
}
