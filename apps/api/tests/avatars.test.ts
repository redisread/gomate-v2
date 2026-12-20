/// <reference types="@cloudflare/vitest-plugin/types" />
import { describe, expect, it } from "vitest";
import { api, web } from "./helpers";

const SEED_A = "11111111-1111-4111-8111-111111111111";
const SEED_B = "22222222-2222-4222-8222-222222222222";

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

  it("is public on both entries and needs no session", async () => {
    const viaApi = await api(`/v1/avatars/${SEED_A}.svg`);
    const viaWeb = await web(`/v1/avatars/${SEED_A}.svg`);
    expect(viaWeb.status).toBe(200);
    expect(viaWeb.headers.get("content-type")).toBe("image/svg+xml; charset=utf-8");
    expect(viaWeb.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(await viaWeb.text()).toBe(await viaApi.text());
  });

  it("rejects invalid seeds with Problem Details and no-store", async () => {
    for (const path of [
      "/v1/avatars/not-a-uuid.svg",
      "/v1/avatars/.svg",
      `/v1/avatars/${SEED_A}`,
      `/v1/avatars/${SEED_A}.png`,
      `/v1/avatars/${SEED_A.slice(0, -1)}.svg`,
    ]) {
      const res = await api(path);
      expect(res.status, path).toBe(400);
      expect(res.headers.get("content-type"), path).toContain("application/problem+json");
      expect(res.headers.get("cache-control"), path).toBe("no-store");
      expect(((await res.json()) as Problem).code, path).toBe("validation_failed");
    }
  });
});
