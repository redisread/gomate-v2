/// <reference types="@cloudflare/vitest-plugin/types" />
import { describe, expect, it } from "vitest";
import { api, web } from "./helpers";

const SEED_A = "11111111-1111-4111-8111-111111111111";
const SEED_B = "22222222-2222-4222-8222-222222222222";
// Better Auth's default user id: 32 random [A-Za-z0-9] characters.
const SEED_ALNUM = "AbCdEfGhIjKlMnOpQrStUvWxYz012345";
const SEED_ALNUM_OTHER = "ZzYyXxWwVvUuTtSsRrQqPpOoNnMm0011";

interface Problem {
  code: string;
  status: number;
}

describe("GET /v1/avatars/{seed}.svg", () => {
  it("renders a static Doodles SVG with immutable caching", async () => {
    const res = await api(`/v1/avatars/${SEED_A}.svg`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/svg+xml; charset=utf-8");
    expect(res.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");

    const svg = await res.text();
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain('width="64"');
    expect(svg).toContain('height="64"');
    expect(svg).toContain('data-wf-pack="doodles"');
    expect(svg).toContain('data-wf-shape="circle"');
    expect(svg).toContain('data-wf-motion="off"');
    expect(svg).not.toContain("<script");
    expect(svg).not.toContain("<style");
    expect(svg).not.toMatch(/<animate|@keyframes|\son[a-z]+=/iu);
  });

  it("is stable for the same seed (case-insensitive) and differs across seeds", async () => {
    const first = await (await api(`/v1/avatars/${SEED_A}.svg`)).text();
    const second = await (await api(`/v1/avatars/${SEED_A}.svg`)).text();
    const upper = await (await api(`/v1/avatars/${SEED_A.toUpperCase()}.svg`)).text();
    const other = await (await api(`/v1/avatars/${SEED_B}.svg`)).text();

    expect(second).toBe(first);
    expect(upper).toBe(first);
    expect(other).not.toBe(first);
  });

  it("renders Better Auth 32-character alphanumeric user ids (case-insensitive)", async () => {
    const res = await api(`/v1/avatars/${SEED_ALNUM}.svg`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/svg+xml; charset=utf-8");
    expect(res.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");

    const svg = await res.text();
    expect(svg).toContain('data-wf-pack="doodles"');
    expect(svg).toContain('data-wf-motion="off"');
    expect(await (await api(`/v1/avatars/${SEED_ALNUM}.svg`)).text()).toBe(svg);
    expect(await (await api(`/v1/avatars/${SEED_ALNUM.toLowerCase()}.svg`)).text()).toBe(svg);
    expect(await (await api(`/v1/avatars/${SEED_ALNUM.toUpperCase()}.svg`)).text()).toBe(svg);
    expect(await (await api(`/v1/avatars/${SEED_ALNUM_OTHER}.svg`)).text()).not.toBe(svg);
  });

  it("is public on both entries and needs no session", async () => {
    for (const seed of [SEED_A, SEED_ALNUM]) {
      const viaApi = await api(`/v1/avatars/${seed}.svg`);
      const viaWeb = await web(`/v1/avatars/${seed}.svg`);
      expect(viaWeb.status, seed).toBe(200);
      expect(viaWeb.headers.get("content-type"), seed).toBe("image/svg+xml; charset=utf-8");
      expect(viaWeb.headers.get("cache-control"), seed).toBe("public, max-age=31536000, immutable");
      expect(await viaWeb.text(), seed).toBe(await viaApi.text());
    }
  });

  it("rejects invalid seeds with Problem Details and no-store", async () => {
    for (const path of [
      "/v1/avatars/not-a-uuid.svg",
      "/v1/avatars/.svg",
      `/v1/avatars/${SEED_A}`,
      `/v1/avatars/${SEED_A}.png`,
      `/v1/avatars/${SEED_A.slice(0, -1)}.svg`,
      `/v1/avatars/${SEED_ALNUM.slice(0, -1)}.svg`,
      `/v1/avatars/${SEED_ALNUM}X.svg`,
      `/v1/avatars/${SEED_ALNUM.slice(0, 15)}.${SEED_ALNUM.slice(16)}.svg`,
      `/v1/avatars/${SEED_ALNUM.slice(0, 15)}_${SEED_ALNUM.slice(16)}.svg`,
      `/v1/avatars/${SEED_ALNUM}%2E.svg`,
      `/v1/avatars/${SEED_ALNUM}%2F.svg`,
      `/v1/avatars/${encodeURIComponent(`${SEED_ALNUM}/x`)}.svg`,
    ]) {
      const res = await api(path);
      expect(res.status, path).toBe(400);
      expect(res.headers.get("content-type"), path).toContain("application/problem+json");
      expect(res.headers.get("cache-control"), path).toBe("no-store");
      expect(((await res.json()) as Problem).code, path).toBe("validation_failed");
    }
  });

  it("rejects a raw slash as an unknown route", async () => {
    const res = await api(`/v1/avatars/${SEED_ALNUM.slice(0, 16)}/${SEED_ALNUM.slice(16)}.svg`);
    expect(res.status).toBe(404);
    expect(res.headers.get("content-type")).toContain("application/problem+json");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(((await res.json()) as Problem).code).toBe("not_found");
  });
});
