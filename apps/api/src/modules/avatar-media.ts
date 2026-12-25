import type { Env } from "../env";
import { ApiError } from "../http/problem";

/**
 * Uploaded avatar media stored in the R2 bucket `MEDIA` (binding `MEDIA`,
 * bucket `gomate-v2-media` / `gomate-v2-media-preview`).
 *
 * Uploaded objects live under `avatars/<user_id>/<sha256-16hex>.<jpg|png|webp>`;
 * the `users.image` column holds the relative path `/v1/media/<key>`.
 * Randomly generated Doodles avatars store `/v1/avatars/<seed>.svg` there
 * instead (no R2 object). DTOs expand both shapes to the request origin at the
 * response boundary (see `expandMediaJson`). The same bytes always map to the
 * same key, so an unchanged re-upload reuses one immutable URL.
 */

export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;
/** Slack for multipart boundaries/headers above the file bytes. */
export const MULTIPART_OVERHEAD_BYTES = 64 * 1024;
export const AVATAR_MEDIA_CACHE_CONTROL = "public, max-age=31536000, immutable";

export type AvatarImageType = "image/jpeg" | "image/png" | "image/webp";

export const AVATAR_IMAGE_EXT: Record<AvatarImageType, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export const AVATAR_CONTENT_TYPE: Record<string, AvatarImageType> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

/** Media URL prefix inside the API namespace (expanded to an absolute URL). */
export const MEDIA_PATH_PREFIX = "/v1/media/";

/** Seed accepted by the generated Doodles avatar route (user id or random seed). */
const UUID_SOURCE = "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}";
export const AVATAR_SEED_SOURCE = `(?:${UUID_SOURCE}|[A-Za-z0-9]{32})`;
const AVATAR_SEED_RE = new RegExp(`^${AVATAR_SEED_SOURCE}$`, "u");

const AVATAR_MEDIA_PATH = /^\/v1\/media\/avatars\/[A-Za-z0-9-]+\/[0-9a-f]{16}\.(?:jpg|png|webp)$/u;
const GENERATED_AVATAR_PATH = new RegExp(`^/v1/avatars/${AVATAR_SEED_SOURCE}\\.svg$`, "u");
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;
const PNG_METADATA_CHUNKS = new Set(["eXIf", "tEXt", "zTXt", "iTXt", "tIME"]);
const WEBP_METADATA_CHUNKS = new Set(["EXIF", "XMP "]);

export function invalidImageError(): ApiError {
  return new ApiError("validation_failed", {
    errors: [{ path: "body.file", code: "invalid_image" }],
  });
}

export function normalizeAvatarImageType(value: string | null | undefined): AvatarImageType | null {
  const essence = (value ?? "").split(";")[0]?.trim().toLowerCase();
  if (essence === "image/jpeg" || essence === "image/png" || essence === "image/webp")
    return essence;
  return null;
}

/** Detects JPEG/PNG/WebP from magic bytes; anything else (SVG, GIF, HTML) is null. */
export function sniffImageType(bytes: Uint8Array): AvatarImageType | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (bytes.length >= 8 && PNG_SIGNATURE.every((byte, index) => bytes[index] === byte)) {
    return "image/png";
  }
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP") {
    return "image/webp";
  }
  return null;
}

function ascii(bytes: Uint8Array, start: number, end: number): string {
  let out = "";
  for (let i = start; i < end; i += 1) out += String.fromCharCode(bytes[i]!);
  return out;
}

function concat(parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const part of parts) total += part.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/**
 * Drops metadata segments from a JPEG: APP1 (EXIF/XMP), APP2 (ICC/FlashPix),
 * APP13 (IPTC/Photoshop) and COM. Scan data from SOS onwards is untouched.
 */
function stripJpeg(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) throw invalidImageError();
  const keep: Uint8Array[] = [bytes.subarray(0, 2)];
  let i = 2;
  let sawScan = false;
  while (i < bytes.length) {
    if (bytes[i] !== 0xff) throw invalidImageError();
    const markerStart = i;
    while (i < bytes.length && bytes[i] === 0xff) i += 1;
    if (i >= bytes.length) throw invalidImageError();
    const marker = bytes[i]!;
    i += 1;
    // SOS: everything after its header is entropy-coded data; EOI ends the image.
    if (marker === 0xda || marker === 0xd9) {
      keep.push(bytes.subarray(markerStart));
      sawScan = true;
      break;
    }
    // Standalone markers (TEM, RST0–RST7) carry no length.
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      keep.push(bytes.subarray(markerStart, i));
      continue;
    }
    if (i + 2 > bytes.length) throw invalidImageError();
    const length = (bytes[i]! << 8) | bytes[i + 1]!;
    if (length < 2 || i + length > bytes.length) throw invalidImageError();
    const segmentEnd = i + length;
    const drop = marker === 0xe1 || marker === 0xe2 || marker === 0xed || marker === 0xfe;
    if (!drop) keep.push(bytes.subarray(markerStart, segmentEnd));
    i = segmentEnd;
  }
  if (!sawScan) throw invalidImageError();
  return concat(keep);
}

