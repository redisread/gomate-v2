import { signal } from "nsh";
import type { PosterDialogState } from "../poster/poster-dialog";
import {
  DEFAULT_ROUTE,
  normalizeRoute,
  routeToPath,
  type Route,
  type RouteInput,
} from "../navigation/routes";

/** Maximum entries kept in the in-app back stack. */
export const BACK_STACK_LIMIT = 30;

export type NavigationHistory = "push" | "replace";

export type NavigationBackEntry = {
  route: Route;
  activityId: string | null;
  placeId: string | null;
};

export type NavigationBackContext = Pick<NavigationBackEntry, "activityId" | "placeId">;

export type NavigationUrlWriter = (path: string, history: NavigationHistory) => void;

export interface NavigationStoreOptions {
  initialRoute?: RouteInput;
  /** Supplies the selected detail identities when a route is put on the back stack. */
  getBackContext?: () => NavigationBackContext;
  /** Allows a host to reject routes that it does not render. */
  canNavigate?: (route: Route) => boolean;
  /** Runs after the store commits a route so the host can load the new surface. */
  onNavigate?: (next: Route, previous: Route) => void;
  /** Kept outside the store so web, native and tests can provide their own URL adapter. */
  writeUrl?: NavigationUrlWriter;
  normalize?: (route: RouteInput) => Route;
  pathForRoute?: (route: Route) => string;
}

function isTopLevelRoute(route: Route): boolean {
  return (
    route.name === "discover" ||
    route.name === "places" ||
    route.name === "trips" ||
    route.name === "messages" ||
    route.name === "me"
  );
}

function isIdentityRoute(route: Route): boolean {
  return route.name === "login" || route.name === "verify_email" || route.name === "reset_password";
}

export type NavigationStore = ReturnType<typeof createNavigationStore>;

export function createNavigationStore(options: NavigationStoreOptions = {}) {
  const normalize = options.normalize ?? normalizeRoute;
  const pathForRoute = options.pathForRoute ?? routeToPath;
  const route = signal<Route>(normalize(options.initialRoute ?? DEFAULT_ROUTE));
  const backStack = signal<NavigationBackEntry[]>([]);

  // Share dialogs and poster preview are transient shell state. Navigation
  // closes them together so a route transition cannot leave an old overlay open.
  const shareOpen = signal(false);
  const shareError = signal<string | null>(null);
  const placeShareOpen = signal(false);
  const placeShareError = signal<string | null>(null);
  const posterOpen = signal(false);
  const posterState = signal<PosterDialogState>({ kind: "loading" });
  const posterStatus = signal<string | null>(null);
  let posterGeneration = 0;

  function writeUrl(path: string, history: NavigationHistory): void {
    try {
      options.writeUrl?.(path, history);
    } catch {
      // Some hosts have no address bar. The route remains authoritative.
    }
  }

  function closePoster(): void {
    posterGeneration += 1;
    posterOpen.set(false);
    posterStatus.set(null);
  }

  function closeTransientModals(): void {
    shareOpen.set(false);
    shareError.set(null);
    placeShareOpen.set(false);
    placeShareError.set(null);
    closePoster();
  }

  function openShare(): void {
    shareError.set(null);
    shareOpen.set(true);
  }

  function openPlaceShare(): void {
    placeShareError.set(null);
    placeShareOpen.set(true);
  }

  function beginPoster(): number {
    posterGeneration += 1;
    posterOpen.set(true);
    posterState.set({ kind: "loading" });
    posterStatus.set(null);
    return posterGeneration;
  }

  function isCurrentPosterGeneration(generation: number): boolean {
    return generation === posterGeneration;
  }

  function setPosterState(generation: number, state: PosterDialogState): boolean {
    if (!isCurrentPosterGeneration(generation)) return false;
    posterState.set(state);
    return true;
  }

  function setPosterStatus(generation: number, status: string | null): boolean {
    if (!isCurrentPosterGeneration(generation)) return false;
    posterStatus.set(status);
    return true;
  }

  function navigate(
    input: RouteInput,
    updateAddress = true,
    routeOptions: { history?: NavigationHistory; recordBack?: boolean } = {},
  ): boolean {
    const next = normalize(input);
    if (options.canNavigate?.(next) === false) return false;

    const previous = route();
    const nextPath = pathForRoute(next);
    const previousPath = pathForRoute(previous);
    if (routeOptions.recordBack !== false) {
      if (!updateAddress || isTopLevelRoute(next) || isIdentityRoute(next)) {
        backStack.set([]);
      } else if (previousPath !== nextPath && !isIdentityRoute(previous)) {
        const stack = backStack();
        const loopAt = stack.findIndex((entry) => pathForRoute(entry.route) === nextPath);
        if (loopAt >= 0) {
          backStack.set(stack.slice(0, loopAt));
        } else {
          const context = options.getBackContext?.() ?? { activityId: null, placeId: null };
          const entry: NavigationBackEntry = { route: previous, ...context };
          backStack.set([...stack, entry].slice(-BACK_STACK_LIMIT));
        }
      }
    }

    route.set(next);
    closeTransientModals();
    if (updateAddress) writeUrl(nextPath, routeOptions.history ?? "push");
    options.onNavigate?.(next, previous);
    return true;
  }

  function goBack(fallback: RouteInput): NavigationBackEntry | null {
    const currentPath = pathForRoute(route());
    const stack = backStack();
    let index = stack.length - 1;
    while (index >= 0 && pathForRoute(stack[index].route) === currentPath) index--;
    if (index < 0) {
      backStack.set([]);
      navigate(fallback, true, { history: "replace", recordBack: false });
      return null;
    }

    const target = stack[index];
    backStack.set(stack.slice(0, index));
    navigate(target.route, true, { history: "replace", recordBack: false });
    return target;
  }

  return {
    route,
    backStack,
    shareOpen,
    shareError,
    placeShareOpen,
    placeShareError,
    posterOpen,
    posterState,
    posterStatus,
    navigate,
    goBack,
    openShare,
    openPlaceShare,
    beginPoster,
    closePoster,
    isCurrentPosterGeneration,
    setPosterState,
    setPosterStatus,
    closeTransientModals,
  };
}
