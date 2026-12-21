/**
 * Offline fixture for `test/avatar-prepare-ios.test.tsx`: runs the shared
 * avatar preparation (#51) over fixed PNG/JPEG bytes and prints what it would
 * upload. On NSH's native hosts the picked bytes must pass through untouched:
 * the native canvas loads `drawImage` images asynchronously, so re-encoding
 * there would upload an empty transparent PNG. Headless (`nsh test`) and the
 * iOS Simulator (`nsh test --target ios`) both run this fixture; no picker,
 * network, account or storage is touched.
 */

import { mount, signal, Text, View } from "nsh";
import { prepareAvatarImage } from "@gomate/app/avatar-image";

const PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEElEQVR42mP4z8AARwzEcQCukw/xOF6MEQAAAABJRU5ErkJggg==";
const JPEG_BASE64 =
  "/9j/4AAQSkZJRgABAQAASABIAAD/4QBMRXhpZgAATU0AKgAAAAgAAYdpAAQAAAABAAAAGgAAAAAAA6ABAAMAAAABAAEAAKACAAQAAAABAAAABKADAAQAAAABAAAABAAAAAD/7QA4UGhvdG9zaG9wIDMuMAA4QklNBAQAAAAAAAA4QklNBCUAAAAAABDUHYzZjwCyBOmACZjs+EJ+/8AAEQgABAAEAwEiAAIRAQMRAf/EAB8AAAEFAQEBAQEBAAAAAAAAAAABAgMEBQYHCAkKC//EALUQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+v/EAB8BAAMBAQEBAQEBAQEAAAAAAAABAgMEBQYHCAkKC//EALURAAIBAgQEAwQHBQQEAAECdwABAgMRBAUhMQYSQVEHYXETIjKBCBRCkaGxwQkjM1LwFWJy0QoWJDThJfEXGBkaJicoKSo1Njc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdoaWpzdHV2d3h5eoKDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uLj5OXm5+jp6vLz9PX29/j5+v/bAEMAAgICAgICAwICAwUDAwMFBgUFBQUGCAYGBgYGCAoICAgICAgKCgoKCgoKCgwMDAwMDA4ODg4ODw8PDw8PDw8PD//bAEMBAgICBAQEBwQEBxALCQsQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEP/dAAQAAf/aAAwDAQACEQMRAD8A+L6KKK/lM/38P//Z";

function decodeBase64(source: string): Uint8Array {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const out: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const char of source) {
    if (char === "=") break;
    buffer = (buffer << 6) | alphabet.indexOf(char);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buffer >> bits) & 0xff);
    }
  }
  return Uint8Array.from(out);
}

interface PreparedCase {
  name: string;
  ok: boolean;
  issue?: string;
  type?: string;
  fileName?: string;
  width?: number;
  height?: number;
  size?: number;
  sameBytes?: boolean;
}

async function prepareCase(name: string, source: string, type: string, extension: string) {
  const bytes = decodeBase64(source);
  const file = new File([bytes], `${name}.${extension}`, { type });
  const result = await prepareAvatarImage({ file, size: { width: 4, height: 4 } });
  if (!result.ok) return { name, ok: false, issue: result.issue } satisfies PreparedCase;
  const uploaded = new Uint8Array(await result.avatar.blob.arrayBuffer());
  let sameBytes = uploaded.length === bytes.length;
  for (let i = 0; sameBytes && i < bytes.length; i += 1) sameBytes = uploaded[i] === bytes[i];
  return {
    name,
    ok: true,
    type: result.avatar.type,
    fileName: result.avatar.fileName,
    width: result.avatar.width,
    height: result.avatar.height,
    size: uploaded.length,
    sameBytes,
  } satisfies PreparedCase;
}

function avatarPrepareShowcase() {
  const output = signal("pending");
  void (async () => {
    const cases = [
      await prepareCase("photo", PNG_BASE64, "image/png", "png"),
      await prepareCase("camera", JPEG_BASE64, "image/jpeg", "jpeg"),
    ];
    output.set(JSON.stringify({ done: true, cases }));
  })();
  return (
    <View>
      <Text testID="avatar-prepare-result">{output()}</Text>
    </View>
  );
}

mount(avatarPrepareShowcase);
