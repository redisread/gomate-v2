/**
 * Decision logic for the mobile App narrow-screen gestures (task #50):
 * bottom tab swipes and left-edge back swipes. Kept as pure functions so the
 * latches, thresholds and boundaries can be unit tested without a device.
 */

export type GestureTabKey = "discover" | "places" | "trips" | "messages" | "me";

/** Bottom tabs, left to right. */
export const GESTURE_TAB_ORDER: readonly GestureTabKey[] = [
  "discover",
  "places",
  "trips",
  "messages",
  "me",
];

/** Travel (points) before a direction is latched. */
export const SWIPE_SLOP = 12;
/** Horizontal travel must beat vertical travel by this ratio. */
export const SWIPE_DIRECTION_RATIO = 1.2;
/** A right swipe returns only when it starts within this many points of the left edge. */
export const SWIPE_EDGE_WIDTH = 24;
/** Fraction of the surface width a drag must cover to commit on release. */
export const SWIPE_DISTANCE_RATIO = 0.22;
/** Minimum travel for a quick flick to commit. */
export const SWIPE_FLICK_DISTANCE = 12;
/** Velocity (points per second) of a quick flick that commits. */
export const SWIPE_FLICK_VELOCITY = 500;

export type NarrowSwipeDecision =
  | { status: "undecided" }
  | { status: "rejected" }
  | { status: "tab"; tab: GestureTabKey }
  | { status: "back" };

/**
 * Latches the gesture once the finger moved past the slop: a horizontal drag
 * becomes a tab switch (on a tab root) or an edge back swipe (on a secondary
 * page starting at the left edge); everything else is rejected for the rest
 * of the touch so a vertical scroll is never stolen mid-gesture.
 *
 * `tabIndex` is the current tab root's index in `GESTURE_TAB_ORDER`, or -1
 * when the current page is not a tab root. `canEdgeBack` says whether the
 * current page has a narrow back action.
 */
export function decideNarrowSwipe(input: {
  startX: number;
  dx: number;
  dy: number;
  tabIndex: number;
  canEdgeBack: boolean;
}): NarrowSwipeDecision {
  const absX = Math.abs(input.dx);
  const absY = Math.abs(input.dy);
  if (absX < SWIPE_SLOP && absY < SWIPE_SLOP) return { status: "undecided" };
  if (absX <= absY * SWIPE_DIRECTION_RATIO) return { status: "rejected" };
  if (input.dx > 0 && input.canEdgeBack && input.startX <= SWIPE_EDGE_WIDTH) {
    return { status: "back" };
  }
  if (input.tabIndex >= 0) {
    const next = input.dx < 0 ? input.tabIndex + 1 : input.tabIndex - 1;
    const tab = GESTURE_TAB_ORDER[next];
    if (tab !== undefined) return { status: "tab", tab };
  }
  return { status: "rejected" };
}

/** Whether the drag travelled far enough, or flicked fast enough, to commit. */
export function passesSwipeCommit(input: { dx: number; vx: number; width: number }): boolean {
  const distance = Math.abs(input.dx);
  if (distance >= input.width * SWIPE_DISTANCE_RATIO) return true;
  if (distance < SWIPE_FLICK_DISTANCE || Math.abs(input.vx) < SWIPE_FLICK_VELOCITY) return false;
  if (input.dx === 0) return input.vx !== 0;
  return Math.sign(input.vx) === Math.sign(input.dx);
}

/** The live follow offset while dragging, clamped to one surface width. */
export function swipeDragOffset(dx: number, width: number): number {
  return Math.max(-width, Math.min(width, dx));
}
