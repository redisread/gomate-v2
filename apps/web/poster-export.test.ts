import { expect, test } from "nsh/test";
import { POSTER_COPY } from "@gomate/app/messages";
import {
  posterCopy,
  posterExportCapabilities,
  posterSave,
  posterShare,
  registerPosterExportHost,
  type PosterActionResult,
  type PosterArtifact,
  type PosterExportCapabilities,
  type PosterExportHost,
} from "@gomate/app/poster";

const artifact: PosterArtifact = {
  dataUrl: "data:image/png;base64,iVBORw0KGgo=",
  bytes: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
  fileName: "gomate-activity-act-1-poster.png",
};

type GlobalBag = Record<string, unknown>;

function setGlobal(name: string, value: unknown): unknown {
  const bag = globalThis as unknown as GlobalBag;
  const had = Object.prototype.hasOwnProperty.call(bag, name);
  const previous = bag[name];
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
  if (value === undefined) {
    delete bag[name];
  } else {
    Object.defineProperty(globalThis, name, {
      value,
      configurable: true,
      writable: true,
      enumerable: descriptor?.enumerable ?? true,
    });
  }
  return { had, previous };
}

function restoreGlobal(name: string, saved: unknown): void {
  const bag = globalThis as unknown as GlobalBag;
  const { had, previous } = saved as { had: boolean; previous: unknown };
  if (had) {
    Object.defineProperty(globalThis, name, {
      value: previous,
      configurable: true,
      writable: true,
      enumerable: true,
    });
  } else {
    delete bag[name];
  }
}

interface Restores {
  restore(): void;
}

function installWebGlobals(
  options: {
    canShare?: boolean;
    /** Per-call results (index by canShare invocation count); overrides `canShare`. */
    canShareSequence?: boolean[];
    withClipboardItem?: boolean;
    withShare?: boolean;
  } = {},
): Restores & {
  clicks: { href: string; download: string; rel: string; display: string; removed: boolean }[];
  appended: unknown[];
  revoked: string[];
  shared: { text: string; files: unknown[] }[];
  canShareCalls: unknown[];
  clipboardWrites: unknown[];
  clipboardItems: Record<string, unknown>[];
} {
  const saves: { name: string; saved: unknown }[] = [];
  const clicks: {
    href: string;
    download: string;
    rel: string;
    display: string;
    removed: boolean;
  }[] = [];
  const appended: unknown[] = [];
  const revoked: string[] = [];
  const shared: { text: string; files: unknown[] }[] = [];
  const canShareCalls: unknown[] = [];
  const clipboardWrites: unknown[] = [];
  const clipboardItems: Record<string, unknown>[] = [];

  const anchorPrototype = {
    href: "",
    download: "",
    rel: "",
    style: { display: "" },
    click() {
      clicks.push({
        href: this.href,
        download: this.download,
        rel: this.rel,
        display: this.style.display,
        removed: false,
      });
    },
    remove() {
      const last = clicks[clicks.length - 1];
      if (last !== undefined) last.removed = true;
    },
  };
  const documentStub = {
    body: {
      appendChild(node: unknown) {
        appended.push(node);
      },
    },
    createElement(tag: string) {
      if (tag !== "a") throw new Error(`unexpected element ${tag}`);
      return Object.create(anchorPrototype);
    },
  };

  class FileStub {
    readonly parts: unknown[];
    readonly name: string;
    readonly type: string;
    constructor(parts: unknown[], name: string, opts?: { type?: string }) {
      this.parts = parts;
      this.name = name;
      this.type = opts?.type ?? "";
    }
  }
  class BlobStub {
    readonly parts: unknown[];
    readonly type: string;
    constructor(parts: unknown[], opts?: { type?: string }) {
      this.parts = parts;
      this.type = opts?.type ?? "";
    }
  }

  const canShareResult = options.canShare ?? true;
  const navigatorStub: Record<string, unknown> = {
    canShare(data: unknown) {
      const index = canShareCalls.length;
      canShareCalls.push(data);
      if (options.canShareSequence !== undefined) {
        return (
          options.canShareSequence[index] ??
          options.canShareSequence[options.canShareSequence.length - 1] ??
          false
        );
      }
      return canShareResult;
    },
    clipboard: {
      write: async (items: unknown[]) => {
        for (const item of items) clipboardWrites.push(item);
      },
    },
  };
  if (options.withShare !== false) {
    navigatorStub.share = async (data: { files: unknown[]; text: string }) => {
      shared.push({ files: data.files, text: data.text });
    };
  }

  const urlStub = {
    createObjectURL: (_blob: unknown) => "blob:gomate-test-1",
    revokeObjectURL: (url: string) => {
      revoked.push(url);
    },
  };
  const immediateTimeout = (fn: () => void) => {
    fn();
    return 0;
  };

  saves.push({ name: "document", saved: setGlobal("document", documentStub) });
  saves.push({ name: "navigator", saved: setGlobal("navigator", navigatorStub) });
  saves.push({ name: "File", saved: setGlobal("File", FileStub) });
  saves.push({ name: "Blob", saved: setGlobal("Blob", BlobStub) });
  saves.push({ name: "URL", saved: setGlobal("URL", urlStub) });
  saves.push({ name: "setTimeout", saved: setGlobal("setTimeout", immediateTimeout) });
  if (options.withClipboardItem !== false) {
    class ClipboardItemStub {
      readonly items: Record<string, unknown>;
      constructor(items: Record<string, unknown>) {
        this.items = items;
        clipboardItems.push(items);
      }
    }
    saves.push({ name: "ClipboardItem", saved: setGlobal("ClipboardItem", ClipboardItemStub) });
  } else {
    saves.push({ name: "ClipboardItem", saved: setGlobal("ClipboardItem", undefined) });
  }

  return {
    restore() {
      // Reverse order so nested installs unwind cleanly.
      for (let i = saves.length - 1; i >= 0; i -= 1) {
        const entry = saves[i]!;
        restoreGlobal(entry.name, entry.saved);
      }
    },
    clicks,
    appended,
    revoked,
    shared,
    canShareCalls,
    clipboardWrites,
    clipboardItems,
  };
}

