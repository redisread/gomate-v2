/**
 * Page host for the published web build (`nsh.json` `web.host`).
 *
 * `navigate.top` hands a GoMate callback URL to the top-level page when
 * `openUrl` (`window.open`) is blocked, as in an iOS ASWebAuthenticationSession
 * sheet or a first-time Safari consent page. The system browser then
 * intercepts the custom scheme and returns the callback to the app.
 */

/** Mirrors `isAllowedCallbackUrl` in packages/app/src/oauth.ts. */
export function isAllowedCallbackUrl(url) {
  if (typeof url !== "string" || url.length === 0) return false;
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  const scheme = parsed.protocol.toLowerCase();
  return (
    (scheme === "gomate-auth:" || scheme === "gomate:") &&
    parsed.hostname === "auth" &&
    parsed.pathname === "/callback" &&
    parsed.username === "" &&
    parsed.password === "" &&
    parsed.port === ""
  );
}

export function createHost() {
  return {
    call(name, args) {
      if (name !== "navigate.top") throw new Error(`no host function ${name}`);
      const url = typeof args === "object" && args !== null ? args.url : null;
      if (!isAllowedCallbackUrl(url)) throw new Error("disallowed callback URL");
      const location = globalThis.location;
      if (!location) throw new Error("top-level navigation is unavailable");
      location.href = url;
      return { navigated: true };
    },
  };
}
