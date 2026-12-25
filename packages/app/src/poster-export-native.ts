/**
 * Native export host for share posters (#64): the platform half of
 * `poster-export.ts`, registered by the mobile and desktop app shells.
 *
 * - iOS / Android save: system photo library through the `gomate-native`
 *   nshm (`PosterAlbum.saveImageToAlbum`); macOS / Windows save: a PNG under
 *   `${dataDir}/exports/`, revealed in Finder / Explorer and reported with
 *   its full path
 * - share: `nsh-extra` Share sheet over a PNG written to `${dataDir}/exports/`
 *   (iOS, Android, macOS; Windows has no share sheet)
 * - copy: `Clipboard.writeImage` on iOS, macOS and Windows; Android stays off
 *   until verified on a device
 *
 * Native modules are passed in by the app shells so this file has no native
 * imports and stays type-checked by the web app as well. Every failure resolves
 * `{ ok: false, message }` with readable Chinese copy; nothing throws.
 */

import type {
  PosterActionResult,
  PosterArtifact,
  PosterExportCapabilities,
  PosterExportHost,
  PosterPlatform,
} from "./poster-export";
import { registerPosterExportHost } from "./poster-export";

const EXPORTS_DIR = "exports";
const MAX_FILE_NAME_LENGTH = 120;
const FALLBACK_FILE_NAME = "gomate-poster.png";
/** `fs.writeFile` in NSH accepts at most 8 MiB. */
const MAX_EXPORT_BYTES = 8 * 1024 * 1024;

function joinPath(dir: string, name: string): string {
  return `${dir}${dir.includes("\\") ? "\\" : "/"}${name}`;
}

export interface NativeShareContent {
  text?: string;
  files: string[];
}

export interface NativeShareResult {
  action: "shared" | "dismissed";
  target?: string | null;
}

export interface NativePosterExportDeps {
  /** `platform.os` from `nsh`: `"ios"`, `"android"`, `"macos"`, `"windows"`, ... */
  platformOs: string;
  /** `process.dataDir`: the app's data directory, absolute; `null` if none. */
  dataDir: string | null;
  mkdir(path: string, options?: { recursive?: boolean } | null): Promise<void>;
  writeFile(path: string, data: Uint8Array): Promise<void>;
  share?(content: NativeShareContent): Promise<NativeShareResult>;
  clipboardWriteImage?(src: string): Promise<void>;
  revealPath?(path: string): Promise<void>;
  saveToAlbum?(dataUrl: string, fileName: string): Promise<void>;
}

function posterPlatformFor(os: string): PosterPlatform {
  switch (os) {
    case "ios":
    case "android":
    case "macos":
    case "windows":
      return os;
    default:
      return "web";
  }
}

function nativePosterCapabilities(
  platform: PosterPlatform,
  clipboardAvailable: boolean,
): PosterExportCapabilities {
  switch (platform) {
    case "ios":
      return { save: true, share: true, copy: clipboardAvailable };
    case "android":
      // Android clipboard image copy stays off until verified on a device.
      return { save: true, share: true, copy: false };
    case "macos":
      return { save: true, share: true, copy: clipboardAvailable };
    case "windows":
      return { save: true, share: false, copy: clipboardAvailable };
    default:
      return { save: false, share: false, copy: false };
  }
}

function sanitizePosterFileName(fileName: string): string {
  const base = typeof fileName === "string" ? (fileName.split(/[\\/]/).pop() ?? "") : "";
  const mapped = base.replace(/[^A-Za-z0-9._-]/g, "-");
  const trimmed = mapped.replace(/^[._-]+|[._-]+$/g, "");
  if (!trimmed) return FALLBACK_FILE_NAME;
  let name = trimmed.toLowerCase().endsWith(".png") ? trimmed : `${trimmed}.png`;
  if (name.length > MAX_FILE_NAME_LENGTH) {
    const stem = name.slice(0, -4);
    const cut = stem.slice(0, MAX_FILE_NAME_LENGTH - 4).replace(/[._-]+$/g, "");
    name = cut ? `${cut}.png` : FALLBACK_FILE_NAME;
  }
  return name;
}