// NOTE: the Web built-in host tests must run before any test registers a host:
// `registerPosterExportHost` intentionally replaces the built-in host for the
// lifetime of the runtime, so registration tests come last in this file.

// ---- Web built-in host (no registered host) --------------------------------

test("export: Web built-in host probes capabilities live and resets when globals disappear", () => {
  // Headless engine (no document): everything off.
  const bare = posterExportCapabilities();
  expect(bare).toEqual({ save: false, share: false, copy: false });

  const env = installWebGlobals();
  try {
    expect(posterExportCapabilities()).toEqual({ save: true, share: true, copy: true });
  } finally {
    env.restore();
  }
  // Computed live on every call, never cached.
  expect(posterExportCapabilities()).toEqual({ save: false, share: false, copy: false });
});

test("export: Web built-in capabilities follow canShare / ClipboardItem probes", async () => {
  const env = installWebGlobals({ canShare: false, withClipboardItem: false });
  try {
    expect(posterExportCapabilities()).toEqual({ save: true, share: false, copy: false });
    const share = await posterShare(artifact, "text");
    expect(share.ok).toBe(false);
    if (!share.ok) expect(share.message).toBe(POSTER_COPY.unavailable);
    const copy = await posterCopy(artifact);
    expect(copy.ok).toBe(false);
    if (!copy.ok) expect(copy.message).toBe(POSTER_COPY.unavailable);
    expect(env.shared.length).toBe(0);
    expect(env.clipboardWrites.length).toBe(0);
  } finally {
    env.restore();
  }
});

test("export: Web save downloads PNG via blob URL anchor, revokes it, and reports the success message", async () => {
  const env = installWebGlobals();
  try {
    const result = await posterSave(artifact);
    expect(result).toEqual({ ok: true, message: POSTER_COPY.downloaded });
    expect(env.clicks.length).toBe(1);
    expect(env.clicks[0]!.href).toBe("blob:gomate-test-1");
    expect(env.clicks[0]!.download).toBe(artifact.fileName);
    expect(env.clicks[0]!.rel).toBe("noopener");
    expect(env.clicks[0]!.display).toBe("none");
    expect(env.clicks[0]!.removed).toBe(true);
    expect(env.appended.length).toBe(1);
    expect(env.revoked).toEqual(["blob:gomate-test-1"]);
  } finally {
    env.restore();
  }
});

test("export: Web save failure returns saveFailed", async () => {
  const env = installWebGlobals();
  const urlBag = globalThis as unknown as { URL: { createObjectURL: () => string } };
  urlBag.URL.createObjectURL = () => {
    throw new Error("no blob url");
  };
  try {
    const result = await posterSave(artifact);
    expect(result).toEqual({ ok: false, message: POSTER_COPY.saveFailed });
    expect(env.clicks.length).toBe(0);
  } finally {
    env.restore();
  }
});

