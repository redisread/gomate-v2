/**
 * Snowflake and piled-snow styling for the Christmas skin (tasks #80 / #87).
 *
 * Animated snowfall flakes are pure white with no outline, relying on a soft
 * cool shadow so the larger flakes still read on the snow-white ground
 * (`#F5F9FC`) and on dark snowy-night backgrounds. Static snow caps and drifts
 * keep their ice-blue outline and underside. The snow layer only animates
 * translate and opacity.
 */
export const SNOW_FLAKE = "#FFFFFF";
/** Animated flakes have no border; the ice-blue outline is only for static caps. */
export const SNOW_FLAKE_BORDER_WIDTH = 0;
export const SNOW_FLAKE_SHADOW = "0 1px 3px rgba(120, 150, 180, 0.28)";
export const SNOW_MIN_DIAMETER = 6;
export const SNOW_MAX_DIAMETER = 22;

/** Ice-blue outline and underside of static piled snow caps/drifts (task #80). */
export const SNOW_EDGE = "#BBD8EE";
export const SNOW_SHADE = "#DCE9F5";
export const SNOW_BORDER_WIDTH = 1.5;
