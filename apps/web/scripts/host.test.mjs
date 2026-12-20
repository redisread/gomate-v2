// Node test runner checks for the web page host (`apps/web/host.js`).
import assert from "node:assert/strict";
import test from "node:test";
import { createHost } from "../host.js";

const CALLBACK = "gomate-auth://auth/callback?code=code-1&state=st-1";

function withLocation(location, fn) {
  const original = Object.getOwnPropertyDescriptor(globalThis, "location");
  Object.defineProperty(globalThis, "location", {
    value: location,
    configurable: true,
    writable: true,
  });
  try {
    return fn();
  } finally {
    if (original) Object.defineProperty(globalThis, "location", original);
    else Reflect.deleteProperty(globalThis, "location");
  }
}

function fakeLocation() {
  let href = "https://gomate.example/consent";
  return {
    get href() {
      return href;
    },
    set href(value) {
      href = value;
    },
  };
}

test("navigate.top assigns the GoMate callback to the top-level location", () => {
  const location = fakeLocation();
  const result = withLocation(location, () => createHost().call("navigate.top", { url: CALLBACK }));
  assert.deepEqual(result, { navigated: true });
  assert.equal(location.href, CALLBACK);
});

test("navigate.top accepts the alternate gomate scheme and cancel callbacks", () => {
  for (const url of [
    `gomate://auth/callback?code=code-1&state=st-1`,
    `gomate-auth://auth/callback?error=access_denied&state=st-1`,
  ]) {
    const location = fakeLocation();
    withLocation(location, () => createHost().call("navigate.top", { url }));
    assert.equal(location.href, url);
  }
});

test("navigate.top rejects foreign or malformed callbacks without navigating", () => {
  for (const url of [
    "https://evil.example/callback?code=code-1&state=st-1",
    "javascript:alert(1)",
    "gomate-auth://evil.example/auth/callback?code=code-1",
    "gomate-auth://auth/other?code=code-1",
    "gomate-auth://user:pass@auth/callback?code=code-1",
    "gomate-auth://auth:443/callback?code=code-1",
    "",
    null,
    42,
    "not a url",
  ]) {
    const location = fakeLocation();
    assert.throws(
      () => withLocation(location, () => createHost().call("navigate.top", { url })),
      /disallowed callback URL/,
    );
    assert.equal(location.href, "https://gomate.example/consent");
  }
});

test("unknown host functions and missing page locations reject", () => {
  assert.throws(
    () => withLocation(fakeLocation(), () => createHost().call("open", { url: CALLBACK })),
    /no host function open/,
  );
  assert.throws(
    () => withLocation(undefined, () => createHost().call("navigate.top", { url: CALLBACK })),
    /top-level navigation is unavailable/,
  );
});
