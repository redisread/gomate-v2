/// <reference types="@cloudflare/vitest-plugin/types" />
import { describe, expect, it } from "vitest";
import {
  APP_ORIGIN,
  api,
  bearer,
  createBearerUser,
  jsonRequest,
  seedCatalog,
  uniqueIp,
  web,
} from "./helpers";

function futureIso(hours: number): string {
  return new Date(Date.now() + hours * 3600_000).toISOString();
}

async function publishActivity(locationId: string): Promise<string> {
  const host = await createBearerUser("cache-host@example.com");
  const res = await api(
    "/v1/activities",
    jsonRequest(
      {
        request_key: crypto.randomUUID(),
        title: "缓存策略测试活动",
        description: "",
        primary_location_id: locationId,
        type: "citywalk",
        tag_ids: [],
        starts_at: futureIso(48),
        ends_at: futureIso(51),
        capacity: 2,
        is_multi_stop: false,
      },
      bearer(host.token),
    ),
  );
  expect(res.status).toBe(201);
  return ((await res.json()) as { id: string }).id;
}

describe("public read edge-cache headers", () => {
  it("marks the four viewer-independent public reads edge-cacheable but browser no-store", async () => {
    const catalog = await seedCatalog();
    const policies = [
      {
        path: "/v1/cities",
        edgeCacheControl: "public, max-age=300, stale-while-revalidate=300",
        tag: "cities",
      },
      {
        path: "/v1/tags",
        edgeCacheControl: "public, max-age=300, stale-while-revalidate=300",
        tag: "tags",
      },
      {
        path: `/v1/locations?city_id=${catalog.cityId}`,
        edgeCacheControl: "public, max-age=60, stale-while-revalidate=60",
        tag: "locations",
      },
      {
        path: `/v1/activities?city_id=${catalog.cityId}`,
        edgeCacheControl: "public, max-age=30, stale-while-revalidate=30",
        tag: "activities",
      },
    ];
    for (const [entry, call] of [
      ["public", api],
      ["web", web],
    ] as const) {
      for (const policy of policies) {
        const res = await call(policy.path);
        expect(res.status, `${entry} ${policy.path}`).toBe(200);
        expect(res.headers.get("cache-control"), `${entry} ${policy.path}`).toBe("no-store");
        expect(res.headers.get("cloudflare-cdn-cache-control"), `${entry} ${policy.path}`).toBe(
          policy.edgeCacheControl,
        );
        expect(res.headers.get("cache-tag"), `${entry} ${policy.path}`).toBe(policy.tag);
        expect(res.headers.get("set-cookie"), `${entry} ${policy.path}`).toBeNull();
      }
    }
  });

  it("keeps errors on cacheable paths and detail/private routes no-store", async () => {
    const catalog = await seedCatalog();
    const activityId = await publishActivity(catalog.locationId);

    const errors = [
      "/v1/activities",
      "/v1/activities?city_id=nope",
      `/v1/activities?city_id=${catalog.cityId}&limit=999`,
      "/v1/locations?city_id=nope",
      `/v1/locations?city_id=${catalog.cityId}&limit=999`,
    ];
    for (const path of errors) {
      for (const call of [api, web]) {
        const res = await call(path);
        expect(res.status, path).toBeGreaterThanOrEqual(400);
        expect(res.headers.get("cache-control"), path).toBe("no-store");
        expect(res.headers.get("cloudflare-cdn-cache-control"), path).toBeNull();
        expect(res.headers.get("cache-tag"), path).toBeNull();
      }
    }

    const noStoreOk = [`/v1/locations/${catalog.locationId}`, `/v1/activities/${activityId}`];
    for (const path of noStoreOk) {
      for (const call of [api, web]) {
        const res = await call(path);
        expect(res.status, path).toBe(200);
        expect(res.headers.get("cache-control"), path).toBe("no-store");
        expect(res.headers.get("cloudflare-cdn-cache-control"), path).toBeNull();
        expect(res.headers.get("cache-tag"), path).toBeNull();
      }
    }

    for (const path of ["/v1/locations/missing", "/v1/activities/missing", "/v1/me"]) {
      for (const call of [api, web]) {
        const res = await call(path);
        expect(res.status, path).toBeGreaterThanOrEqual(400);
        expect(res.headers.get("cache-control"), path).toBe("no-store");
        expect(res.headers.get("cloudflare-cdn-cache-control"), path).toBeNull();
        expect(res.headers.get("cache-tag"), path).toBeNull();
      }
    }
  });

  it("never marks auth or cookie-setting responses cacheable", async () => {
    const session = await web("/v1/auth/get-session");
    expect(session.status).toBe(200);
    expect(session.headers.get("cache-control")).toBe("no-store");
    expect(session.headers.get("cloudflare-cdn-cache-control")).toBeNull();
    expect(session.headers.get("cache-tag")).toBeNull();

    const signUp = await web(
      "/v1/auth/sign-up/email",
      jsonRequest(
        { email: "cache-auth@example.com", password: "password123", name: "Cache Auth" },
        { origin: APP_ORIGIN, "cf-connecting-ip": uniqueIp() },
      ),
    );
    expect(signUp.status).toBe(200);
    expect(signUp.headers.getSetCookie().length).toBeGreaterThan(0);
    expect(signUp.headers.get("cache-control")).toBe("no-store");
    expect(signUp.headers.get("cloudflare-cdn-cache-control")).toBeNull();
    expect(signUp.headers.get("cache-tag")).toBeNull();
  });
});
