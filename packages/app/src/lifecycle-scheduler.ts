export type LifecycleState = string;

export interface LifecycleSchedulerOptions {
  readState: () => LifecycleState;
  readNetworkOnline: () => boolean;
  intervalMs?: number;
  onForeground?: () => void;
  onBackground?: () => void;
  onTick?: () => void;
  onNetworkRecovery?: () => void;
  onNetworkState?: (online: boolean) => void;
  onState?: (state: LifecycleState) => void;
  enabled?: () => boolean;
}

export interface LifecycleScheduler {
  state: () => LifecycleState;
  update(): void;
  dispose(): void;
}

/** Owns foreground/background transitions and the single foreground interval. */
export function createLifecycleScheduler(options: LifecycleSchedulerOptions): LifecycleScheduler {
  let currentState = options.readState();
  let previousState = currentState;
  let previousOnline = options.readNetworkOnline();
  let timer: ReturnType<typeof setInterval> | null = null;
  let disposed = false;

  const clearTimer = (): void => {
    if (timer === null) return;
    clearInterval(timer);
    timer = null;
  };

  const armTimer = (): void => {
    if (timer !== null || options.intervalMs === undefined || options.enabled?.() === false) return;
    timer = setInterval(() => {
      if (!disposed && currentState === "active" && options.enabled?.() !== false)
        options.onTick?.();
    }, options.intervalMs);
    const unref = (timer as unknown as { unref?: () => void }).unref;
    unref?.call(timer);
  };

  return {
    state: () => currentState,
    update(): void {
      if (disposed) return;
      const nextState = options.readState();
      const online = options.readNetworkOnline();
      currentState = nextState;
      options.onState?.(nextState);
      if (nextState === "active" && options.enabled?.() !== false) {
        armTimer();
        if (previousState !== "active") options.onForeground?.();
      } else {
        clearTimer();
        if (previousState === "active") options.onBackground?.();
      }
      if (!previousOnline && online) options.onNetworkRecovery?.();
      options.onNetworkState?.(online);
      previousState = nextState;
      previousOnline = online;
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      clearTimer();
    },
  };
}
