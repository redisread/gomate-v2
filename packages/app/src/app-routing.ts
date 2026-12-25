import { createNarrowGestureController } from "./narrow-gesture-controller";
import type { AppRuntime } from "./runtime";
import type { PlatformOs } from "./platform";
import type { Route, RouteInput } from "./routes";
import { DEFAULT_ROUTE, normalizeRoute, parseRoute, routeToPath } from "./routes";
import type { TabKey } from "./screens/tabs";
import type { Accessor, SignalBox } from "./screens/access";
import type { NavigationStore } from "./stores/navigation";
import type { TripsStore } from "./stores/trips";

export interface AppRoutingOptions {
  route: SignalBox<Route>;
  navigation: NavigationStore;
  runtime: AppRuntime | null;
  platform: PlatformOs;
  narrow: Accessor<boolean>;
  mobileGuest: Accessor<boolean>;
  session: Accessor<{ id: string } | null>;
  currentCityId: () => string | null;
  isGuestHome: Accessor<boolean>;
  placesDesktop: Accessor<boolean>;
  placesSearchPending: () => boolean;
  placesSearchInput: Accessor<string>;
  trips: TripsStore;
  dragX: Parameters<typeof createNarrowGestureController>[0]["dragX"];
  onRouteTransition: (next: Route, previous: Route) => void;
  onEnterRoute: (next: Route, previous?: Route) => void;
  onPlaceSelection: (id: string) => void;
  onActivitySelection: (id: string) => void;
  overlayOpen: Accessor<boolean>;
}

export function createAppRoutingCoordinator(options: AppRoutingOptions) {
  const {
    route,
    navigation,
    runtime,
    platform,
    narrow,
    mobileGuest,
    session,
    currentCityId,
    isGuestHome,
    placesDesktop,
    placesSearchPending,
    placesSearchInput,
    trips,
    dragX,
    onRouteTransition,
    onEnterRoute,
  } = options;

  function loginDestination(nextPath: string): Route {
    const target = parseRoute(nextPath);
    if (
      target === null ||
      target.name === "login" ||
      target.name === "verify_email" ||
      target.name === "reset_password"
    ) {
      return DEFAULT_ROUTE;
    }
    return target;
  }

  function loginBackTarget(nextPath: string): Route {
    const target = loginDestination(nextPath);
    if (mobileGuest() && isTopLevelRoute(target)) return target;
    if (
      target.name === "trips" ||
      target.name === "messages" ||
      target.name === "me" ||
      target.name === "publish" ||
      target.name === "activity_edit"
    ) {
      return DEFAULT_ROUTE;
    }
    return target;
  }

  function navigate(
    input: RouteInput,
    updateAddress = true,
    routeOptions: { history?: "push" | "replace"; recordBack?: boolean } = {},
  ): void {
    navigation.navigate(input, updateAddress, routeOptions);
  }

  function goBack(fallback: Route): void {
    const target = navigation.goBack(fallback);
    if (target === null) return;
    if (
      target.route.name === "places" &&
      !placesDesktop() &&
      !narrow() &&
      target.placeId !== null
    ) {
      options.onPlaceSelection?.(target.placeId);
    } else if (target.route.name === "discover" && target.activityId !== null) {
      options.onActivitySelection?.(target.activityId);
    }
  }

  function pressTab(key: TabKey): void {
    const cityId = currentCityId();
    let target: Route;
    if (key === "discover") target = { name: "discover", cityId, type: null, tagIds: [] };
    else if (key === "places") {
      if (placesDesktop() && route().name === "places") return;
      target = normalizeRoute({ name: "places", cityId });
    } else target = { name: key };
    if (
      !mobileGuest() &&
      (key === "trips" || key === "messages" || key === "me") &&
      session() === null
    ) {
      navigate({ name: "login", next: routeToPath(target), mode: "sign-in" });
      return;
    }
    if (key === "trips") {
      trips.setWhen("upcoming");
      trips.setRole(null);
    }
    navigate(target);
  }

  function publicPathForLogin(): string {
    const cur = route();
    if (mobileGuest() && cur.name === "places" && placesSearchPending()) {
      return routeToPath({ ...cur, q: placesSearchInput() });
    }
    if (mobileGuest() && isTopLevelRoute(cur)) return routeToPath(cur);
    if (isGuestHome() && cur.name === "discover") {
      return routeToPath({ name: "discover", cityId: cur.cityId, type: null, tagIds: [] });
    }
    if (
      cur.name === "trips" ||
      cur.name === "messages" ||
      cur.name === "me" ||
      cur.name === "publish" ||
      cur.name === "activity_edit" ||
      cur.name === "conversation" ||
      cur.name === "notices" ||
      cur.name === "notice" ||
      cur.name === "ask_host" ||
      cur.name === "login" ||
      cur.name === "verify_email" ||
      cur.name === "reset_password" ||
      cur.name === "about"
    ) {
      return "/";
    }
    return routeToPath(cur);
  }

  function narrowGesturesAllowed(): boolean {
    if (!narrow()) return false;
    if (runtime === null)
      return platform === "web" && session() === null && isTopLevelRoute(route());
    return platform === "ios" || platform === "android";
  }

  function narrowGestureBackAction(cur: Route): (() => void) | null {
    if (cur.name === "activity")
      return () => goBack({ name: "discover", cityId: currentCityId(), type: null, tagIds: [] });
    if (cur.name === "place")
      return () =>
        goBack({
          name: "places",
          cityId: currentCityId(),
          q: "",
          type: null,
          tagIds: [],
          hasOpen: false,
          placeId: null,
        });
    if (cur.name === "conversation" || cur.name === "notices")
      return () => goBack({ name: "messages" });
    if (cur.name === "notice") return () => goBack({ name: "notices" });
    if (cur.name === "appearance") return () => goBack({ name: "me" });
    if (cur.name === "ask_host") return () => goBack({ name: "activity", id: cur.activityId });
    if (cur.name === "login") return () => navigate(loginBackTarget(cur.next));
    return null;
  }

  const narrowGestureController = createNarrowGestureController({
    route,
    dragX,
    gesturesAllowed: narrowGesturesAllowed,
    overlayOpen: options.overlayOpen,
    backAction: narrowGestureBackAction,
    pressTab,
  });

  return {
    loginDestination,
    loginBackTarget,
    navigate,
    goBack,
    pressTab,
    publicPathForLogin,
    narrowSwipeHandlers: narrowGestureController.handlers,
    applyRouteTransition: onRouteTransition,
    enterRoute: onEnterRoute,
  };
}

function isTopLevelRoute(route: Route): boolean {
  return ["discover", "places", "trips", "messages", "me"].includes(route.name);
}
