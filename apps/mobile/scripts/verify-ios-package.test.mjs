// Node test runner checks for the mobile app icon config and iOS bundle
// assertions. Run with `node --test scripts/verify-ios-package.test.mjs` from
// apps/mobile.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { parseXmlPlist, verifyAppIconConfig, verifyIosAppBundle } from "./verify-ios-package.mjs";

const scriptsDir = dirname(fileURLToPath(import.meta.url));
const mobileDir = resolve(scriptsDir, "..");
const webIconPath = resolve(mobileDir, "..", "web", "icon.png");

function pngHeader(width, height, colorType = 2) {
  const bytes = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes, 0);
  bytes.writeUInt32BE(13, 8);
  bytes.write("IHDR", 12, "ascii");
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  bytes[24] = 8;
  bytes[25] = colorType;
  return bytes;
}

function infoPlist({ icons = true, iconName = "AppIcon", iconFiles = ["AppIcon60x60"] } = {}) {
  const primary = () => `<dict>
			<key>CFBundleIconFiles</key>
			<array>
${iconFiles.map((file) => `\t\t\t\t<string>${file}</string>`).join("\n")}
			</array>
			<key>CFBundleIconName</key>
			<string>${iconName}</string>
		</dict>`;
  const iconsBlock = icons
    ? `<key>CFBundleIcons</key>
	<dict>
		<key>CFBundlePrimaryIcon</key>
		${primary()}
	</dict>`
    : "";
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>CFBundleIdentifier</key>
	<string>com.gomate.mobile</string>
	<key>CFBundleIcons~ipad</key>
	<dict/>
	${iconsBlock}
</dict>
</plist>
`;
}

function makeBundle(options = {}) {
  const dir = mkdtempSync(join(tmpdir(), "gomate-ios-bundle-"));
  const app = join(dir, "GoMate.app");
  mkdirSync(join(app, "nsh"), { recursive: true });
  writeFileSync(join(app, "Info.plist"), infoPlist(options));
  writeFileSync(join(app, "AppIcon60x60@2x.png"), pngHeader(120, 120, 6));
  writeFileSync(join(app, "AppIcon76x76@2x~ipad.png"), pngHeader(152, 152, 6));
  if (options.assets !== false) writeFileSync(join(app, "Assets.car"), Buffer.alloc(64, 1));
  return { dir, app };
}

test("apps/mobile/nsh.json icon is the 1024 opaque brand icon shared with apps/web", () => {
  const config = JSON.parse(readFileSync(join(mobileDir, "nsh.json"), "utf8"));
  assert.equal(config.icon, "icon.png");
  assert.deepEqual(verifyAppIconConfig(mobileDir), { icon: "icon.png" });
  assert.deepEqual(
    readFileSync(join(mobileDir, "icon.png")),
    readFileSync(webIconPath),
    "apps/mobile/icon.png stays identical to apps/web/icon.png",
  );
});

test("verifyAppIconConfig rejects a missing, non-square or transparent icon", () => {
  const dir = mkdtempSync(join(tmpdir(), "gomate-mobile-icon-"));
  try {
    const writeConfig = (config) => writeFileSync(join(dir, "nsh.json"), JSON.stringify(config));

    writeConfig({ name: "GoMate" });
    assert.throws(() => verifyAppIconConfig(dir), /nsh\.json has no "icon"/);

    writeConfig({ name: "GoMate", icon: "missing.png" });
    assert.throws(() => verifyAppIconConfig(dir), /icon missing\.png does not exist/);

    writeConfig({ name: "GoMate", icon: "icon.png" });
    writeFileSync(join(dir, "icon.png"), pngHeader(512, 512));
    assert.throws(() => verifyAppIconConfig(dir), /must be 1024x1024, got 512x512/);

    writeFileSync(join(dir, "icon.png"), pngHeader(1024, 1024, 6));
    assert.throws(() => verifyAppIconConfig(dir), /colour type 2.*got 6/);

    writeFileSync(join(dir, "icon.png"), Buffer.from("not a png"));
    assert.throws(() => verifyAppIconConfig(dir), /not a PNG file/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("parseXmlPlist reads nested dicts, arrays and scalar values", () => {
  const plist = parseXmlPlist(infoPlist());
  assert.equal(plist.CFBundleIdentifier, "com.gomate.mobile");
  assert.deepEqual(plist["CFBundleIcons~ipad"], {});
  assert.deepEqual(plist.CFBundleIcons.CFBundlePrimaryIcon, {
    CFBundleIconFiles: ["AppIcon60x60"],
    CFBundleIconName: "AppIcon",
  });
});

test("verifyIosAppBundle accepts a bundle with AppIcon resources and CFBundleIcons", () => {
  const { dir, app } = makeBundle();
  try {
    const summary = verifyIosAppBundle(app);
    assert.deepEqual(summary.iconPngs, ["AppIcon60x60@2x.png", "AppIcon76x76@2x~ipad.png"]);
    assert.equal(summary.iconName, "AppIcon");
    assert.equal(summary.assetsBytes, 64);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("verifyIosAppBundle rejects bundles without icons or CFBundleIcons", () => {
  const missingIcons = makeBundle({ icons: false });
  try {
    const app = join(missingIcons.dir, "GoMate.app");
    rmSync(join(app, "AppIcon60x60@2x.png"));
    rmSync(join(app, "AppIcon76x76@2x~ipad.png"));
    assert.throws(() => verifyIosAppBundle(app), /no AppIcon\*\.png in app bundle/);
  } finally {
    rmSync(missingIcons.dir, { recursive: true, force: true });
  }

  const missingAssets = makeBundle({ assets: false });
  try {
    assert.throws(
      () => verifyIosAppBundle(join(missingAssets.dir, "GoMate.app")),
      /missing Assets\.car/,
    );
  } finally {
    rmSync(missingAssets.dir, { recursive: true, force: true });
  }

  // What NSH produced before `nsh.json` had an `icon`: no CFBundleIcons.
  const noPlistIcons = makeBundle({ icons: false });
  try {
    const app = join(noPlistIcons.dir, "GoMate.app");
    assert.throws(() => verifyIosAppBundle(app), /missing CFBundleIcons\/CFBundlePrimaryIcon/);
  } finally {
    rmSync(noPlistIcons.dir, { recursive: true, force: true });
  }

  const wrongName = makeBundle({ iconName: "OtherIcon" });
  try {
    const app = join(wrongName.dir, "GoMate.app");
    assert.throws(() => verifyIosAppBundle(app), /CFBundleIconName must be AppIcon/);
  } finally {
    rmSync(wrongName.dir, { recursive: true, force: true });
  }

  const missingPng = makeBundle({ iconFiles: ["AppIcon60x60", "AppIcon76x76"] });
  try {
    const app = join(missingPng.dir, "GoMate.app");
    rmSync(join(app, "AppIcon76x76@2x~ipad.png"));
    assert.throws(
      () => verifyIosAppBundle(app),
      /CFBundleIconFiles references AppIcon76x76 but no matching PNG is bundled/,
    );
  } finally {
    rmSync(missingPng.dir, { recursive: true, force: true });
  }
});
