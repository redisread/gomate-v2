/**
 * Typed local preference repository shared by Web and native hosts.
 *
 * Every key lives under the `gm:` namespace. Synchronous reads use the host's
 * Web Storage (localStorage/sessionStorage; native hosts install a
 * localStorage shim backed by `nsh/storage` before mounting GoMateApp), and
 * writes to the local area also write through to `nsh/storage` when using the
 * host storage. Storage errors (private mode, quota, blocked access) and
 * corrupt JSON are swallowed so in-memory state keeps working.
 */

import { Storage as NshStorage } from "nsh";

export const PREFERENCE_PREFIX = "gm:";

export type PreferenceArea = "local" | "session";

export interface PreferenceStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export interface PreferenceStorageOptions {
  area?: PreferenceArea;
  /**
   * Explicit storage for tests/tools. `undefined` uses the host storage and
   * writes through to `nsh/storage`; `null` disables storage entirely.
   */
  storage?: PreferenceStorage | null;
  /** Write through to `nsh/storage` for host storage (default true). */
  writeThrough?: boolean;
}

export const PREFERENCE_KEYS = {
  appearance: "gm:appearance",
  cityId: "gm:city-id",
  guestRecentPlaces: "gm:guest-recent-places",
} as const;

/** User-scoped preferences cleared on sign-out; device preferences stay. */
const USER_PREFERENCE_KEYS: readonly string[] = [PREFERENCE_KEYS.cityId];

/** Adds the `gm:` namespace unless the key already carries it. */
export function preferenceKey(key: string): string {
  return key.startsWith(PREFERENCE_PREFIX) ? key : `${PREFERENCE_PREFIX}${key}`;
}

function hostStorage(area: PreferenceArea): PreferenceStorage | null {
  try {
    const scope = globalThis as unknown as Record<string, unknown>;
    const storage = scope[area === "local" ? "localStorage" : "sessionStorage"] as
      | PreferenceStorage
      | undefined;
    if (
      !storage ||
      typeof storage.getItem !== "function" ||
      typeof storage.setItem !== "function"
    ) {
      return null;
    }
    return storage;
  } catch {
    return null;
  }
}

/** Resolves the host Web Storage for an area; null when unavailable. */
export function resolvePreferenceStorage(area: PreferenceArea = "local"): PreferenceStorage | null {
  return hostStorage(area);
}

interface StorageContext {
  storage: PreferenceStorage | null;
  writeThrough: boolean;
}

function storageContext(options: PreferenceStorageOptions): StorageContext {
  if (options.storage !== undefined) {
    return { storage: options.storage, writeThrough: false };
  }
  const area = options.area ?? "local";
  return {
    storage: hostStorage(area),
    writeThrough: options.writeThrough !== false && area === "local",
  };
}

export function getPreference(key: string, options: PreferenceStorageOptions = {}): string | null {
  const { storage } = storageContext(options);
  if (storage === null) return null;
  try {
    const raw = storage.getItem(preferenceKey(key));
    return typeof raw === "string" && raw.length > 0 ? raw : null;
  } catch {
    return null;
  }
}

export function setPreference(
  key: string,
  value: string,
  options: PreferenceStorageOptions = {},
): boolean {
  const { storage, writeThrough } = storageContext(options);
  const name = preferenceKey(key);
  let wrote = false;
  if (storage !== null) {
    try {
      storage.setItem(name, value);
      wrote = true;
    } catch {
      // Storage blocked or full: the caller keeps its in-memory copy.
    }
  }
  if (writeThrough) {
    try {
      wrote = true;
      void NshStorage.setItem(name, value).catch(() => undefined);
    } catch {
      // Device storage unavailable: best effort.
    }
  }
  return wrote;
}

export function removePreference(key: string, options: PreferenceStorageOptions = {}): boolean {
  const { storage, writeThrough } = storageContext(options);
  const name = preferenceKey(key);
  let removed = false;
  if (storage !== null) {
    try {
      if (typeof storage.removeItem === "function") {
        storage.removeItem(name);
      } else {
        storage.setItem(name, "");
      }
      removed = true;
    } catch {
      // Storage blocked: nothing to remove.
    }
  }
  if (writeThrough) {
    try {
      removed = true;
      void NshStorage.removeItem(name).catch(() => undefined);
    } catch {
      // Device storage unavailable: best effort.
    }
  }
  return removed;
}

/** Reads a JSON preference; corrupt JSON or a rejected shape returns null. */
export function getJsonPreference<T>(
  key: string,
  decode: (value: unknown) => T | null,
  options: PreferenceStorageOptions = {},
): T | null {
  const raw = getPreference(key, options);
  if (raw === null) return null;
  try {
    return decode(JSON.parse(raw) as unknown);
  } catch {
    return null;
  }
}

/** Writes a JSON preference; serialization or storage failures return false. */
export function setJsonPreference<T>(
  key: string,
  value: T,
  options: PreferenceStorageOptions = {},
): boolean {
  let serialized: string;
  try {
    serialized = JSON.stringify(value);
  } catch {
    return false;
  }
  if (typeof serialized !== "string") return false;
  return setPreference(key, serialized, options);
}

/** Reads a preference from the persistent device storage (`nsh/storage`). */
export async function loadStoredPreference(key: string): Promise<string | null> {
  try {
    const raw = await NshStorage.getItem(preferenceKey(key));
    return typeof raw === "string" && raw.length > 0 ? raw : null;
  } catch {
    return null;
  }
}

/** Sign-out cleanup: removes user-scoped keys and keeps device preferences. */
export function clearUserPreferences(options: PreferenceStorageOptions = {}): void {
  for (const key of USER_PREFERENCE_KEYS) removePreference(key, options);
}
