import { expect, test } from "nsh/test";
import { bytesToBase64 } from "@gomate/app/poster";

/**
 * `bytesToBase64` encodes PNG bytes in chunks. A chunk boundary that is not a
 * multiple of 3 makes every chunk pad early and shifts the following quanta,
 * so any PNG larger than 32KB produced a broken `artifact.dataUrl` (#66).
 * These checks compare against an independent whole-array reference and a
 * strict decoder across the 32KB boundary and real-poster sizes.
 */

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** Independent, unchunked RFC 4648 base64 encoder. */
function referenceBase64(bytes: Uint8Array): string {
  const chars = new Array<string>(Math.ceil(bytes.length / 3) * 4);
  let o = 0;
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i]!;
    const b1 = bytes[i + 1];
    const b2 = bytes[i + 2];
    chars[o++] = ALPHABET[b0 >> 2]!;
    chars[o++] = ALPHABET[((b0 & 3) << 4) | ((b1 ?? 0) >> 4)]!;
    chars[o++] = b1 === undefined ? "=" : ALPHABET[((b1 & 15) << 2) | ((b2 ?? 0) >> 6)]!;
    chars[o++] = b2 === undefined ? "=" : ALPHABET[b2 & 63]!;
  }
  return chars.join("");
}

const DECODE_VALUES = new Int16Array(128);
DECODE_VALUES.fill(-1);
for (let i = 0; i < ALPHABET.length; i += 1) {
  DECODE_VALUES[ALPHABET.charCodeAt(i)] = i;
}

function decodeValue(text: string, index: number): number {
  const code = text.charCodeAt(index);
  return code < DECODE_VALUES.length ? DECODE_VALUES[code]! : -1;
}

/**
 * Strict base64 decoder: rejects wrong length, unknown characters, misplaced
 * padding and non-zero unused bits, then returns the decoded bytes.
 */
function strictDecodeBase64(text: string): Uint8Array {
  if (text.length % 4 !== 0) throw new Error(`length ${text.length} is not a multiple of 4`);
  const padding = text.endsWith("==") ? 2 : text.endsWith("=") ? 1 : 0;
  const dataLength = text.length - padding;
  for (let i = 0; i < dataLength; i += 1) {
    if (decodeValue(text, i) < 0) {
      throw new Error(`invalid base64 character at ${i}: ${JSON.stringify(text[i])}`);
    }
  }
  for (let i = dataLength; i < text.length; i += 1) {
    if (text[i] !== "=") throw new Error(`misplaced padding at ${i}`);
  }
  const out = new Uint8Array((text.length / 4) * 3 - padding);
  let o = 0;
  for (let i = 0; i < text.length; i += 4) {
    const pad = i + 4 === text.length ? padding : 0;
    const c0 = decodeValue(text, i);
    const c1 = decodeValue(text, i + 1);
    const c2 = pad >= 2 ? 0 : decodeValue(text, i + 2);
    const c3 = pad >= 1 ? 0 : decodeValue(text, i + 3);
    if (pad === 2 && (c1 & 15) !== 0) throw new Error("non-zero unused bits before ==");
    if (pad === 1 && (c2 & 3) !== 0) throw new Error("non-zero unused bits before =");
    const value = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    out[o++] = (value >> 16) & 0xff;
    if (pad < 2) out[o++] = (value >> 8) & 0xff;
    if (pad < 1) out[o++] = value & 0xff;
  }
  return out;
}

function expectSameBytes(actual: Uint8Array, expected: Uint8Array): void {
  expect(actual.length).toBe(expected.length);
  for (let i = 0; i < expected.length; i += 1) {
    if (actual[i] !== expected[i]) {
      throw new Error(`byte ${i} differs: ${actual[i]} !== ${expected[i]}`);
    }
  }
}

/** Deterministic pseudo-random bytes (LCG) so every quantum varies. */
function patternBytes(length: number, seed = 0x5f0c1e9a): Uint8Array {
  const bytes = new Uint8Array(length);
  let state = seed >>> 0;
  for (let i = 0; i < length; i += 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    bytes[i] = (state >>> 16) & 0xff;
  }
  return bytes;
}

test("bytesToBase64: RFC 4648 vectors for 0–6 bytes round-trip through a strict decoder", () => {
  const cases: Array<[string, string]> = [
    ["", ""],
    ["f", "Zg=="],
    ["fo", "Zm8="],
    ["foo", "Zm9v"],
    ["foob", "Zm9vYg=="],
    ["fooba", "Zm9vYmE="],
    ["foobar", "Zm9vYmFy"],
  ];
  for (const [input, encoded] of cases) {
    const bytes = new Uint8Array(input.length);
    for (let i = 0; i < input.length; i += 1) bytes[i] = input.charCodeAt(i);
    const out = bytesToBase64(bytes);
    expect(out).toBe(encoded);
    expect(out).toBe(referenceBase64(bytes));
    expectSameBytes(strictDecodeBase64(out), bytes);
  }
});

function expectEncodedRoundTrip(length: number): void {
  const bytes = patternBytes(length);
  const out = bytesToBase64(bytes);
  const reference = referenceBase64(bytes);
  expect(out.length).toBe(reference.length);
  expect(out === reference).toBe(true);
  // Padding only in the final one or two characters.
  const eq = out.indexOf("=");
  expect(eq === -1 || eq >= out.length - 2).toBe(true);
  expectSameBytes(strictDecodeBase64(out), bytes);
}

test("bytesToBase64: inputs around the 32KB chunk boundary encode like the reference with no interior padding", () => {
  const lengths = [
    3, 6, 300, 32736, 32739, 32766, 32767, 32768, 32769, 32770, 32771, 32772, 65469, 65472, 65473,
  ];
  for (const length of lengths) expectEncodedRoundTrip(length);
});

for (const length of [100000, 400000, 450001]) {
  test(`bytesToBase64: ${length}-byte payload matches the reference and strict decoder`, () => {
    expectEncodedRoundTrip(length);
  });
}

test("bytesToBase64: a 32768-byte payload does not pad at the old chunk boundary", () => {
  const bytes = patternBytes(32768);
  const out = bytesToBase64(bytes);
  // 32768 = 3 × 10922 + 2 → 10922 full quanta + one 3-char quantum padded once:
  // 43692 chars, "=" only at the very end.
  expect(out.length).toBe(43692);
  expect(out[43691]).toBe("=");
  expect(out.slice(0, 43691).indexOf("=")).toBe(-1);
  // The first 32766 bytes form a whole number of quanta: 43688 chars, no padding.
  expect(out.slice(0, 43688)).toBe(referenceBase64(bytes.slice(0, 32766)));
  // The final two bytes are encoded with their own padding.
  expect(out.slice(43688)).toBe(referenceBase64(bytes.slice(32766)));
  expectSameBytes(strictDecodeBase64(out), bytes);
});

test("bytesToBase64: every byte value round-trips at chunk-aligned and unaligned lengths", () => {
  const allBytes = new Uint8Array(256);
  for (let i = 0; i < 256; i += 1) allBytes[i] = i;
  for (const repeat of [1, 3, 129]) {
    const bytes = new Uint8Array(256 * repeat);
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = allBytes[i % 256]!;
    const out = bytesToBase64(bytes);
    expect(out === referenceBase64(bytes)).toBe(true);
    expectSameBytes(strictDecodeBase64(out), bytes);
  }
});