test("export: Web share sends a PNG File with text; user cancel (AbortError) counts as ok", async () => {
  const env = installWebGlobals();
  try {
    const result = await posterShare(artifact, "周末一起去散步");
    expect(result).toEqual({ ok: true });
    expect(env.shared.length).toBe(1);
    expect(env.shared[0]!.text).toBe("周末一起去散步");
    expect(env.shared[0]!.files.length).toBe(1);
    const file = env.shared[0]!.files[0] as { name: string; type: string };
    expect(file.name).toBe(artifact.fileName);
    expect(file.type).toBe("image/png");
    // One capability probe + one canShare call inside the share action.
    expect(env.canShareCalls.length).toBe(2);

    // User cancels the native share sheet → treat as ok.
    const navBag = globalThis as unknown as { navigator: { share: () => Promise<void> } };
    navBag.navigator.share = async () => {
      const error = new Error("cancelled");
      error.name = "AbortError";
      throw error;
    };
    expect(await posterShare(artifact, "again")).toEqual({ ok: true });

    // Other failures report shareFailed.
    navBag.navigator.share = async () => {
      throw new Error("not allowed");
    };
    expect(await posterShare(artifact, "again")).toEqual({
      ok: false,
      message: POSTER_COPY.shareFailed,
    });
  } finally {
    env.restore();
  }
});

test("export: Web share reports failure when canShare rejects the PNG file at action time", async () => {
  // Probe says share is available, but canShare rejects the actual File.
  // Call 0: capability assertion below; call 1: posterShare's capability
  // probe; call 2: canShare inside the share action.
  const env = installWebGlobals({ canShareSequence: [true, true, false] });
  try {
    expect(posterExportCapabilities().share).toBe(true);
    const navBag = globalThis as unknown as { navigator: { share: () => Promise<void> } };
    let called = false;
    navBag.navigator.share = async () => {
      called = true;
    };
    const result = await posterShare(artifact, "text");
    expect(result).toEqual({ ok: false, message: POSTER_COPY.shareFailed });
    expect(called).toBe(false);
    expect(env.shared.length).toBe(0);
  } finally {
    env.restore();
  }
});

test("export: Web copy writes a PNG ClipboardItem; failures report copyFailed", async () => {
  const env = installWebGlobals();
  try {
    const result = await posterCopy(artifact);
    expect(result).toEqual({ ok: true });
    expect(env.clipboardWrites.length).toBe(1);
    expect(env.clipboardItems.length).toBe(1);
    const item = env.clipboardItems[0]!;
    const blob = item["image/png"] as { type: string; parts: unknown[] };
    expect(blob.type).toBe("image/png");
    expect(blob.parts.length).toBe(1);

    const navBag = globalThis as unknown as {
      navigator: { clipboard: { write: () => Promise<void> } };
    };
    navBag.navigator.clipboard.write = async () => {
      throw new Error("denied");
    };
    expect(await posterCopy(artifact)).toEqual({ ok: false, message: POSTER_COPY.copyFailed });
  } finally {
    env.restore();
  }
});

// ---- Registered host (contract §D + revision from #64) ---------------------

test("export: non-Web runtime without a registered host has no capabilities and actions fail", async () => {
  // No document/navigator globals and no host registered yet.
  expect(posterExportCapabilities()).toEqual({ save: false, share: false, copy: false });
  for (const result of [
    await posterSave(artifact),
    await posterShare(artifact, "text"),
    await posterCopy(artifact),
  ]) {
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toBe(POSTER_COPY.unavailable);
  }
});

test("export: registering a host without capabilities makes all capabilities true (live, as-is)", async () => {
  const calls: string[] = [];
  const host: PosterExportHost = {
    save: async (a) => {
      calls.push(`save:${a.fileName}`);
      return { ok: true, message: "已存到相册" };
    },
    share: async (a, text) => {
      calls.push(`share:${a.fileName}:${text}`);
      return { ok: true };
    },
    copy: async (a) => {
      calls.push(`copy:${a.fileName}`);
      return { ok: false, message: "剪贴板不可用" };
    },
  };
  registerPosterExportHost(host);
  expect(posterExportCapabilities()).toEqual({ save: true, share: true, copy: true });

  const save = await posterSave(artifact);
  expect(save).toEqual({ ok: true, message: "已存到相册" });
  const share = await posterShare(artifact, "长按扫码，一起去");
  expect(share).toEqual({ ok: true });
  const copy = await posterCopy(artifact);
  expect(copy).toEqual({ ok: false, message: "剪贴板不可用" });
  expect(calls).toEqual([
    `save:${artifact.fileName}`,
    `share:${artifact.fileName}:长按扫码，一起去`,
    `copy:${artifact.fileName}`,
  ]);
});