function errorText(error: unknown): string {
  if (error instanceof Error) {
    const code = (error as { code?: unknown }).code;
    return [typeof code === "string" ? code : "", error.message].filter(Boolean).join(" ");
  }
  if (typeof error === "string") return error;
  if (typeof error === "object" && error !== null) {
    const record = error as { code?: unknown; message?: unknown };
    const code = typeof record.code === "string" ? record.code : "";
    const message = typeof record.message === "string" ? record.message : "";
    if (code || message) return [code, message].filter(Boolean).join(" ");
    try {
      return JSON.stringify(error);
    } catch {
      return "";
    }
  }
  return error == null ? "" : String(error);
}

/** NSH errors carry a stable uppercase code (`ERR_ACCESS_DENIED`, ...). */
function errorCode(error: unknown): string {
  if (typeof error === "object" && error !== null) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === "string") return code.toUpperCase();
  }
  return "";
}

function albumSaveErrorMessage(error: unknown, platform: PosterPlatform): string {
  const text = errorText(error).toLowerCase();
  const code = errorCode(error);
  const permissionDenied =
    text.includes("permission-denied") ||
    code === "ERR_ACCESS_DENIED" ||
    text.includes("err_access_denied") ||
    text.includes("not granted");
  if (permissionDenied) {
    return platform === "android"
      ? "没有存储权限，无法保存到相册，请在系统设置中授予存储权限"
      : "没有相册权限，请在系统设置中允许 GoMate 添加照片";
  }
  if (
    text.includes("unsupported-platform") ||
    code === "ERR_FEATURE_UNAVAILABLE_ON_PLATFORM" ||
    text.includes("err_feature_unavailable_on_platform")
  ) {
    return platform === "android"
      ? "当前系统版本不支持保存到相册（需 Android 10 或更高版本）"
      : "当前设备不支持保存到相册";
  }
  if (text.includes("invalid-image")) return "海报图片无效，请重新生成";
  if (text.includes("invalid-filename")) return "海报文件名无效，请重新生成";
  if (text.includes("timeout")) return "等待相册权限超时，请重试";
  return "保存到相册失败，请稍后重试";
}

function shareErrorMessage(error: unknown): string {
  const text = errorText(error).toLowerCase();
  const code = errorCode(error);
  if (
    code === "ERR_ACCESS_DENIED" ||
    text.includes("err_access_denied") ||
    text.includes("not granted") ||
    text.includes("permission")
  ) {
    return "没有分享权限，无法分享海报，请检查系统设置";
  }
  if (
    code === "ERR_FEATURE_UNAVAILABLE_ON_PLATFORM" ||
    text.includes("err_feature_unavailable_on_platform")
  ) {
    return "当前设备不支持系统分享";
  }
  return "分享海报失败，请稍后重试";
}

function copyErrorMessage(error: unknown): string {
  const text = errorText(error).toLowerCase();
  const code = errorCode(error);
  if (
    code === "ERR_ACCESS_DENIED" ||
    text.includes("err_access_denied") ||
    text.includes("not granted") ||
    text.includes("permission")
  ) {
    return "没有剪贴板权限，无法复制图片";
  }
  if (
    code === "ERR_FEATURE_UNAVAILABLE_ON_PLATFORM" ||
    text.includes("err_feature_unavailable_on_platform")
  ) {
    return "当前设备不支持复制图片";
  }
  return "复制图片失败，请稍后重试";
}

function fileErrorMessage(error: unknown, action: "save" | "share"): string {
  const text = errorText(error).toLowerCase();
  const code = errorCode(error);
  if (
    code === "ERR_ACCESS_DENIED" ||
    text.includes("err_access_denied") ||
    text.includes("eacces") ||
    text.includes("permission")
  ) {
    return action === "save"
      ? "没有权限保存海报，请检查系统设置"
      : "没有权限读取海报文件，无法分享";
  }
  if (
    code === "ENOSPC" ||
    text.includes("enospc") ||
    text.includes("no space") ||
    text.includes("quota")
  ) {
    return action === "save" ? "存储空间不足，无法保存海报" : "存储空间不足，无法准备分享文件";
  }
  return action === "save" ? "保存海报失败，请检查存储空间后重试" : "准备分享文件失败，请稍后重试";
}

