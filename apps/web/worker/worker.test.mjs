// Worker routing tests via Node's test runner (no extra dependencies).
// Run with `node --test worker/worker.test.mjs` from apps/web.
import assert from "node:assert/strict";
import test from "node:test";
import worker from "./index.ts";

const ORIGIN = "https://gomate-v2-web-preview.wujiahong2013.workers.dev";

function makeEnv({ assets = {}, api } = {}) {
  const calls = { api: [], assets: [] };
  return {
    calls,
    env: {
      API: {
        async fetch(request) {
          calls.api.push(request);
          if (api) return api(request);
          return new Response("api", { status: 200, headers: { "x-api-stub": "1" } });
        },
      },
      ASSETS: {
        async fetch(request) {
          calls.assets.push(request);
          const path = new URL(request.url).pathname;
          if (path in assets) return assets[path](request);
          return new Response("not found", { status: 404 });
        },
      },
    },
  };
}

async function fetchWorker(url, init, envOptions) {
  const { env, calls } = makeEnv(envOptions);
  const response = await worker.fetch(new Request(`${ORIGIN}${url}`, init), env);
  return { response, calls };
}

const indexShell = () =>
  new Response("<!doctype html><title>GoMate</title>", {
    status: 200,
    headers: { "content-type": "text/html; charset=utf-8" },
  });

test("strict SPA fallback: extensionless GET/HEAD with Accept text/html gets index.html no-cache", async () => {
  for (const method of ["GET", "HEAD"]) {
    const { response, calls } = await fetchWorker(
      "/activities/act-1",
      {
        method,
        headers: { accept: "text/html,application/xhtml+xml" },
      },
      { assets: { "/index.html": indexShell } },
    );
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "text/html; charset=utf-8");
    assert.equal(response.headers.get("cache-control"), "no-cache");
    assert.deepEqual(
      calls.assets.map((r) => new URL(r.url).pathname),
      [method === "HEAD" ? "/activities/act-1" : "/activities/act-1", "/index.html"],
    );
    assert.equal(calls.api.length, 0);
  }
});

test("strict SPA fallback: non-html Accept, extensions and non-GET get real 404 Problem Details", async () => {
  const cases = [
    ["/activities/missing.js", { headers: { accept: "*/*" } }],
    ["/activities/missing.js", { headers: { accept: "text/html" } }],
    ["/activities/missing", { headers: { accept: "*/*" } }],
    ["/activities/missing", {}],
    ["/activities/missing", { method: "POST", headers: { accept: "text/html" } }],
    ["/unknown", { method: "POST", headers: { accept: "text/html" } }],
    ["/favicon.ico", { headers: { accept: "image/png,*/*" } }],
  ];
  for (const [url, init] of cases) {
    const { response, calls } = await fetchWorker(url, init, {
      assets: { "/index.html": indexShell },
    });
    assert.equal(
      response.status,
      404,
      `${init.method ?? "GET"} ${url} ${JSON.stringify(init.headers ?? {})}`,
    );
    assert.equal(response.headers.get("content-type"), "application/problem+json");
    assert.equal(response.headers.get("cache-control"), "no-store");
    const body = await response.json();
    assert.equal(body.code, "not_found");
    assert.equal(body.status, 404);
    assert.ok(body.request_id);
    assert.ok(!calls.assets.some((r) => new URL(r.url).pathname === "/index.html"));
    assert.equal(calls.api.length, 0);
  }
});

test("existing static assets are returned unchanged (cached immutable headers kept)", async () => {
  const { response, calls } = await fetchWorker(
    "/app.d3a8f0d566.js",
    {
      headers: { accept: "*/*" },
    },
    {
      assets: {
        "/app.d3a8f0d566.js": () =>
          new Response("console.log(1)", {
            status: 200,
            headers: {
              "content-type": "text/javascript; charset=utf-8",
              "cache-control": "public, max-age=31536000, immutable",
            },
          }),
      },
    },
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "public, max-age=31536000, immutable");
  assert.equal(calls.assets.length, 1);
});

