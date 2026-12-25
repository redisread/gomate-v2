/**
 * Snowflake and piled-snow styling for the Christmas skin (tasks #80 / #87 / #88).
 *
 * Animated snowfall flakes are pure white six-armed crystals with no outline,
 * relying on a soft cool drop shadow so they still read on the snow-white
 * ground (`#F5F9FC`) and on dark snowy-night backgrounds. Static snow caps and
 * drifts keep their ice-blue outline and underside. The snow layer only
 * animates transform and opacity.
 */
export const SNOW_FLAKE = "#FFFFFF";
/** Animated flakes have no border; the ice-blue outline is only for static caps. */
export const SNOW_FLAKE_BORDER_WIDTH = 0;
/** Soft cool shadow applied as a CSS filter to each crystal silhouette. */
export const SNOW_FLAKE_SHADOW = "drop-shadow(0 1px 3px rgba(120, 150, 180, 0.28))";
export const SNOW_MIN_DIAMETER = 5;
export const SNOW_SMALL_MAX_DIAMETER = 8;
export const SNOW_MEDIUM_MIN_DIAMETER = 10;
export const SNOW_MEDIUM_MAX_DIAMETER = 14;
export const SNOW_LARGE_MIN_DIAMETER = 18;
export const SNOW_MAX_DIAMETER = 24;

/** Ice-blue outline and underside of static piled snow caps/drifts (task #80). */
export const SNOW_EDGE = "#BBD8EE";
export const SNOW_SHADE = "#DCE9F5";
export const SNOW_BORDER_WIDTH = 1.5;
