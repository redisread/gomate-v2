import { host, Image, mount, signal, Text, View } from "nsh";
import type { ActivityDetail, LocationPublic } from "@gomate/app/core";
import type { PosterArtifact } from "@gomate/app/poster";
import { buildActivityPoster, buildPlacePoster, renderPoster } from "@gomate/app/poster";
import { previewSrcFor, releasePreviewSrc } from "../../../packages/app/src/poster/poster-dialog";

/**
 * Test-only entry: renders one poster model through the real OffscreenCanvas
 * pipeline (`renderPoster`) and shows the PNG at 1:1 so `nsh test --target web`
 * can save it with `app.screenshot()`. Status facts live in an opacity-0 overlay
 * so they never cover the poster in screenshots.
 */

const PREVIEW_ORIGIN = "https://gomate-v2-web-preview.wujiahong2013.workers.dev";
const UUID = "5f0c1e9a-3b7d-4c2e-9a10-8d6f4b2c7e11";

function activity(): ActivityDetail {
  return {
    id: UUID,
    title: "大鹏年末短途游 · 去山海之间收个尾",
    description: "从杨梅坑出发沿海岸线走到鹿嘴山庄，约 6 公里，路上看海、拍照、聊聊天。",
    type: "citywalk",
    tags: [],
    primary_location: {
      id: "loc-dyd",
      name: "大雁顶",
      address: "深圳市大鹏新区南澳街道杨梅坑",
      cover_image: null,
    },
    is_multi_stop: false,
    starts_at: "2026-12-26T08:30:00.000Z",
    ends_at: "2026-12-26T11:00:00.000Z",
    timezone: "Asia/Shanghai",
    capacity: 6,
    going_count: 3,
    spots_left: 3,
    recruitment_open: true,
    lifecycle: "pending_confirmation",
    plan_revision: 1,
    confirmed_at: null,
    cancelled_at: null,
    host: { nickname: "阿晴", avatar_url: null },
    created_at: "2026-12-19T08:00:00.000Z",
    updated_at: "2026-12-19T08:00:00.000Z",
    viewer: null,
  };
}

function place(): LocationPublic {
  return {
    id: UUID,
    region_id: "region-sz",
    name: "南头古城",
    description: "街巷里是城墙遗迹、老屋和小店，适合慢慢走一下午，顺便喝杯咖啡。",
    address: "深圳市南山区南头街道",
    suitable_activity_types: ["citywalk", "food_and_drink"],
    tags: [],
    images: [],
    open_activity_count: 3,
  };
}

/** Browser `btoa` reference over the whole buffer (independent of `bytesToBase64`'s chunking). */
function referenceBase64(bytes: Uint8Array): string {
  let binary = "";
  const step = 0x4000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, Math.min(bytes.length, i + step)));
  }
  return btoa(binary);
}

interface DataUrlCheck {
  ref: boolean;
  strict: boolean;
  pad: boolean;
}

/** Strict round-trip of the artifact data URL's payload back to the exact PNG bytes (#66). */
function dataUrlCheck(dataUrl: string, bytes: Uint8Array): DataUrlCheck {
  const prefix = "data:image/png;base64,";
  if (!dataUrl.startsWith(prefix)) return { ref: false, strict: false, pad: false };
  const payload = dataUrl.slice(prefix.length);
  const eq = payload.indexOf("=");
  const pad = payload.length % 4 === 0 && (eq === -1 || eq >= payload.length - 2);
  let strict = false;
  try {
    const binary = atob(payload);
    strict = binary.length === bytes.length;
    for (let i = 0; strict && i < bytes.length; i += 1) {
      if (binary.charCodeAt(i) !== bytes[i]) strict = false;
    }
  } catch {
    strict = false;
  }
  return { ref: payload === referenceBase64(bytes), strict, pad };
}

function hexSignature(bytes: Uint8Array): string {
  const out: string[] = [];
  for (let i = 0; i < 8 && i < bytes.length; i += 1) {
    out.push(bytes[i]!.toString(16).padStart(2, "0"));
  }
  return out.join("");
}

