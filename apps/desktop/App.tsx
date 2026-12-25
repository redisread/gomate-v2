import { Clipboard, mount, platform } from "nsh";
import { revealPath, Window } from "nsh/desktop";
import * as fs from "fs/promises";
import process from "process";
import { LocalDb, SecureStore } from "gomate-native";
import { Share } from "nsh-extra";
import { GoMateNativeApp, registerNativePosterExportHost } from "@gomate/app/native";

// The host wires the self-built keychain nshm; the shared flow owns tokens
// and renders the in-app login page.
const secureStore = {
  get: (key: string) => SecureStore.get(key),
  set: (key: string, value: string) => SecureStore.set(key, value),
  delete: (key: string) => SecureStore.delete(key),
};

// Share poster export (#64): file save + Finder / Explorer reveal on macOS
// and Windows, Share sheet and clipboard where the platform supports them.
const clipboardWriteImage =
  typeof Clipboard.writeImage === "function"
    ? (src: string) => Clipboard.writeImage(src)
    : undefined;
const posterExport = registerNativePosterExportHost({
  platformOs: platform.os,
  dataDir: process.dataDir,
  mkdir: fs.mkdir,
  writeFile: fs.writeFile,
  share: (content) => Share.show(content),
  clipboardWriteImage,
  revealPath: (path) => revealPath(path),
});

mount(() => (
  <Window id="main">
    <GoMateNativeApp
      secureStore={secureStore}
      localDb={LocalDb}
      dataDir={process.dataDir}
      posterExport={posterExport}
    />
  </Window>
));
