import { describe, expect, it, vi } from "vitest";
import {
  expandMediaJson,
  expandMediaUrl,
  isAvatarMediaPath,
  isAvatarSeed,
  isGeneratedAvatarPath,
  normalizeAvatarImageType,
  sniffImageType,
} from "../src/modules/avatar-media";

const ORIGIN = "https://api.gomate.test";
const SEED = "11111111-1111-4111-8111-111111111111";
const ALNUM = "AbCdEfGhIjKlMnOpQrStUvWxYz012345";
const STORED = `/v1/media/avatars/${SEED}/0123456789abcdef.jpg`;

describe("expandMediaUrl", () => {
  it("expands our own /v1/media/ and generated /v1/avatars/<seed>.svg paths", () => {
    expect(expandMediaUrl(ORIGIN, STORED)).toBe(`${ORIGIN}${STORED}`);
    expect(expandMediaUrl(ORIGIN, "/v1/media/avatars/x/y.webp")).toBe(
      `${ORIGIN}/v1/media/avatars/x/y.webp`,
    );
    expect(expandMediaUrl(ORIGIN, `/v1/avatars/${SEED}.svg`)).toBe(
      `${ORIGIN}/v1/avatars/${SEED}.svg`,
    );
    expect(expandMediaUrl(ORIGIN, `/v1/avatars/${ALNUM}.svg`)).toBe(
      `${ORIGIN}/v1/avatars/${ALNUM}.svg`,
    );
  });

  it("leaves external URLs, protocol-relative, empty and malformed avatar paths untouched", () => {
    const untouched = [
      "https://cdn.example.com/avatar.png",
      "http://localhost:8787/v1/media/avatars/a/b.jpg",
      "//cdn.example.com/v1/media/avatars/a/b.jpg",
      "data:image/png;base64,AAAA",
      "/v1/media",
      "/v1/media/../avatars/x.svg",
      "",
      // Generated avatar paths must match the strict seed + .svg shape.
      "/v1/avatars/not-a-seed.svg",
      "/v1/avatars/.svg",
      `/v1/avatars/${SEED}.png`,
      `/v1/avatars/${SEED}`,
      `/v1/avatars/${ALNUM.slice(0, 31)}.svg`,
      `/v1/avatars/${ALNUM}X.svg`,
      `/v1/avatars/${ALNUM.slice(0, 15)}_${ALNUM.slice(16)}.svg`,
      `/v1/avatars/${ALNUM}.svg?x=1`,
      `/v1/avatars/${ALNUM}.svg#x`,
      `/v1/avatars/../${ALNUM}.svg`,
      `/v1/avatars/${ALNUM}%2F.svg`,
      `/v1/avatars/${ALNUM}/x.svg`,
      `/v1/avatars/${ALNUM}\\x.svg`,
    ];
    for (const value of untouched) {
      expect(expandMediaUrl(ORIGIN, value), value).toBe(value);
    }
  });
});

