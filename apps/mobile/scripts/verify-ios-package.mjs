// Verifies the mobile app icon configuration and the packaged iOS bundle:
// `nsh package --target ios|ios-simulator` only emits AppIcon*.png, Assets.car
// and the Info.plist CFBundleIcons entries when `apps/mobile/nsh.json` has an
// `icon`, and a missing icon otherwise ships silently without a home-screen
// icon. Run with `node scripts/verify-ios-package.mjs [--app <GoMate.app>]`
// from apps/mobile, or `--config-only` to check nsh.json and the PNG alone.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const ICON_SIZE = 1024;
export const PRIMARY_ICON_NAME = "AppIcon";

const scriptsDir = dirname(fileURLToPath(import.meta.url));
const mobileDir = resolve(scriptsDir, "..");
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Reads a PNG's IHDR dimensions and colour format from its leading bytes. */
export function readPngHeader(bytes, source = "PNG") {
  if (bytes.length < 26 || !bytes.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error(`${source}: not a PNG file`);
  }
  if (bytes.subarray(12, 16).toString("ascii") !== "IHDR") {
    throw new Error(`${source}: PNG does not start with IHDR`);
  }
  return {
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
    bitDepth: bytes[24],
    colorType: bytes[25],
  };
}

/**
 * iOS app icons are generated from `nsh.json`'s `icon`: it must be present and
 * point at an opaque 1024×1024 PNG (8-bit RGB, no alpha channel).
 */
export function verifyAppIconConfig(appDir) {
  const configPath = join(appDir, "nsh.json");
  const config = JSON.parse(readFileSync(configPath, "utf8"));
  const icon = typeof config.icon === "string" ? config.icon.trim() : "";
  if (!icon) {
    throw new Error(
      `App icon config verification failed for ${configPath}:\n- nsh.json has no "icon"`,
    );
  }
  const iconPath = resolve(appDir, icon);
  if (!existsSync(iconPath)) {
    throw new Error(
      `App icon config verification failed for ${configPath}:\n- icon ${icon} does not exist`,
    );
  }
  const header = readPngHeader(readFileSync(iconPath), icon);
  const problems = [];
  if (header.width !== ICON_SIZE || header.height !== ICON_SIZE) {
    problems.push(`icon must be ${ICON_SIZE}x${ICON_SIZE}, got ${header.width}x${header.height}`);
  }
  if (header.bitDepth !== 8) problems.push(`icon must be 8-bit, got ${header.bitDepth}`);
  if (header.colorType !== 2) {
    problems.push(`icon must be opaque RGB PNG (colour type 2), got ${header.colorType}`);
  }
  if (problems.length > 0) {
    throw new Error(`App icon config verification failed for ${icon}:\n- ${problems.join("\n- ")}`);
  }
  return { icon };
}

function decodeEntities(text) {
  return text
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&");
}

/** Minimal XML property-list parser (dict, array, string, true/false, numbers). */
export function parseXmlPlist(xml) {
  const tokens = xml.match(/<[^>]+>|[^<]+/g) ?? [];
  let pos = 0;
  const skipProlog = () => {
    while (pos < tokens.length) {
      const token = tokens[pos];
      if (/^<[?!]/.test(token) || /^<plist\b/.test(token) || token.trim() === "") pos++;
      else break;
    }
  };
  const readText = (close) => {
    let text = "";
    while (pos < tokens.length && tokens[pos] !== close) text += tokens[pos++];
    if (tokens[pos] !== close) throw new Error(`unterminated plist element, expected ${close}`);
    pos++;
    return decodeEntities(text);
  };
  const parseValue = () => {
    skipProlog();
    const tag = tokens[pos++];
    if (!tag) throw new Error("unexpected end of plist");
    if (/^<(dict|array)\s*\/>$/.test(tag)) return tag.startsWith("<dict") ? {} : [];
    if (tag === "<true/>") return true;
    if (tag === "<false/>") return false;
    if (tag === "<dict>") {
      const out = {};
      while (true) {
        skipProlog();
        if (tokens[pos] === "</dict>") {
          pos++;
          return out;
        }
        if (tokens[pos] !== "<key>") throw new Error(`unexpected plist token: ${tokens[pos]}`);
        pos++;
        const key = readText("</key>");
        out[key] = parseValue();
      }
    }
    if (tag === "<array>") {
      const out = [];
      while (true) {
        skipProlog();
        if (tokens[pos] === "</array>") {
          pos++;
          return out;
        }
        out.push(parseValue());
      }
    }
    const match = /^<([a-z]+)>$/.exec(tag);
    if (!match) throw new Error(`unexpected plist token: ${tag}`);
    const text = readText(`</${match[1]}>`);
    return /^<(integer|real)>$/.test(tag) ? Number(text) : text;
  };
  return parseValue();
}