test("/map and /map/* stay on static assets with an isolated map CSP", async () => {
  const scriptPath = "/map/map.0123456789.js";
  const stylePath = "/map/map.abcdef0123.css";
  const workerPath = "/map/map-worker.0123456789.cjs";
  const assets = {
    "/map/index.html": () =>
      new Response('<main id="map"></main>', {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
      }),
    [scriptPath]: () =>
      new Response("console.log('map')", {
        status: 200,
        headers: { "content-type": "text/javascript; charset=utf-8" },
      }),
    [stylePath]: () =>
      new Response("#map{}", {
        status: 200,
        headers: { "content-type": "text/css; charset=utf-8" },
      }),
    [workerPath]: () =>
      new Response("self.onmessage = () => {};", {
        status: 200,
        headers: { "content-type": "application/octet-stream" },
      }),
    "/map/other.js": () =>
      new Response("console.log('other')", {
        status: 200,
        headers: { "content-type": "text/javascript; charset=utf-8" },
      }),
    "/map/map.js": () =>
      new Response("console.log('legacy')", {
        status: 200,
        headers: { "content-type": "text/javascript; charset=utf-8" },
      }),
  };
  const cases = [
    ["/map", null, "no-cache"],
    ["/map/", null, "no-cache"],
    [scriptPath, "text/javascript; charset=utf-8", "public, max-age=31536000, immutable"],
    [stylePath, "text/css; charset=utf-8", "public, max-age=31536000, immutable"],
    [workerPath, "text/javascript; charset=utf-8", "public, max-age=31536000, immutable"],
    ["/map/other.js", "text/javascript; charset=utf-8", null],
    ["/map/map.js", "text/javascript; charset=utf-8", null],
  ];
  for (const [path, contentType, cacheControl] of cases) {
    const { response, calls } = await fetchWorker(path, {}, { assets });
    assert.equal(response.status, 200, path);
    const csp = response.headers.get("content-security-policy") ?? "";
    assert.match(csp, /default-src 'none'/);
    assert.match(csp, /frame-ancestors 'self'/);
    assert.match(csp, /connect-src 'self';/);
    assert.doesNotMatch(csp, /tiles\.openfreemap\.org/);
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.equal(response.headers.get("cache-control"), cacheControl, path);
    if (contentType) assert.equal(response.headers.get("content-type"), contentType, path);
    if (path === workerPath) {
      assert.equal(response.headers.get("access-control-allow-origin"), "*");
    } else {
      assert.equal(response.headers.get("access-control-allow-origin"), null, path);
    }
    assert.equal(calls.api.length, 0);
  }
  assert.deepEqual(
    (await fetchWorker("/map", {}, { assets })).calls.assets.map(
      (request) => new URL(request.url).pathname,
    ),
    ["/map/index.html"],
  );
  const head = await fetchWorker(workerPath, { method: "HEAD" }, { assets });
  assert.equal(head.response.status, 200);
  assert.equal(head.response.headers.get("cache-control"), "public, max-age=31536000, immutable");
  assert.equal(head.response.headers.get("access-control-allow-origin"), "*");
});

function fakeEdgeCache() {
  const store = new Map();
  return {
    store,
    async match(request) {
      const hit = store.get(request.url);
      return hit ? hit.clone() : undefined;
    },
    async put(request, response) {
      store.set(request.url, response.clone());
    },
  };
}

async function withGlobals({ caches, fetch: fetchStub }, run) {
  const hadCaches = Object.hasOwn(globalThis, "caches");
  const previousCaches = globalThis.caches;
  const previousFetch = globalThis.fetch;
  if (caches === undefined) delete globalThis.caches;
  else globalThis.caches = caches;
  if (fetchStub === undefined) delete globalThis.fetch;
  else globalThis.fetch = fetchStub;
  try {
    return await run();
  } finally {
    if (hadCaches) globalThis.caches = previousCaches;
    else delete globalThis.caches;
    globalThis.fetch = previousFetch;
  }
}

const PLANET_URL = "https://tiles.openfreemap.org/planet";
const PLANET_TEMPLATE = "https://tiles.openfreemap.org/planet/20261220_080001_pt/{z}/{x}/{y}.pbf";