export function createNativePosterExportHost(deps: NativePosterExportDeps): PosterExportHost {
  const platform = posterPlatformFor(deps.platformOs);
  const clipboardAvailable = typeof deps.clipboardWriteImage === "function";
  const capabilities = nativePosterCapabilities(platform, clipboardAvailable);
  const dataDir = deps.dataDir ? deps.dataDir.replace(/[\\/]+$/, "") : "";
  const exportsDir = dataDir ? joinPath(dataDir, EXPORTS_DIR) : null;

  async function prepareExportFile(
    artifact: PosterArtifact,
    action: "save" | "share",
  ): Promise<{ ok: true; path: string } | { ok: false; message: string }> {
    if (!exportsDir) {
      return {
        ok: false,
        message:
          action === "save"
            ? "无法访问应用存储目录，请稍后重试"
            : "无法访问应用存储目录，暂时无法分享海报",
      };
    }
    if (!artifact || !artifact.bytes || artifact.bytes.length === 0) {
      return { ok: false, message: "海报图片无效，请重新生成" };
    }
    if (artifact.bytes.length > MAX_EXPORT_BYTES) {
      return { ok: false, message: "海报文件过大，无法保存或分享" };
    }
    const path = joinPath(exportsDir, sanitizePosterFileName(artifact.fileName));
    try {
      await deps.mkdir(exportsDir, { recursive: true });
      await deps.writeFile(path, artifact.bytes);
      return { ok: true, path };
    } catch (error) {
      return { ok: false, message: fileErrorMessage(error, action) };
    }
  }

  async function saveToAlbum(artifact: PosterArtifact): Promise<PosterActionResult> {
    if (!deps.saveToAlbum) return { ok: false, message: "当前设备不支持保存到相册" };
    if (typeof artifact?.dataUrl !== "string" || artifact.dataUrl.length === 0) {
      return { ok: false, message: "海报图片无效，请重新生成" };
    }
    try {
      await deps.saveToAlbum(artifact.dataUrl, sanitizePosterFileName(artifact.fileName));
      return { ok: true, message: "已保存到相册" };
    } catch (error) {
      return { ok: false, message: albumSaveErrorMessage(error, platform) };
    }
  }

  async function saveToFile(artifact: PosterArtifact): Promise<PosterActionResult> {
    const prepared = await prepareExportFile(artifact, "save");
    if (!prepared.ok) return prepared;
    // The file is saved even when Finder / Explorer cannot be opened.
    if (deps.revealPath) {
      try {
        await deps.revealPath(prepared.path);
      } catch {
        // Keep the saved file and report its path.
      }
    }
    return { ok: true, message: `已保存到 ${prepared.path}` };
  }

  return {
    capabilities,
    async save(artifact: PosterArtifact): Promise<PosterActionResult> {
      if (!capabilities.save) return { ok: false, message: "当前设备不支持保存海报" };
      if (platform === "ios" || platform === "android") return saveToAlbum(artifact);
      if (platform === "macos" || platform === "windows") return saveToFile(artifact);
      return { ok: false, message: "当前设备不支持保存海报" };
    },
    async share(artifact: PosterArtifact, text: string): Promise<PosterActionResult> {
      if (!capabilities.share || !deps.share) {
        return { ok: false, message: "当前设备不支持系统分享" };
      }
      const prepared = await prepareExportFile(artifact, "share");
      if (!prepared.ok) return prepared;
      try {
        const content: NativeShareContent = { files: [prepared.path] };
        if (typeof text === "string" && text.length > 0) content.text = text;
        // Both "shared" and "dismissed" resolve; closing the sheet is not an error.
        await deps.share(content);
        return { ok: true };
      } catch (error) {
        return { ok: false, message: shareErrorMessage(error) };
      }
    },
    async copy(artifact: PosterArtifact): Promise<PosterActionResult> {
      if (!capabilities.copy || !deps.clipboardWriteImage) {
        return { ok: false, message: "当前设备不支持复制图片" };
      }
      if (typeof artifact?.dataUrl !== "string" || artifact.dataUrl.length === 0) {
        return { ok: false, message: "海报图片无效，请重新生成" };
      }
      try {
        const outcome: unknown = await deps.clipboardWriteImage(artifact.dataUrl);
        if (outcome === "failed") return { ok: false, message: "复制图片失败，请稍后重试" };
        return { ok: true, message: "已复制图片" };
      } catch (error) {
        return { ok: false, message: copyErrorMessage(error) };
      }
    },
  };
}

/** Registers the native poster export host with `poster-export.ts` (once per app start). */
export function registerNativePosterExportHost(deps: NativePosterExportDeps): PosterExportHost {
  const host = createNativePosterExportHost(deps);
  registerPosterExportHost(host);
  return host;
}
