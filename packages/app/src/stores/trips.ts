import { signal } from "nsh";
import { type LocalStoreClient, type MyActivitiesFilter } from "../local-store";
import { loadTripsFlow } from "../local/local-lifecycle";
import type { ActivityDetail } from "../core/types";
import { createRequestSequence } from "./sequence";

export interface TripsLoadOptions {
  reset: boolean;
  getClient: () => Promise<LocalStoreClient | null>;
  pageLimit: number;
  isCurrent: () => boolean;
  onUnauthenticated: () => void;
}

export type TripsStoreOptions = Omit<TripsLoadOptions, "reset">;
export type TripsStore = ReturnType<typeof createTripsStore>;

export function createTripsStore() {
  const items = signal<ActivityDetail[]>([]);
  const cursor = signal<string | null>(null);
  const loading = signal(false);
  const loadingMore = signal(false);
  const error = signal<string | null>(null);
  const when = signal<"upcoming" | "past">("upcoming");
  const role = signal<"joined" | "hosted" | null>(null);
  const sequence = createRequestSequence();
  let configured: TripsStoreOptions | null = null;

  async function load(options: TripsLoadOptions): Promise<void> {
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

    const client = await options.getClient();
    if (!sequence.isCurrent(seq) || !options.isCurrent()) return;
    const filter: MyActivitiesFilter = {
      role: role() ?? "all",
      when: when(),
    };
    await loadTripsFlow(client, {
      filter,
      when: when(),
      role: role(),
      reset: options.reset,
      cursor: cursor(),
      pageLimit: options.pageLimit,
      isCurrent: () => sequence.isCurrent(seq) && options.isCurrent(),
      isSeqCurrent: () => sequence.isCurrent(seq),
      items,
      cursorState: cursor,
      loading,
      loadingMore,
      error,
      onUnauthenticated: options.onUnauthenticated,
    });
  }

  function reset(): void {
    sequence.reset();
    items.set([]);
    cursor.set(null);
    loading.set(false);
    loadingMore.set(false);
    error.set(null);
  }

  function configure(options: TripsStoreOptions): void {
    configured = options;
  }

  async function reload(): Promise<void> {
    if (configured !== null) await load({ ...configured, reset: true });
  }

  async function loadMore(): Promise<void> {
    if (configured !== null) await load({ ...configured, reset: false });
  }

  function setWhen(next: "upcoming" | "past"): void {
    if (when() === next) return;
    when.set(next);
    void reload();
  }

  function setRole(next: "joined" | "hosted" | null): void {
    if (role() === next) return;
    role.set(next);
    void reload();
  }

  return {
    items,
    cursor,
    loading,
    loadingMore,
    error,
    when,
    role,
    sequence,
    configure,
    setWhen,
    setRole,
    reload,
    loadMore,
    load,
    reset,
  };
}