function planetResponse(template = PLANET_TEMPLATE) {
  return new Response(JSON.stringify({ tiles: [template] }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

test("/map/tiles proxies OpenFreeMap tiles through the edge cache with strict path validation", async () => {
  const cache = fakeEdgeCache();
  const upstream = [];
  const fetchStub = async (input, init = {}) => {
    const url = typeof input === "string" ? input : input.url;
    upstream.push({ url, headers: init.headers });
    if (url === PLANET_URL) return planetResponse();
    const match =
      /^https:\/\/tiles\.openfreemap\.org\/planet\/20261220_080001_pt\/(\d+)\/(\d+)\/(\d+)\.pbf$/.exec(
        url,
      );
    if (!match) return new Response("unexpected", { status: 500 });
    return new Response(new Uint8Array([0x1a, 0x02, 0x03, 0x04]), {
      status: 200,
      headers: { "content-type": "application/x-protobuf" },
    });
  };
  await withGlobals({ caches: { default: cache }, fetch: fetchStub }, async () => {
    const tilePath = "/map/tiles/14/13391/7147.pbf";
    const first = await fetchWorker(tilePath, {});
    assert.equal(first.response.status, 200);
    assert.equal(first.response.headers.get("content-type"), "application/x-protobuf");
    assert.equal(
      first.response.headers.get("cache-control"),
      "public, max-age=604800, stale-while-revalidate=86400",
    );
    assert.equal(first.response.headers.get("access-control-allow-origin"), "*");
    assert.equal(first.response.headers.get("x-content-type-options"), "nosniff");
    const csp = first.response.headers.get("content-security-policy") ?? "";
    assert.match(csp, /default-src 'none'/);
    assert.match(csp, /frame-ancestors 'self'/);
    assert.match(csp, /connect-src 'self';/);
    assert.deepEqual(
      Array.from(new Uint8Array(await first.response.arrayBuffer())),
      [0x1a, 0x02, 0x03, 0x04],
    );
    assert.equal(first.calls.api.length, 0);
    assert.equal(first.calls.assets.length, 0);
    assert.deepEqual(
      upstream.map((call) => call.url),
      [PLANET_URL, "https://tiles.openfreemap.org/planet/20261220_080001_pt/14/13391/7147.pbf"],
    );
    assert.equal(upstream[0].headers.accept, "application/json");
    assert.equal(upstream[1].headers.accept, "application/x-protobuf");
    const planetCache = cache.store.get(`${ORIGIN}/map/.planet-tilejson`);
    assert.ok(planetCache);
    assert.equal(planetCache.headers.get("cache-control"), "public, max-age=3600");
    const tileCache = cache.store.get(`${ORIGIN}${tilePath}`);
    assert.ok(tileCache);

    const second = await fetchWorker(tilePath, {});
    assert.equal(second.response.status, 200);
    assert.equal(
      second.response.headers.get("cache-control"),
      "public, max-age=604800, stale-while-revalidate=86400",
    );
    assert.equal(upstream.length, 2);

    const head = await fetchWorker(tilePath, { method: "HEAD" });
    assert.equal(head.response.status, 200);
    assert.equal(head.response.headers.get("access-control-allow-origin"), "*");
    assert.equal(await head.response.text(), "");

    // A different tile reuses the cached planet TileJSON template.
    const other = await fetchWorker("/map/tiles/13/6695/3573.pbf", {});
    assert.equal(other.response.status, 200);
    assert.equal(upstream.length, 3);
    assert.equal(upstream[0].url, PLANET_URL);
    assert.notEqual(upstream[2].url, PLANET_URL);
  });

  // Upstream 204/404 become a short-cacheable 204.
  for (const upstreamStatus of [204, 404]) {
    const missCache = fakeEdgeCache();
    const missFetches = [];
    await withGlobals(
      {
        caches: { default: missCache },
        fetch: async (input) => {
          const url = typeof input === "string" ? input : input.url;
          missFetches.push(url);
          if (url === PLANET_URL) return planetResponse();
          return new Response(null, { status: upstreamStatus });
        },
      },
      async () => {
        const path = `/map/tiles/12/3347/1786.pbf`;
        const { response } = await fetchWorker(path, {});
        assert.equal(response.status, 204);
        assert.equal(response.headers.get("cache-control"), "public, max-age=3600");
        assert.equal(response.headers.get("access-control-allow-origin"), "*");
        assert.equal(response.headers.get("content-type"), null);
        assert.equal(response.headers.get("x-content-type-options"), "nosniff");
        assert.equal(missCache.store.has(`${ORIGIN}${path}`), true);
        const again = await fetchWorker(path, {});
        assert.equal(again.response.status, 204);
        assert.equal(missFetches.filter((url) => url.includes("/12/3347/1786.pbf")).length, 1);
      },
    );
  }

  // No `caches` global (Node tests): the proxy still works without throwing.
  const noCacheFetches = [];
  await withGlobals(
    {
      fetch: async (input) => {
        const url = typeof input === "string" ? input : input.url;
        noCacheFetches.push(url);
        if (url === PLANET_URL) return planetResponse();
        return new Response(new Uint8Array([9]), {
          status: 200,
          headers: { "content-type": "application/x-protobuf" },
        });
      },
    },
    async () => {
      const { response } = await fetchWorker("/map/tiles/10/837/447.pbf", {});
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("access-control-allow-origin"), "*");
      assert.deepEqual(Array.from(new Uint8Array(await response.arrayBuffer())), [9]);
      assert.equal(noCacheFetches.length, 2);
    },
  );
});

test("/map/tiles rejects invalid, SSRF and out-of-range paths without fetching upstream", async () => {
  const fetches = [];
  const fetchStub = async (input) => {
    fetches.push(String(input));
    return new Response("unexpected", { status: 500 });
  };
  await withGlobals({ caches: { default: fakeEdgeCache() }, fetch: fetchStub }, async () => {
    const invalidPaths = [
      "/map/tiles/17/0/0.pbf",
      "/map/tiles/99/0/0.pbf",
      "/map/tiles/14/16384/0.pbf",
      "/map/tiles/14/0/16384.pbf",
      "/map/tiles/14/1/2.png",
      "/map/tiles/a/b/c.pbf",
      "/map/tiles/14/1/2.pbf/extra",
      "/map/tiles/14/1.5/2.pbf",
      "/map/tiles/-1/0/0.pbf",
      "/map/tiles/14/1/2/3.pbf",
      "/map/tiles/http://evil.example/0/0/0.pbf",
      "/map/tiles/..%2f..%2fplanet/0/0.pbf",
    ];
    for (const path of invalidPaths) {
      const { response, calls } = await fetchWorker(path, {});
      assert.equal(response.status, 404, path);
      assert.equal(response.headers.get("content-type"), "application/problem+json", path);
      assert.equal(response.headers.get("cache-control"), "no-store", path);
      assert.equal(response.headers.get("access-control-allow-origin"), null, path);
      assert.equal((await response.json()).code, "not_found", path);
      assert.equal(calls.api.length, 0, path);
      assert.equal(calls.assets.length, 0, path);
    }
    assert.equal(fetches.length, 0);

    for (const method of ["POST", "PUT", "DELETE"]) {
      const { response } = await fetchWorker("/map/tiles/14/1/2.pbf", { method });
      assert.equal(response.status, 405, method);
      assert.equal(response.headers.get("allow"), "GET, HEAD");
      assert.equal(response.headers.get("access-control-allow-origin"), null);
    }
    assert.equal(fetches.length, 0);
  });
});

test("/map/tiles validates the planet TileJSON template and upstream failures", async () => {
  const invalidTemplates = [
    "https://evil.example/planet/{z}/{x}/{y}.pbf",
    "http://tiles.openfreemap.org/planet/x/{z}/{x}/{y}.pbf",
    "https://tiles.openfreemap.org/planet-evil/{z}/{x}/{y}.pbf",
    "https://tiles.openfreemap.org/fonts/{z}/{x}/{y}.pbf",
    "https://tiles.openfreemap.org/planet/x/1/2.pbf",
    "not a url",
  ];
  for (const template of invalidTemplates) {
    const fetches = [];
    await withGlobals(
      {
        caches: { default: fakeEdgeCache() },
        fetch: async (input) => {
          const url = typeof input === "string" ? input : input.url;
          fetches.push(url);
          if (url === PLANET_URL) return planetResponse(template);
          return new Response("must not fetch", { status: 200 });
        },
      },
      async () => {
        const { response } = await fetchWorker("/map/tiles/14/1/2.pbf", {});
        assert.equal(response.status, 502, template);
        assert.equal(response.headers.get("content-type"), "application/problem+json");
        assert.equal(response.headers.get("cache-control"), "no-store");
        const body = await response.json();
        assert.equal(body.code, "internal_error");
        assert.equal(fetches.length, 1, template);
        assert.equal(fetches[0], PLANET_URL);
      },
    );
  }

  for (const planetStub of [
    async () => {
      throw new Error("network down");
    },
    async () => new Response("down", { status: 503 }),
    async () => new Response("<html>not json", { status: 200 }),
  ]) {
    await withGlobals({ caches: { default: fakeEdgeCache() }, fetch: planetStub }, async () => {
      const { response } = await fetchWorker("/map/tiles/14/1/2.pbf", {});
      assert.equal(response.status, 502);
      assert.equal((await response.json()).code, "internal_error");
    });
  }

  const validCache = fakeEdgeCache();
  await withGlobals(
    {
      caches: { default: validCache },
      fetch: async (input) => {
        const url = typeof input === "string" ? input : input.url;
        if (url === PLANET_URL) return planetResponse();
        if (url.endsWith("/14/1/2.pbf")) return new Response("boom", { status: 500 });
        throw new Error("upstream offline");
      },
    },
    async () => {
      const serverError = await fetchWorker("/map/tiles/14/1/2.pbf", {});
      assert.equal(serverError.response.status, 502);
      assert.equal((await serverError.response.json()).code, "internal_error");
      const offline = await fetchWorker("/map/tiles/14/1/3.pbf", {});
      assert.equal(offline.response.status, 502);
      assert.equal((await offline.response.json()).code, "internal_error");
    },
  );

  // A cache write rejection must not turn a tile into a 502.
  await withGlobals(
    {
      caches: {
        default: {
          async match() {
            return undefined;
          },
          async put() {
            throw new Error("cache unavailable");
          },
        },
      },
      fetch: async (input) => {
        const url = typeof input === "string" ? input : input.url;
        if (url === PLANET_URL) return planetResponse();
        return new Response(new Uint8Array([7]), { status: 200 });
      },
    },
    async () => {
      const { response } = await fetchWorker("/map/tiles/14/1/2.pbf", {});
      assert.equal(response.status, 200);
      assert.deepEqual(Array.from(new Uint8Array(await response.arrayBuffer())), [7]);
    },
  );
});

test("/map/fonts proxies only whitelisted Noto Sans stacks and rejects everything else", async () => {
  const cache = fakeEdgeCache();
  const upstream = [];
  const fetchStub = async (input, init = {}) => {
    const url = typeof input === "string" ? input : input.url;
    upstream.push({ url, headers: init.headers });
    if (
      url === "https://tiles.openfreemap.org/fonts/Noto%20Sans%20Regular/0-255.pbf" ||
      url === "https://tiles.openfreemap.org/fonts/Noto%20Sans%20Bold/0-255.pbf"
    ) {
      return new Response(new Uint8Array([0x00, 0x01, 0x02]), {
        status: 200,
        headers: { "content-type": "application/x-protobuf" },
      });
    }
    return new Response(null, { status: 404 });
  };
  await withGlobals({ caches: { default: cache }, fetch: fetchStub }, async () => {
    const regularPath = "/map/fonts/Noto%20Sans%20Regular/0-255.pbf";
    const first = await fetchWorker(regularPath, {});
    assert.equal(first.response.status, 200);
    assert.equal(first.response.headers.get("content-type"), "application/x-protobuf");
    assert.equal(first.response.headers.get("cache-control"), "public, max-age=2592000, immutable");
    assert.equal(first.response.headers.get("access-control-allow-origin"), "*");
    assert.equal(first.response.headers.get("x-content-type-options"), "nosniff");
    const csp = first.response.headers.get("content-security-policy") ?? "";
    assert.match(csp, /default-src 'none'/);
    assert.match(csp, /frame-ancestors 'self'/);
    assert.deepEqual(
      Array.from(new Uint8Array(await first.response.arrayBuffer())),
      [0x00, 0x01, 0x02],
    );
    assert.equal(first.calls.api.length, 0);
    assert.equal(first.calls.assets.length, 0);
    assert.deepEqual(upstream, [
      {
        url: "https://tiles.openfreemap.org/fonts/Noto%20Sans%20Regular/0-255.pbf",
        headers: { accept: "application/x-protobuf" },
      },
    ]);
    assert.ok(cache.store.has(`${ORIGIN}${regularPath}`));

    const hit = await fetchWorker(regularPath, {});
    assert.equal(hit.response.status, 200);
    assert.equal(upstream.length, 1);

    const bold = await fetchWorker("/map/fonts/Noto%20Sans%20Bold/0-255.pbf", {});
    assert.equal(bold.response.status, 200);
    assert.equal(
      upstream[1].url,
      "https://tiles.openfreemap.org/fonts/Noto%20Sans%20Bold/0-255.pbf",
    );

    const missPath = "/map/fonts/Noto%20Sans%20Bold/256-511.pbf";
    const miss = await fetchWorker(missPath, {});
    assert.equal(miss.response.status, 204);
    assert.equal(miss.response.headers.get("cache-control"), "public, max-age=3600");
    assert.equal(miss.response.headers.get("access-control-allow-origin"), "*");
    assert.equal(miss.response.headers.get("x-content-type-options"), "nosniff");
  });

  const rejected = [
    "/map/fonts/Noto%20Sans%20Black/0-255.pbf",
    "/map/fonts/Open%20Sans/0-255.pbf",
    "/map/fonts/Noto+Sans+Regular/0-255.pbf",
    "/map/fonts/Noto%20Sans%20Regular/abc.pbf",
    "/map/fonts/Noto%20Sans%20Regular/0--255.pbf",
    "/map/fonts/Noto%20Sans%20Regular/0-255.ttf",
    "/map/fonts/Noto%20Sans%20Regular/0-255.pbf/extra",
    "/map/fonts/Noto%20Sans%20Regular/0-255/0.pbf",
    "/map/fonts/%E0%A4%A/0-255.pbf",
    "/map/fonts/Noto%20Sans%20Bold/../Regular/0-255.pbf",
  ];
  const fetches = [];
  await withGlobals(
    {
      caches: { default: fakeEdgeCache() },
      fetch: async (input) => {
        fetches.push(String(input));
        return new Response("must not fetch", { status: 200 });
      },
    },
    async () => {
      for (const path of rejected) {
        const { response, calls } = await fetchWorker(path, {});
        assert.equal(response.status, 404, path);
        assert.equal(response.headers.get("content-type"), "application/problem+json", path);
        assert.equal(response.headers.get("cache-control"), "no-store", path);
        assert.equal(response.headers.get("access-control-allow-origin"), null, path);
        assert.equal((await response.json()).code, "not_found", path);
        assert.equal(calls.api.length, 0, path);
        assert.equal(calls.assets.length, 0, path);
      }
      for (const method of ["POST", "PUT", "DELETE"]) {
        const { response } = await fetchWorker("/map/fonts/Noto%20Sans%20Regular/0-255.pbf", {
          method,
        });
        assert.equal(response.status, 405, method);
        assert.equal(response.headers.get("allow"), "GET, HEAD");
      }
      assert.equal(fetches.length, 0);
    },
  );

  // Upstream failure and network error return 502 Problem Details, not a 500.
  await withGlobals(
    {
      caches: { default: fakeEdgeCache() },
      fetch: async () => {
        throw new Error("offline");
      },
    },
    async () => {
      const { response } = await fetchWorker("/map/fonts/Noto%20Sans%20Regular/0-255.pbf", {});
      assert.equal(response.status, 502);
      assert.equal(response.headers.get("content-type"), "application/problem+json");
      assert.equal((await response.json()).code, "internal_error");
    },
  );
});

test("/v1 and /v1/* are forwarded to the API binding with manual redirects and original headers", async () => {
  const { response, calls } = await fetchWorker(
    "/v1/activities/act-1/join",
    {
      method: "POST",
      headers: {
        cookie: "gomate.session=ok",
        origin: ORIGIN,
        "x-request-id": "req_test_1",
        "content-type": "application/json",
      },
      body: JSON.stringify({ plan_revision: 1 }),
    },
    {
      api: () =>
        new Response(null, {
          status: 302,
          headers: { location: "gomate-auth://auth/callback?code=c&state=s" },
        }),
    },
  );
  assert.equal(response.status, 302);
  assert.equal(response.headers.get("location"), "gomate-auth://auth/callback?code=c&state=s");
  assert.equal(calls.api.length, 1);
  const forwarded = calls.api[0];
  assert.equal(forwarded.redirect, "manual");
  assert.equal(new URL(forwarded.url).pathname, "/v1/activities/act-1/join");
  assert.equal(forwarded.headers.get("cookie"), "gomate.session=ok");
  assert.equal(forwarded.headers.get("origin"), ORIGIN);
  assert.equal(forwarded.headers.get("x-request-id"), "req_test_1");
  assert.equal(calls.assets.length, 0);
});

test("/v1 unknown path still reaches the API (never SPA fallback or local 404)", async () => {
  const { response, calls } = await fetchWorker(
    "/v1/unknown",
    {
      headers: { accept: "text/html" },
    },
    {
      assets: { "/index.html": indexShell },
      api: () =>
        new Response(JSON.stringify({ code: "not_found", request_id: "req_api" }), {
          status: 404,
          headers: { "content-type": "application/problem+json" },
        }),
    },
  );
  assert.equal(response.status, 404);
  assert.equal(response.headers.get("content-type"), "application/problem+json");
  assert.equal(calls.api.length, 1);
  assert.equal(calls.assets.length, 0);
});

test("OAuth discovery paths under /.well-known/ and /v1/auth/ go to the API; domain association files stay static", async () => {
  for (const path of [
    "/.well-known/oauth-authorization-server",
    "/.well-known/oauth-authorization-server/v1/auth",
    "/v1/auth/.well-known/oauth-authorization-server",
  ]) {
    const { response, calls } = await fetchWorker(
      path,
      { headers: { accept: "application/json" } },
      {
        api: () =>
          new Response("{}", { status: 200, headers: { "content-type": "application/json" } }),
      },
    );
    assert.equal(response.status, 200, path);
    assert.equal(calls.api.length, 1, path);
    assert.equal(calls.assets.length, 0, path);
  }

  const aasa = await fetchWorker(
    "/.well-known/apple-app-site-association",
    {},
    {
      assets: {
        "/.well-known/apple-app-site-association": () =>
          new Response('{"applinks":{"details":[]}}', {
            status: 200,
            headers: { "cache-control": "no-cache" },
          }),
      },
    },
  );
  assert.equal(aasa.response.status, 200);
  assert.equal(aasa.response.headers.get("content-type"), "application/json; charset=utf-8");
  assert.equal(aasa.calls.api.length, 0);

  const post = await fetchWorker("/.well-known/apple-app-site-association", { method: "POST" });
  assert.equal(post.response.status, 405);

  const unknown = await fetchWorker(
    "/.well-known/unknown",
    { headers: { accept: "text/html" } },
    {
      assets: { "/index.html": indexShell },
    },
  );
  assert.equal(unknown.response.status, 404);
  assert.equal(unknown.response.headers.get("content-type"), "application/problem+json");
  assert.equal(unknown.calls.api.length, 0);
});

test("PWA manifest and hashed icons are served from static assets unchanged", async () => {
  const assets = {
    "/manifest.webmanifest": () =>
      new Response('{"icons":[{"src":"/icons/180.abc.png","sizes":"180x180"}]}', {
        status: 200,
        headers: {
          "content-type": "application/manifest+json",
          "cache-control": "no-cache",
        },
      }),
    "/icons/180.abc.png": () =>
      new Response("png", {
        status: 200,
        headers: {
          "content-type": "image/png",
          "cache-control": "public, max-age=31536000, immutable",
        },
      }),
  };
  for (const path of ["/manifest.webmanifest", "/icons/180.abc.png"]) {
    const { response, calls } = await fetchWorker(path, { headers: { accept: "*/*" } }, { assets });
    assert.equal(response.status, 200, path);
    assert.equal(calls.api.length, 0, path);
    assert.equal(calls.assets.length, 1, path);
  }
  const manifest = await fetchWorker(
    "/manifest.webmanifest",
    { headers: { accept: "application/manifest+json" } },
    { assets },
  );
  assert.equal(manifest.response.headers.get("cache-control"), "no-cache");
});

test("API binding failure returns 502 Problem Details", async () => {
  const { response } = await fetchWorker(
    "/v1/__echo",
    {},
    {
      api: () => {
        throw new Error("binding unavailable");
      },
    },
  );
  assert.equal(response.status, 502);
  assert.equal(response.headers.get("content-type"), "application/problem+json");
  assert.equal((await response.json()).code, "internal_error");
});

test("multipart avatar upload is forwarded byte-for-byte with its boundary intact", async () => {
  const form = new FormData();
  const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 0xff, 0xd9]);
  form.append("file", new File([bytes], "avatar.jpg", { type: "image/jpeg" }));
  const sent = new Request(`${ORIGIN}/v1/me/avatar`, { method: "POST", body: form });
  const contentType = sent.headers.get("content-type");
  assert.ok(contentType?.startsWith("multipart/form-data; boundary="));
  const sentBytes = new Uint8Array(await sent.clone().arrayBuffer());

  let received = null;
  const { env } = makeEnv({
    api: async (request) => {
      received = request;
      return new Response(JSON.stringify({ avatar_url: "https://example.test/a.jpg" }), {
        status: 200,
        headers: { "content-type": "application/json", "x-api-stub": "1" },
      });
    },
  });
  const response = await worker.fetch(sent, env);
  assert.equal(response.status, 200);
  assert.equal(received.method, "POST");
  assert.equal(new URL(received.url).pathname, "/v1/me/avatar");
  assert.equal(received.headers.get("content-type"), contentType);
  const receivedBytes = new Uint8Array(await received.arrayBuffer());
  assert.deepEqual([...receivedBytes], [...sentBytes]);
  assert.equal((await response.json()).avatar_url, "https://example.test/a.jpg");
});

