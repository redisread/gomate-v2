import { colorScheme, computed, reduceMotion, signal } from "nsh";
import {
  appearanceTimerDelay,
  loadStoredAppearance,
  normalizeAppearance,
  persistCachedAppearance,
  readCachedAppearance,
  resolveAppearance,
  resolveColorScheme,
  sameAppearance,
  type AppearanceMode,
  type AppearancePreference,
  type AppearanceThemeId,
} from "../appearance/appearance";
import type { PreferenceStorage } from "../core/preferences";
import type { FestiveDecoration } from "../appearance/appearance-campaigns";
import type { StateSignal } from "../local/local-lifecycle";

export interface AppearanceStoreOptions {
  storage?: PreferenceStorage | null;
  now?: () => number;
  session: StateSignal<{ id: string } | null>;
  errorText: (error: unknown) => string;
  patchMe: (input: { appearance: AppearancePreference }) => Promise<unknown>;
  getAppearance: (profile: unknown) => AppearancePreference | null;
  syncAppearance?: (
    userId: string,
    options: {
      currentUserId: () => string | null;
      getProfile: () => Promise<unknown>;
      getAppearance: (profile: unknown) => AppearancePreference | null;
    },
  ) => Promise<void>;
  getProfile?: () => Promise<unknown>;
}

export type AppearanceStore = ReturnType<typeof createAppearanceStore>;

export function createAppearanceStore(options: AppearanceStoreOptions) {
  const now = options.now ?? (() => Date.now());
  const appearancePref = signal<AppearancePreference>(readCachedAppearance(options.storage));
  const appearanceNow = signal(now());
  const appearanceSyncError = signal<string | null>(null);
  let appearancePatchSeq = 0;
  let localTouched = false;
  let accountSeen = false;

  void loadStoredAppearance().then((cached) => {
    if (cached === null || localTouched || accountSeen) return;
    if (!sameAppearance(appearancePref(), cached)) appearancePref.set(cached);
  });

  const appearanceResolved = computed(
    () =>
      resolveAppearance({
        now: appearanceNow(),
        preference: appearancePref(),
        reduceMotion: reduceMotion(),
      }),
    {
      equals: (previous, next) =>
        previous.themeId === next.themeId &&
        previous.mode === next.mode &&
        previous.campaign?.id === next.campaign?.id &&
        previous.showSnow === next.showSnow &&
        previous.decorations.length === next.decorations.length &&
        previous.decorations.every((decoration, index) => decoration === next.decorations[index]),
    },
  );

  const hasDecoration = (decoration: FestiveDecoration): boolean =>
    appearanceResolved().decorations.includes(decoration);
  const effectiveScheme = (): "light" | "dark" =>
    resolveColorScheme(appearancePref().mode, colorScheme());

  function adoptServerAppearance(profile: unknown): void {
    const next = options.getAppearance(profile);
    if (next === null) return;
    accountSeen = true;
    if (!sameAppearance(appearancePref(), next)) appearancePref.set(next);
    persistCachedAppearance(next, options.storage);
  }

  function setPatch(patch: Partial<AppearancePreference>): void {
    const current = appearancePref();
    const next = normalizeAppearance({ ...current, ...patch });
    if (sameAppearance(current, next)) return;
    localTouched = true;
    appearancePref.set(next);
    persistCachedAppearance(next, options.storage);
    appearanceSyncError.set(null);
    const userId = options.session()?.id ?? null;
    if (userId === null) return;
    const seq = ++appearancePatchSeq;
    void options
      .patchMe({ appearance: next })
      .then((profile) => {
        if (seq !== appearancePatchSeq || options.session()?.id !== userId) return;
        const adopted = options.getAppearance(profile) ?? next;
        accountSeen = true;
        if (!sameAppearance(appearancePref(), adopted)) appearancePref.set(adopted);
        persistCachedAppearance(adopted, options.storage);
        appearanceSyncError.set(null);
      })
      .catch((error) => {
        if (seq === appearancePatchSeq && options.session()?.id === userId) {
          appearanceSyncError.set(options.errorText(error));
        }
      });
  }

  function setFestiveDecorations(enabled: boolean): void {
    setPatch({ festive_decorations: enabled });
  }
  function setThemePreference(theme: AppearanceThemeId): void {
    setPatch({ theme });
  }
  function setModePreference(mode: AppearanceMode): void {
    setPatch({ mode });
  }

  async function syncAccountAppearance(userId: string): Promise<void> {
    if (!options.syncAppearance || !options.getProfile) return;
    if (accountSeen || localTouched) return;
    await options.syncAppearance(userId, {
      currentUserId: () => options.session()?.id ?? null,
      getProfile: options.getProfile,
      getAppearance: options.getAppearance,
    });
  }

  function tick(): void {
    appearanceNow.set(now());
  }

  return {
    appearancePref,
    appearanceNow,
    appearanceSyncError,
    appearanceResolved,
    hasDecoration,
    effectiveScheme,
    adoptServerAppearance,
    syncAccountAppearance,
    setFestiveDecorations,
    setThemePreference,
    setModePreference,
    tick,
    appearanceTimerDelay,
  };
}
