/**
 * "Latest request wins" guard shared by the data loaders.
 *
 * Replaces the hand-written `let xSeq = 0; const seq = ++xSeq; ... if (seq !==
 * xSeq) return` pattern: every `run` aborts the previous request through its
 * `AbortSignal` and only the newest call may apply its result. Superseded and
 * cancelled calls (including requests rejected by their own abort) resolve as
 * `{ status: "superseded" }` so callers stay silent and never write state.
 */

export type LatestResult<T> =
  { status: "ok"; value: T } | { status: "error"; error: unknown } | { status: "superseded" };

export interface Latest {
  /** Runs `fn` as the newest request; a newer run aborts the previous one. */
  run<T>(fn: (signal: AbortSignal) => Promise<T>): Promise<LatestResult<T>>;
}

export function createLatest(): Latest {
  let generation = 0;
  let controller: AbortController | null = null;

  return {
    async run<T>(fn: (signal: AbortSignal) => Promise<T>): Promise<LatestResult<T>> {
      const id = ++generation;
      controller?.abort();
      const current = new AbortController();
      controller = current;
      try {
        const value = await fn(current.signal);
        if (id !== generation || current.signal.aborted) return { status: "superseded" };
        return { status: "ok", value };
      } catch (error) {
        if (id !== generation || current.signal.aborted) return { status: "superseded" };
        return { status: "error", error };
      } finally {
        if (id === generation) controller = null;
      }
    },
  };
}
