import { createAnimatedValue, signal } from "nsh";
import type { ActivityPublic, Paged } from "../types";
import { createRequestSequence } from "./sequence";

export interface DiscoverLoadOptions {
  reset: boolean;
  fetchPage: (cursor: string | null) => Promise<Paged<ActivityPublic>>;
  isCurrent?: () => boolean;
  errorText?: (error: unknown) => string;
}

export function createDiscoverStore() {
  const items = signal<ActivityPublic[]>([]);
  const cursor = signal<string | null>(null);
  const loading = signal(false);
  const loadingMore = signal(false);
  const error = signal<string | null>(null);
  const selectedActivityId = signal<string | null>(null);
  const tagSheetOpen = signal(false);
  const tagSheetDraft = signal<string[]>([]);
  const typePulse = createAnimatedValue(1);
  const sequence = createRequestSequence();

  async function load(options: DiscoverLoadOptions): Promise<void> {
    const seq = sequence.next();
    if (options.reset) {
      loading.set(true);
      loadingMore.set(false);
      error.set(null);
      items.set([]);
      cursor.set(null);
    } else {
      loadingMore.set(true);
      error.set(null);
    }
    try {
      const page = await options.fetchPage(options.reset ? null : cursor());
      if (!sequence.isCurrent(seq) || options.isCurrent?.() === false) return;
      const existing = options.reset ? [] : items();
      const seen = new Set(existing.map((item) => item.id));
      items.set([...existing, ...page.items.filter((item) => !seen.has(item.id))]);
      cursor.set(page.next_cursor);
    } catch (errorValue) {
      if (sequence.isCurrent(seq)) {
        error.set(
          options.errorText?.(errorValue) ??
            (errorValue instanceof Error ? errorValue.message : "网络异常，请稍后重试"),
        );
      }
    } finally {
      if (sequence.isCurrent(seq)) {
        loading.set(false);
        loadingMore.set(false);
      }
    }
  }

  return {
    items,
    cursor,
    loading,
    loadingMore,
    error,
    selectedActivityId,
    tagSheetOpen,
    tagSheetDraft,
    typePulse,
    sequence,
    load,
  };
}