interface PreviewUrlApi {
  createObjectURL?: (blob: Blob) => string;
  revokeObjectURL?: (url: string) => void;
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function defineUrlMethod(url: PreviewUrlApi, name: keyof PreviewUrlApi, value: unknown): boolean {
  try {
    Object.defineProperty(url, name, { value, configurable: true, writable: true });
    return true;
  } catch {
    try {
      (url as unknown as Record<string, unknown>)[name] = value;
      return true;
    } catch {
      return false;
    }
  }
}

function probeArtifact(bytes: number[]): PosterArtifact {
  return {
    dataUrl: "data:image/png;base64,AAECAw==",
    bytes: Uint8Array.from(bytes),
    fileName: "probe.png",
  };
}

/** Test-only probe of `previewSrcFor` / `releasePreviewSrc` URL handling (#64). */
function previewProbe() {
  const output = signal("pending");
  void (async () => {
    const result: Record<string, unknown> = {};
    const g = globalThis as unknown as { URL?: PreviewUrlApi };
    const url = g.URL;
    result.hasURL = typeof url === "object" && url !== null;
    result.hasCreate = typeof url?.createObjectURL === "function";
    result.hasRevoke = typeof url?.revokeObjectURL === "function";
    if (url === undefined || url === null) {
      output.set(JSON.stringify(result));
      return;
    }
    const originalCreate = url.createObjectURL;
    const originalRevoke = url.revokeObjectURL;
    const restore = () => {
      defineUrlMethod(url, "createObjectURL", originalCreate);
      defineUrlMethod(url, "revokeObjectURL", originalRevoke);
    };
    try {
      let createCalls = 0;
      let lastType = "";
      let lastSize = 0;
      const revoked: string[] = [];
      const assigned =
        defineUrlMethod(url, "createObjectURL", (blob: Blob) => {
          createCalls += 1;
          lastType = blob.type;
          lastSize = blob.size;
          return "blob:gomate-preview-probe";
        }) &&
        defineUrlMethod(url, "revokeObjectURL", (value: string) => {
          revoked.push(value);
        });
      const artifact = probeArtifact([0, 1, 2, 3]);
      const first = previewSrcFor(artifact);
      const second = previewSrcFor(artifact);
      releasePreviewSrc(artifact);
      result.ok = {
        assigned,
        startsBlob: first.startsWith("blob:"),
        cached: first === second,
        createCalls,
        lastType,
        lastSize,
        revoked,
      };
    } catch (error) {
      result.okError = describeError(error);
    } finally {
      restore();
    }
    try {
      let revokeCalls = 0;
      const assigned =
        defineUrlMethod(url, "createObjectURL", () => {
          throw new Error("probe-fail");
        }) &&
        defineUrlMethod(url, "revokeObjectURL", () => {
          revokeCalls += 1;
        });
      const artifact = probeArtifact([9, 8, 7, 6]);
      const source = previewSrcFor(artifact);
      releasePreviewSrc(artifact);
      result.fallback = {
        assigned,
        equalsDataUrl: source === artifact.dataUrl,
        revokeCalls,
      };
    } catch (error) {
      result.fallbackError = describeError(error);
    } finally {
      restore();
    }
    try {
      if (typeof originalCreate === "function") {
        const created: string[] = [];
        const revoked: string[] = [];
        const assigned =
          defineUrlMethod(url, "createObjectURL", (blob: Blob) => {
            const value = originalCreate.call(url, blob);
            created.push(value);
            return value;
          }) &&
          defineUrlMethod(url, "revokeObjectURL", (value: string) => {
            revoked.push(value);
            if (typeof originalRevoke === "function") originalRevoke.call(url, value);
          });
        const artifact = probeArtifact([4, 5, 6, 7]);
        const source = previewSrcFor(artifact);
        releasePreviewSrc(artifact);
        result.real = {
          assigned,
          isBlob: source.startsWith("blob:"),
          created,
          revoked,
          revokeMatches: created.length === 1 && revoked[0] === created[0],
        };
      } else {
        result.real = { skipped: true };
      }
    } catch (error) {
      result.realError = describeError(error);
    } finally {
      restore();
    }
    output.set(JSON.stringify(result));
  })();
  return <Text testID="preview-probe-result">{output()}</Text>;
}

function testEntry() {
  const params = host.params as Record<string, unknown> | undefined;
  if (params?.probe === "preview") return previewProbe();
  const kind = params?.kind === "place" ? "place" : "activity";
  const variant = typeof params?.variant === "string" ? params.variant : "normal";
  const url =
    variant === "toolong"
      ? `${PREVIEW_ORIGIN}/activities/${UUID}?pad=1234567`
      : kind === "place"
        ? `${PREVIEW_ORIGIN}/places/${UUID}`
        : `${PREVIEW_ORIGIN}/activities/${UUID}`;

  let model =
    kind === "place"
      ? buildPlacePoster(place(), {
          cityName: "深圳市",
          nowMs: Date.parse("2026-12-26T00:00:00.000Z"),
          url,
        })
      : buildActivityPoster(activity(), {
          cityName: "深圳市",
          nowMs: Date.parse("2026-12-26T00:00:00.000Z"),
          url,
        });
  if (variant === "long") {
    const longText = "周末一起去南头古城散步看老房子喝咖啡逛小店拍照片聊聊天认识新朋友一起";
    model = {
      ...model,
      title: longText + longText,
      description: longText + longText,
      info: model.info.map((item) =>
        item.kind === "host"
          ? { kind: "host" as const, text: `发起人 ${"昵称很长的发起人".repeat(6)}` }
          : item.optional
            ? {
                ...item,
                text: `地址 · ${"深圳市南山区南头街道某条特别长的巷子里面一栋老房子的详细地址说明".repeat(2)}`,
              }
            : item,
      ),
    };
  }

  const state = signal("loading");
  const code = signal("");
  const message = signal("");
  const signature = signal("");
  const byteLength = signal("");
  const dataUrlLength = signal("");
  const dataUrlRef = signal("");
  const dataUrlStrict = signal("");
  const dataUrlPad = signal("");
  const dimensions = signal("");
  const deterministic = signal("");
  const qrInfo = signal("");
  const urlText = signal("");
  const titleLines = signal("");
  const urlLines = signal("");
  const dataUrl = signal<string | null>(null);
  const displaySrc = signal<string>("");

  void (async () => {
    const first = await renderPoster(model);
    if (!first.ok) {
      code.set(`code:${first.code}`);
      message.set(`message:${first.message}`);
      state.set("state:error");
      return;
    }
    const second = await renderPoster(model);
    deterministic.set(
      `det:${second.ok && second.artifact.dataUrl === first.artifact.dataUrl ? "true" : "false"}`,
    );
    const bytes = first.artifact.bytes;
    signature.set(`sig:${hexSignature(bytes)}`);
    byteLength.set(`bytes:${bytes.length}`);
    dataUrlLength.set(`datalen:${first.artifact.dataUrl.length}`);
    const check = dataUrlCheck(first.artifact.dataUrl, bytes);
    dataUrlRef.set(`dref:${check.ref ? "true" : "false"}`);
    dataUrlStrict.set(`dstrict:${check.strict ? "true" : "false"}`);
    dataUrlPad.set(`dpad:${check.pad ? "true" : "false"}`);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    dimensions.set(`size:${view.getUint32(16)}x${view.getUint32(20)}`);
    qrInfo.set(
      `qr:${first.layout.qr.level}:${first.layout.qr.moduleCount}:${first.layout.qr.box}:${first.layout.qr.drawnSize}:${first.layout.qr.offset}:${first.layout.qr.darkX}:${first.layout.qr.darkY}`,
    );
    urlText.set(`url:${first.layout.model.url}`);
    titleLines.set(`title:${first.layout.titleLines.join("|")}`);
    urlLines.set(`urltext:${first.layout.urlLines.join("|")}`);
    dataUrl.set(first.artifact.dataUrl);
    const blobUrl = URL.createObjectURL(new Blob([bytes], { type: "image/png" }));
    displaySrc.set(blobUrl);
    state.set("state:ready");
  })();

  return (
    <View style={{ width: 1080, height: 1440 }}>
      <View style={{ position: "absolute", left: 0, top: 0, opacity: 0 }}>
        <Text testID="poster-render-state">{state()}</Text>
        <Text testID="poster-render-code">{code()}</Text>
        <Text testID="poster-render-message">{message()}</Text>
        <Text testID="poster-render-signature">{signature()}</Text>
        <Text testID="poster-render-bytes">{byteLength()}</Text>
        <Text testID="poster-render-data-url-length">{dataUrlLength()}</Text>
        <Text testID="poster-render-data-url-ref">{dataUrlRef()}</Text>
        <Text testID="poster-render-data-url-strict">{dataUrlStrict()}</Text>
        <Text testID="poster-render-data-url-padding">{dataUrlPad()}</Text>
        <Text testID="poster-render-dimensions">{dimensions()}</Text>
        <Text testID="poster-render-deterministic">{deterministic()}</Text>
        <Text testID="poster-render-qr">{qrInfo()}</Text>
        <Text testID="poster-render-url">{urlText()}</Text>
        <Text testID="poster-render-title-lines">{titleLines()}</Text>
        <Text testID="poster-render-url-lines">{urlLines()}</Text>
      </View>
      <If when={state() === "state:ready"}>
        <Image
          testID="poster-sheet"
          src={displaySrc()}
          accessibilityLabel={model.title}
          style={{ width: 1080, height: 1440 }}
        />
      </If>
    </View>
  );
}

mount(testEntry);