describe("expandMediaJson", () => {
  it("skips JSON parsing when the body has no stored avatar path", () => {
    const parse = vi.spyOn(JSON, "parse");
    try {
      expect(expandMediaJson(ORIGIN, JSON.stringify({ ok: true, items: [] }))).toBeNull();
      expect(parse).not.toHaveBeenCalled();
    } finally {
      parse.mockRestore();
    }
  });

  it("expands avatar_url, image and picture fields, including nested arrays", () => {
    const input = JSON.stringify({
      user_id: SEED,
      avatar_url: STORED,
      host: { avatar_url: STORED },
      items: [
        { sender: { avatar_url: `/v1/media/avatars/${SEED}/fedcba9876543210.png` } },
        { peer: null },
      ],
      user: { id: SEED, email: "a@example.com", image: STORED, name: "阿晴" },
      picture: STORED,
    });
    const out = expandMediaJson(ORIGIN, input);
    expect(out).not.toBeNull();
    expect(JSON.parse(out!)).toEqual({
      user_id: SEED,
      avatar_url: `${ORIGIN}${STORED}`,
      host: { avatar_url: `${ORIGIN}${STORED}` },
      items: [
        {
          sender: { avatar_url: `${ORIGIN}/v1/media/avatars/${SEED}/fedcba9876543210.png` },
        },
        { peer: null },
      ],
      user: { id: SEED, email: "a@example.com", image: `${ORIGIN}${STORED}`, name: "阿晴" },
      picture: `${ORIGIN}${STORED}`,
    });
  });

  it("expands generated /v1/avatars/<seed>.svg paths in avatar_url, image and picture", () => {
    const generated = `/v1/avatars/${ALNUM}.svg`;
    const input = JSON.stringify({
      avatar_url: generated,
      host: { avatar_url: `/v1/avatars/${SEED}.svg` },
      items: [{ sender: { avatar_url: generated } }, { peer: null }],
      user: { id: SEED, image: generated, picture: generated },
      note: generated,
    });
    const out = expandMediaJson(ORIGIN, input);
    expect(out).not.toBeNull();
    const parsed = JSON.parse(out!) as Record<string, unknown>;
    expect(parsed.avatar_url).toBe(`${ORIGIN}${generated}`);
    expect(parsed.host).toEqual({ avatar_url: `${ORIGIN}/v1/avatars/${SEED}.svg` });
    expect(parsed.items).toEqual([
      { sender: { avatar_url: `${ORIGIN}${generated}` } },
      { peer: null },
    ]);
    // `note` is not a media field and is never rewritten.
    expect(parsed.user).toEqual({
      id: SEED,
      image: `${ORIGIN}${generated}`,
      picture: `${ORIGIN}${generated}`,
    });
    expect(parsed.note).toBe(generated);
  });

  it("returns null when nothing changes, keeping generated-avatar nulls, external URLs and non-JSON untouched", () => {
    const defaults = JSON.stringify({
      avatar_url: null,
      user: { image: "/v1/avatars/not-a-seed.svg", picture: "https://cdn.example.com/me.png" },
      items: [{ avatar_url: "https://cdn.example.com/a.jpg" }],
    });
    expect(expandMediaJson(ORIGIN, defaults)).toBeNull();
    // A field not known to hold media is not rewritten even if it looks like a path.
    expect(expandMediaJson(ORIGIN, JSON.stringify({ note: STORED }))).toBeNull();
    expect(expandMediaJson(ORIGIN, "not json")).toBeNull();
    expect(expandMediaJson(ORIGIN, "null")).toBeNull();
  });
});

describe("avatar media path helpers", () => {
  it("accepts only valid avatar media paths", () => {
    expect(isAvatarMediaPath(STORED)).toBe(true);
    expect(isAvatarMediaPath(`/v1/media/avatars/${SEED}/0123456789abcdef.webp`)).toBe(true);
    expect(isAvatarMediaPath(`/v1/avatars/${SEED}.svg`)).toBe(false);
    expect(isAvatarMediaPath("https://cdn.example.com/x.jpg")).toBe(false);
    expect(isAvatarMediaPath(`/v1/media/avatars/${SEED}/0123456789abcdef.gif`)).toBe(false);
    expect(isAvatarMediaPath("/v1/media/avatars/../x.jpg")).toBe(false);
  });

  it("recognizes generated avatar paths and seeds strictly", () => {
    expect(isGeneratedAvatarPath(`/v1/avatars/${SEED}.svg`)).toBe(true);
    expect(isGeneratedAvatarPath(`/v1/avatars/${ALNUM}.svg`)).toBe(true);
    expect(isGeneratedAvatarPath(`/v1/avatars/${ALNUM.toLowerCase()}.svg`)).toBe(true);
    expect(isGeneratedAvatarPath(STORED)).toBe(false);
    expect(isGeneratedAvatarPath(`/v1/avatars/${ALNUM}.svg/extra`)).toBe(false);
    expect(isAvatarSeed(SEED)).toBe(true);
    expect(isAvatarSeed(ALNUM)).toBe(true);
    expect(isAvatarSeed("short")).toBe(false);
    expect(isAvatarSeed(`${ALNUM.slice(0, 31)}_`)).toBe(false);
  });

  it("normalizes declared types and sniffs magic bytes", () => {
    expect(normalizeAvatarImageType("image/jpeg")).toBe("image/jpeg");
    expect(normalizeAvatarImageType("image/jpeg; charset=binary")).toBe("image/jpeg");
    expect(normalizeAvatarImageType("image/jpg")).toBeNull();
    expect(normalizeAvatarImageType("IMAGE/PNG")).toBe("image/png");
    expect(normalizeAvatarImageType("image/gif")).toBeNull();
    expect(normalizeAvatarImageType(null)).toBeNull();
    expect(sniffImageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniffImageType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(
      "image/png",
    );
    expect(sniffImageType(new TextEncoder().encode("RIFF\x10\x00\x00\x00WEBPVP8L"))).toBe(
      "image/webp",
    );
    expect(sniffImageType(new TextEncoder().encode("GIF89a...."))).toBeNull();
    expect(sniffImageType(new Uint8Array([0xff]))).toBeNull();
  });
});