/** Reads Info.plist as XML; binary plists are converted with `plutil`. */
export function readInfoPlist(plistPath) {
  const bytes = readFileSync(plistPath);
  if (bytes.subarray(0, 6).toString("ascii") === "bplist") {
    const result = spawnSync("plutil", ["-convert", "xml1", "-o", "-", plistPath], {
      encoding: "utf8",
    });
    if (result.status !== 0) {
      throw new Error(`could not convert binary Info.plist ${plistPath}: ${result.stderr}`);
    }
    return parseXmlPlist(result.stdout);
  }
  return parseXmlPlist(bytes.toString("utf8"));
}

function iconFilesExist(iconName, iconPngs) {
  return iconPngs.some((png) => png === `${iconName}.png` || png.startsWith(`${iconName}@`));
}

/**
 * Checks that a packaged GoMate.app will show an icon on the home screen:
 * AppIcon*.png files and a non-empty Assets.car are present, and Info.plist
 * declares CFBundleIcons → CFBundlePrimaryIcon with CFBundleIconName and
 * CFBundleIconFiles pointing at bundled PNGs.
 */
export function verifyIosAppBundle(appPath) {
  if (!existsSync(appPath) || !statSync(appPath).isDirectory()) {
    throw new Error(`${appPath}: app bundle does not exist`);
  }
  const problems = [];
  const entries = readdirSync(appPath).sort();
  const iconPngs = entries.filter((name) => /^AppIcon.*\.png$/.test(name));
  if (iconPngs.length === 0) {
    problems.push("no AppIcon*.png in app bundle");
  }
  for (const png of iconPngs) {
    try {
      readPngHeader(readFileSync(join(appPath, png)), png);
    } catch (error) {
      problems.push(error instanceof Error ? error.message : String(error));
    }
  }

  const assetsPath = join(appPath, "Assets.car");
  let assetsBytes = 0;
  if (!existsSync(assetsPath)) {
    problems.push("missing Assets.car");
  } else {
    assetsBytes = statSync(assetsPath).size;
    if (assetsBytes === 0) problems.push("Assets.car is empty");
  }

  let iconName = "";
  const plistPath = join(appPath, "Info.plist");
  if (!existsSync(plistPath)) {
    problems.push("missing Info.plist");
  } else {
    let plist = null;
    try {
      plist = readInfoPlist(plistPath);
    } catch (error) {
      problems.push(error instanceof Error ? error.message : String(error));
    }
    if (plist) {
      const primary = plist.CFBundleIcons?.CFBundlePrimaryIcon;
      if (!primary || typeof primary !== "object") {
        problems.push("Info.plist missing CFBundleIcons/CFBundlePrimaryIcon");
      } else {
        iconName = typeof primary.CFBundleIconName === "string" ? primary.CFBundleIconName : "";
        if (iconName !== PRIMARY_ICON_NAME) {
          problems.push(
            `CFBundleIconName must be ${PRIMARY_ICON_NAME}, got ${JSON.stringify(primary.CFBundleIconName)}`,
          );
        }
        const files = Array.isArray(primary.CFBundleIconFiles) ? primary.CFBundleIconFiles : [];
        if (files.length === 0) {
          problems.push("CFBundleIconFiles is empty");
        }
        for (const file of files) {
          if (!iconFilesExist(String(file), iconPngs)) {
            problems.push(`CFBundleIconFiles references ${file} but no matching PNG is bundled`);
          }
        }
      }
    }
  }

  if (problems.length > 0) {
    throw new Error(
      `iOS app bundle verification failed for ${appPath}:\n- ${problems.join("\n- ")}`,
    );
  }
  return { appPath, iconPngs, assetsBytes, iconName };
}

function run() {
  const args = process.argv.slice(2);
  let appPath = join(mobileDir, ".nsh", "out", "GoMate.app");
  let configOnly = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--app") {
      const value = args[++i];
      if (!value) throw new Error("--app needs a path");
      appPath = resolve(value);
    } else if (args[i] === "--config-only") {
      configOnly = true;
    } else {
      throw new Error(`unknown argument: ${args[i]}`);
    }
  }

  const config = verifyAppIconConfig(mobileDir);
  if (configOnly) {
    console.log(`✓ apps/mobile/nsh.json icon config OK (${config.icon})`);
    return;
  }
  const summary = verifyIosAppBundle(appPath);
  const shownPath = relative(process.cwd(), appPath) || appPath;
  console.log(
    `✓ ${shownPath} icon bundle OK: ${summary.iconPngs.join(", ")}, Assets.car ${summary.assetsBytes} bytes, CFBundleIconName ${summary.iconName}`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    run();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
