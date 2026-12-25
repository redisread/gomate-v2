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
  const assets = {
    "/map/index.html": () =>
      new Response('<main id="map"></main>', {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
      }),
    "/map/map.js": () =>
      new Response("console.log('map')", {
        status: 200,
        headers: { "content-type": "text/javascript; charset=utf-8" },
      }),
    "/map/map-worker.cjs": () =>
      new Response("self.onmessage = () => {};", {
        status: 200,
        headers: { "content-type": "application/octet-stream" },
      }),
  };
  for (const path of ["/map", "/map/", "/map/map.js", "/map/map-worker.cjs"]) {
    const { response, calls } = await fetchWorker(path, {}, { assets });
    assert.equal(response.status, 200, path);
    const csp = response.headers.get("content-security-policy") ?? "";
    assert.match(csp, /default-src 'none'/);
    assert.match(csp, /frame-ancestors 'self'/);
    assert.match(csp, /connect-src 'self' https:\/\/tiles\.openfreemap\.org/);
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.equal(
      response.headers.get("cache-control"),
      path === "/map/map.js" || path === "/map/map-worker.cjs" ? null : "no-cache",
    );
    if (path === "/map/map-worker.cjs") {
      assert.equal(response.headers.get("content-type"), "text/javascript; charset=utf-8");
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