test("export: a registered host's declared capabilities are returned as-is and gate actions", async () => {
  const calls: string[] = [];
  let caps: PosterExportCapabilities = { save: false, share: true, copy: false };
  const host: PosterExportHost = {
    get capabilities() {
      return caps;
    },
    save: async () => {
      calls.push("save");
      return { ok: true };
    },
    share: async () => {
      calls.push("share");
      return { ok: true, message: "已分享" };
    },
    copy: async () => {
      calls.push("copy");
      return { ok: true };
    },
  };
  registerPosterExportHost(host);
  expect(posterExportCapabilities()).toEqual({ save: false, share: true, copy: false });
  const save = await posterSave(artifact);
  expect(save.ok).toBe(false);
  if (!save.ok) expect(save.message).toBe(POSTER_COPY.unavailable);
  expect(await posterShare(artifact, "text")).toEqual({ ok: true, message: "已分享" });
  const copy = await posterCopy(artifact);
  expect(copy.ok).toBe(false);
  expect(calls).toEqual(["share"]);

  // Capabilities are read live from the host on each call.
  caps = { save: true, share: false, copy: true };
  expect(posterExportCapabilities()).toEqual({ save: true, share: false, copy: true });
  expect(await posterSave(artifact)).toEqual({ ok: true });
  expect((await posterShare(artifact, "text")).ok).toBe(false);
  expect(await posterCopy(artifact)).toEqual({ ok: true });
  expect(calls).toEqual(["share", "save", "copy"]);
});

test("export: registered host overrides the Web built-in host even when document exists", async () => {
  const env = installWebGlobals();
  try {
    // Host without explicit capabilities → all true, not the Web probes.
    registerPosterExportHost({
      save: async () => ({ ok: true, message: "native-save" }),
      share: async () => ({ ok: true }),
      copy: async () => ({ ok: true }),
    });
    expect(posterExportCapabilities()).toEqual({ save: true, share: true, copy: true });
    expect(await posterSave(artifact)).toEqual({ ok: true, message: "native-save" });
    expect(env.clicks.length).toBe(0);
    expect(env.revoked.length).toBe(0);

    // Host with explicit false capabilities is not backed by Web built-ins.
    registerPosterExportHost({
      capabilities: { save: false, share: false, copy: false },
      save: async () => ({ ok: true }),
      share: async () => ({ ok: true }),
      copy: async () => ({ ok: true }),
    });
    expect(posterExportCapabilities()).toEqual({ save: false, share: false, copy: false });
    const result = await posterSave(artifact);
    expect(result.ok).toBe(false);
    expect(env.clicks.length).toBe(0);
  } finally {
    env.restore();
  }
});

test("export: registered host throwing or rejecting maps to the action's failure copy", async () => {
  const host: PosterExportHost = {
    save: async () => {
      throw new Error("boom");
    },
    share: async () => {
      throw new Error("boom");
    },
    copy: async () => {
      throw new Error("boom");
    },
  };
  registerPosterExportHost(host);
  expect(await posterSave(artifact)).toEqual({ ok: false, message: POSTER_COPY.saveFailed });
  expect(await posterShare(artifact, "text")).toEqual({
    ok: false,
    message: POSTER_COPY.shareFailed,
  });
  expect(await posterCopy(artifact)).toEqual({ ok: false, message: POSTER_COPY.copyFailed });

  // Explicit failure results pass through untouched.
  const failing: PosterExportHost = {
    save: async (): Promise<PosterActionResult> => ({ ok: false, message: "磁盘已满" }),
    share: async () => ({ ok: false, message: "系统分享不可用" }),
    copy: async () => ({ ok: false, message: "没有相册权限" }),
  };
  registerPosterExportHost(failing);
  expect(await posterSave(artifact)).toEqual({ ok: false, message: "磁盘已满" });
  expect(await posterShare(artifact, "text")).toEqual({ ok: false, message: "系统分享不可用" });
  expect(await posterCopy(artifact)).toEqual({ ok: false, message: "没有相册权限" });
});