/** Drops PNG text/time/EXIF chunks; critical chunks and pixel data are untouched. */
function stripPng(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 8 || !PNG_SIGNATURE.every((byte, index) => bytes[index] === byte)) {
    throw invalidImageError();
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const keep: Uint8Array[] = [bytes.subarray(0, 8)];
  let i = 8;
  let sawHeader = false;
  let sawEnd = false;
  while (i + 12 <= bytes.length) {
    const length = view.getUint32(i);
    const type = ascii(bytes, i + 4, i + 8);
    const end = i + 8 + length + 4;
    if (end > bytes.length) throw invalidImageError();
    if (!sawHeader) {
      if (type !== "IHDR") throw invalidImageError();
      sawHeader = true;
    }
    if (!PNG_METADATA_CHUNKS.has(type)) keep.push(bytes.subarray(i, end));
    i = end;
    if (type === "IEND") {
      sawEnd = true;
      break;
    }
  }
  if (!sawHeader || !sawEnd) throw invalidImageError();
  return concat(keep);
}

/**
 * Drops WebP EXIF/XMP chunks and clears their VP8X feature flags, fixing the
 * RIFF size. A file without metadata chunks is returned as is.
 */
function stripWebp(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 12 || ascii(bytes, 0, 4) !== "RIFF" || ascii(bytes, 8, 12) !== "WEBP") {
    throw invalidImageError();
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks: Array<{ type: string; raw: Uint8Array; data: Uint8Array }> = [];
  let i = 12;
  while (i < bytes.length) {
    if (i + 8 > bytes.length) throw invalidImageError();
    const type = ascii(bytes, i, i + 4);
    const size = view.getUint32(i + 4, true);
    const dataEnd = i + 8 + size;
    const next = dataEnd + (size % 2);
    if (next > bytes.length) throw invalidImageError();
    chunks.push({ type, raw: bytes.subarray(i, next), data: bytes.subarray(i + 8, dataEnd) });
    i = next;
  }
  if (chunks.length === 0) throw invalidImageError();
  if (!chunks.some((chunk) => WEBP_METADATA_CHUNKS.has(chunk.type))) return bytes;
  const parts: Uint8Array[] = [];
  let payloadBytes = 4;
  for (const chunk of chunks) {
    if (WEBP_METADATA_CHUNKS.has(chunk.type)) continue;
    let raw = chunk.raw;
    if (chunk.type === "VP8X") {
      if (chunk.data.length < 1) throw invalidImageError();
      const copy = new Uint8Array(raw);
      // VP8X flags byte: 0x08 = EXIF, 0x04 = XMP.
      copy[8] = copy[8]! & ~0x0c;
      raw = copy;
    }
    parts.push(raw);
    payloadBytes += raw.length;
  }
  const header = new Uint8Array(12);
  header.set([0x52, 0x49, 0x46, 0x46], 0);
  new DataView(header.buffer).setUint32(4, payloadBytes, true);
  header.set([0x57, 0x45, 0x42, 0x50], 8);
  return concat([header, ...parts]);
}

/**
 * Removes embedded metadata (EXIF/GPS/XMP/comments) so that avatars cannot
 * leak capture details even when a client uploaded the picked bytes without
 * re-encoding them. Throws `validation_failed` (`invalid_image`) when the
 * container is malformed.
 */