test("avatar media GET is proxied as a binary body with public immutable caching", async () => {
  const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 1, 2, 3]);
  const headers = {
    "content-type": "image/png",
    "cache-control": "public, max-age=31536000, immutable",
    "x-content-type-options": "nosniff",
  };
  const { response, calls } = await fetchWorker(
    "/v1/media/avatars/user-1/0123456789abcdef.png",
    { headers: { accept: "image/avif,image/webp,image/png,*/*" } },
    { api: () => new Response(bytes, { status: 200, headers }) },
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "image/png");
  assert.equal(response.headers.get("cache-control"), headers["cache-control"]);
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(response.headers.get("x-api-stub"), null);
  assert.deepEqual([...new Uint8Array(await response.arrayBuffer())], [...bytes]);
  assert.equal(calls.api.length, 1);
  assert.equal(calls.assets.length, 0);

  // A missing object surfaces the API's 404 Problem Details unchanged.
  const missing = await fetchWorker(
    "/v1/media/avatars/user-1/0123456789abcdef.png",
    { headers: { accept: "image/*" } },
    {
      api: () =>
        new Response(JSON.stringify({ code: "not_found", status: 404 }), {
          status: 404,
          headers: { "content-type": "application/problem+json", "cache-control": "no-store" },
        }),
    },
  );
  assert.equal(missing.response.status, 404);
  assert.equal(missing.response.headers.get("cache-control"), "no-store");
  assert.equal(missing.calls.assets.length, 0);
});
