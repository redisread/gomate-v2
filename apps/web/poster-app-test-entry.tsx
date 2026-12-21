import { host, mount } from "nsh";
import { GoMateApp } from "@gomate/app";
import { parseRoute } from "@gomate/app/routes";
import { registerPosterExportHost, type PosterExportHost } from "@gomate/app/poster";

/**
 * Test-only entry: the full app with an optional injected poster export host
 * and a controllable `navigator.share`, so dialog tests can cover capability
 * gating, success/error copy and the place share-sheet branch on any target.
 */
function testEntry() {
  const params = host.params as Record<string, unknown> | undefined;
  const start = typeof params?.start === "string" ? params.start : "/";
  const now = typeof params?.now === "number" ? params.now : undefined;

  const hostMode = typeof params?.posterHost === "string" ? params.posterHost : "none";
  if (hostMode === "saveOnly") {
    const unused = async () => ({ ok: false as const, message: "unused" });
    registerPosterExportHost({
      capabilities: { save: true, share: false, copy: false },
      save: async () => ({ ok: true, message: "已存到相册" }),
      share: unused,
      copy: unused,
    });
  } else if (hostMode === "allOk") {
    const hostImpl: PosterExportHost = {
      save: async () => ({ ok: true, message: "已存到相册" }),
      share: async () => ({ ok: true, message: "已分享海报" }),
      copy: async () => ({ ok: true }),
    };
    registerPosterExportHost(hostImpl);
  } else if (hostMode === "failCopy") {
    const unused = async () => ({ ok: false as const, message: "unused" });
    registerPosterExportHost({
      capabilities: { save: false, share: false, copy: true },
      save: unused,
      share: unused,
      copy: async () => ({ ok: false, message: "剪贴板没有权限" }),
    });
  }

  const shareMode = typeof params?.fakeShare === "string" ? params.fakeShare : "none";
  if (shareMode !== "none") {
    const g = globalThis as unknown as { navigator?: Record<string, unknown> };
    const nav = g.navigator;
    try {
      if (shareMode === "missing") {
        if (nav !== undefined && nav !== null && "share" in nav) {
          Object.defineProperty(nav, "share", { value: undefined, configurable: true });
        }
      } else {
        const share = async (_data: unknown): Promise<void> => {
          if (shareMode === "fail") throw new Error("share rejected");
          if (shareMode === "abort") {
            const error = new Error("cancelled");
            error.name = "AbortError";
            throw error;
          }
        };
        if (nav !== undefined && nav !== null) {
          Object.defineProperty(nav, "share", { value: share, configurable: true });
        } else {
          Object.defineProperty(globalThis, "navigator", {
            value: { share },
            configurable: true,
            writable: true,
          });
        }
      }
    } catch {
      // Leave the platform's navigator as it is.
    }
  }

  return (
    <GoMateApp
      initialRoute={parseRoute(start) ?? undefined}
      now={now === undefined ? undefined : () => now}
    />
  );
}

mount(testEntry);
