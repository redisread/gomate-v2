import { expect, test } from "nsh/test";
import { narrowPanActivationFor } from "@gomate/app/narrow-gesture-controller";
import {
  decideNarrowSwipe,
  GESTURE_TAB_ORDER,
  passesSwipeCommit,
  SWIPE_DISTANCE_RATIO,
  SWIPE_EDGE_WIDTH,
  SWIPE_FLICK_VELOCITY,
  swipeDragOffset,
} from "@gomate/app/narrow-gestures";

test("native pan activation uses the device platform version", () => {
  expect(
    narrowPanActivationFor({
      platformVersion: "17.0",
      gesturesAllowed: true,
      overlayOpen: false,
      tabIndex: 0,
      canEdgeBack: false,
    }),
  ).toEqual({ activeOffsetX: 12, failOffsetY: 10 });
  expect(
    narrowPanActivationFor({
      platformVersion: "0.0",
      gesturesAllowed: true,
      overlayOpen: false,
      tabIndex: 0,
      canEdgeBack: false,
    }),
  ).toBeUndefined();
  expect(
    narrowPanActivationFor({
      platformVersion: "35",
      gesturesAllowed: true,
      overlayOpen: false,
      tabIndex: -1,
      canEdgeBack: true,
    }),
  ).toEqual({ activeOffsetX: 12, failOffsetY: 10, direction: "right", edge: "left" });
});

test("tab swipe: left moves to the next tab, right to the previous, in 发现→地点→行程→消息→我的 order", () => {
  expect(GESTURE_TAB_ORDER).toEqual(["discover", "places", "trips", "messages", "me"]);
  for (let index = 0; index < GESTURE_TAB_ORDER.length - 1; index++) {
    expect(
      decideNarrowSwipe({ startX: 200, dx: -60, dy: 4, tabIndex: index, canEdgeBack: false }),
    ).toEqual({ status: "tab", tab: GESTURE_TAB_ORDER[index + 1] });
  }
  for (let index = 1; index < GESTURE_TAB_ORDER.length; index++) {
    expect(
      decideNarrowSwipe({ startX: 200, dx: 60, dy: -4, tabIndex: index, canEdgeBack: false }),
    ).toEqual({ status: "tab", tab: GESTURE_TAB_ORDER[index - 1] });
  }
});

test("tab swipe: the ends do not wrap (right on 发现, left on 我的 rejected)", () => {
  expect(
    decideNarrowSwipe({ startX: 200, dx: 80, dy: 0, tabIndex: 0, canEdgeBack: false }),
  ).toEqual({ status: "rejected" });
  expect(
    decideNarrowSwipe({ startX: 200, dx: -80, dy: 0, tabIndex: 4, canEdgeBack: false }),
  ).toEqual({ status: "rejected" });
});

test("edge back: right swipe on a secondary page only from the left edge", () => {
  expect(
    decideNarrowSwipe({ startX: SWIPE_EDGE_WIDTH, dx: 30, dy: 2, tabIndex: -1, canEdgeBack: true }),
  ).toEqual({ status: "back" });
  expect(
    decideNarrowSwipe({
      startX: SWIPE_EDGE_WIDTH + 1,
      dx: 90,
      dy: 0,
      tabIndex: -1,
      canEdgeBack: true,
    }),
  ).toEqual({ status: "rejected" });
  // A leftward drag never goes back; a page with no back action never triggers it.
  expect(decideNarrowSwipe({ startX: 4, dx: -90, dy: 0, tabIndex: -1, canEdgeBack: true })).toEqual(
    { status: "rejected" },
  );
  expect(decideNarrowSwipe({ startX: 4, dx: 90, dy: 0, tabIndex: -1, canEdgeBack: false })).toEqual(
    { status: "rejected" },
  );
});

test("direction latch: below slop stays undecided, vertical or diagonal drags are rejected", () => {
  expect(decideNarrowSwipe({ startX: 100, dx: 4, dy: 3, tabIndex: 0, canEdgeBack: false })).toEqual(
    { status: "undecided" },
  );
  expect(
    decideNarrowSwipe({ startX: 100, dx: 20, dy: 60, tabIndex: 0, canEdgeBack: false }),
  ).toEqual({ status: "rejected" });
  // 30/26 = 1.15 < 1.2: not clearly horizontal.
  expect(
    decideNarrowSwipe({ startX: 100, dx: -30, dy: 26, tabIndex: 0, canEdgeBack: false }),
  ).toEqual({ status: "rejected" });
  // 30/20 = 1.5: horizontal.
  expect(
    decideNarrowSwipe({ startX: 100, dx: -30, dy: 20, tabIndex: 0, canEdgeBack: false }),
  ).toEqual({ status: "tab", tab: "places" });
});

test("commit threshold: 22% of the width or a direction-consistent quick flick", () => {
  const width = 390;
  expect(passesSwipeCommit({ dx: -width * SWIPE_DISTANCE_RATIO, vx: 0, width })).toBe(true);
  expect(passesSwipeCommit({ dx: width * SWIPE_DISTANCE_RATIO - 1, vx: 0, width })).toBe(false);
  expect(passesSwipeCommit({ dx: -40, vx: -SWIPE_FLICK_VELOCITY, width })).toBe(true);
  expect(passesSwipeCommit({ dx: -40, vx: SWIPE_FLICK_VELOCITY, width })).toBe(false);
  expect(passesSwipeCommit({ dx: -5, vx: -2000, width })).toBe(false);
  expect(passesSwipeCommit({ dx: 0, vx: 0, width })).toBe(false);
});

test("drag offset is clamped to one surface width", () => {
  expect(swipeDragOffset(-100, 390)).toBe(-100);
  expect(swipeDragOffset(500, 390)).toBe(390);
  expect(swipeDragOffset(-500, 390)).toBe(-390);
});