export function stripImageMetadata(type: AvatarImageType, bytes: Uint8Array): Uint8Array {
  if (type === "image/jpeg") return stripJpeg(bytes);
  if (type === "image/png") return stripPng(bytes);
  return stripWebp(bytes);
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function isAvatarMediaPath(value: string): boolean {
  return AVATAR_MEDIA_PATH.test(value);
}

/** R2 object key for a stored `/v1/media/...` path, or null for other values. */
export function mediaKeyFromPath(value: string): string | null {
  if (!value.startsWith(MEDIA_PATH_PREFIX)) return null;
  const key = value.slice(MEDIA_PATH_PREFIX.length);
  return key.length > 0 ? key : null;
}

/** True for a plain `/v1/media/<key>` path with no traversal, query or fragment. */
function isExpandableMediaPath(value: string): boolean {
  if (!value.startsWith(MEDIA_PATH_PREFIX)) return false;
  const key = value.slice(MEDIA_PATH_PREFIX.length);
  if (key.length === 0 || /[\\?#\s]/u.test(key)) return false;
  return key.split("/").every((segment) => segment !== "" && segment !== "." && segment !== "..");
}

export function isAvatarSeed(value: string): boolean {
  return AVATAR_SEED_RE.test(value);
}

/** Relative URL persisted in `users.image` for a generated Doodles avatar. */
export function generatedAvatarPath(seed: string): string {
  return `/v1/avatars/${seed}.svg`;
}

/** Strict `/v1/avatars/<seed>.svg` path (no traversal, query or fragment). */
export function isGeneratedAvatarPath(value: string): boolean {
  return GENERATED_AVATAR_PATH.test(value);
}

/**
 * Absolute URL for our own stored media paths (`/v1/media/...` and generated
 * `/v1/avatars/<seed>.svg`); other values pass through.
 */
export function expandMediaUrl(origin: string, value: string): string {
  return isExpandableMediaPath(value) || isGeneratedAvatarPath(value) ? `${origin}${value}` : value;
}

export interface StoredAvatarMedia {
  /** R2 object key, e.g. `avatars/<user_id>/<hash>.<ext>`. */
  key: string;
  /** Relative URL persisted in `users.image`, e.g. `/v1/media/avatars/...`. */
  path: string;
}

export async function putAvatarMedia(
  env: Env,
  userId: string,
  type: AvatarImageType,
  bytes: Uint8Array,
): Promise<StoredAvatarMedia> {
  const bucket = env.MEDIA;
  if (!bucket) throw new Error("MEDIA binding is not configured");
  const hash = await sha256Hex(bytes);
  const key = `avatars/${userId}/${hash.slice(0, 16)}.${AVATAR_IMAGE_EXT[type]}`;
  await bucket.put(key, bytes, {
    httpMetadata: {
      contentType: type,
      cacheControl: AVATAR_MEDIA_CACHE_CONTROL,
    },
  });
  return { key, path: `${MEDIA_PATH_PREFIX}${key}` };
}

export async function getAvatarMedia(env: Env, key: string): Promise<R2ObjectBody | null> {
  const bucket = env.MEDIA;
  if (!bucket) return null;
  return bucket.get(key);
}

/** Best-effort removal of a previous avatar object; failures never block the write. */
export async function deleteAvatarMediaPath(env: Env, value: string | null): Promise<void> {
  if (value === null || !isAvatarMediaPath(value)) return;
  const key = mediaKeyFromPath(value);
  if (key === null) return;
  try {
    await env.MEDIA?.delete(key);
  } catch {
    // The row already points at the new avatar; an orphan object is harmless.
  }
}

/** DTO fields that carry media paths stored in D1 (`users.image` today). */
const MEDIA_JSON_KEYS = new Set(["avatar_url", "image", "picture"]);

/**
 * Response-boundary expansion for JSON bodies: rewrites media fields holding
 * our `/v1/media/...` paths to absolute URLs on the request origin. Returns
 * the new JSON text only when something changed, so callers keep the original
 * body for every other response.
 */
export function expandMediaJson(origin: string, text: string): string | null {
  // Most API responses cannot contain stored avatar paths. Avoid parsing and
  // recursively copying those bodies at the response boundary. Better Auth's
  // user.image uses the same relative paths, so responses containing either
  // marker still take the expansion path below.
  if (!text.includes(MEDIA_PATH_PREFIX) && !text.includes("/v1/avatars/")) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  let changed = false;
  const walk = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(walk);
    if (node === null || typeof node !== "object") return node;
    const record = node as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(record)) {
      const expanded =
        typeof entry === "string" && MEDIA_JSON_KEYS.has(key)
          ? expandMediaUrl(origin, entry)
          : entry;
      if (expanded !== entry) {
        out[key] = expanded;
        changed = true;
      } else if (typeof entry === "string" && MEDIA_JSON_KEYS.has(key)) {
        out[key] = entry;
      } else {
        out[key] = walk(entry);
      }
    }
    return out;
  };
  const next = walk(parsed);
  return changed ? JSON.stringify(next) : null;
}
