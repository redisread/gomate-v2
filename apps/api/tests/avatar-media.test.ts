import { describe, expect, it } from "vitest";
import {
  expandMediaJson,
  expandMediaUrl,
  isAvatarMediaPath,
  normalizeAvatarImageType,
  sniffImageType,
} from "../src/modules/avatar-media";

const ORIGIN = "https://api.gomate.test";
const SEED = "11111111-1111-4111-8111-111111111111";
const ALNUM = "AbCdEfGhIjKlMnOpQrStUvWxYz012345";
const STORED = `/v1/media/avatars/${SEED}/0123456789abcdef.jpg`;

describe("expandMediaUrl", () => {
  it("expands only our own /v1/media/ paths", () => {
    expect(expandMediaUrl(ORIGIN, STORED)).toBe(`${ORIGIN}${STORED}`);
    expect(expandMediaUrl(ORIGIN, "/v1/media/avatars/x/y.webp")).toBe(
      `${ORIGIN}/v1/media/avatars/x/y.webp`,
    );
  });

  it("leaves Doodles default avatar paths, external URLs, protocol-relative and empty values untouched", () => {
    const untouched = [
      `/v1/avatars/${SEED}.svg`,
      `/v1/avatars/${ALNUM}.svg`,
      "https://cdn.example.com/avatar.png",
      "http://localhost:8787/v1/media/avatars/a/b.jpg",
      "//cdn.example.com/v1/media/avatars/a/b.jpg",
      "data:image/png;base64,AAAA",
      "/v1/media",
      "/v1/media/../avatars/x.svg",
      "",
    ];
    for (const value of untouched) {
      expect(expandMediaUrl(ORIGIN, value), value).toBe(value);
    }
  });
});

describe("expandMediaJson", () => {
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

  it("returns null when nothing changes, keeping default avatars, external URLs and non-JSON untouched", () => {
    const defaults = JSON.stringify({
      avatar_url: null,
      user: { image: `/v1/avatars/${SEED}.svg`, picture: "https://cdn.example.com/me.png" },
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
