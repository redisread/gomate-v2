/**
 * Christmas festive decorations (task #58): a non-blocking snowfall layer,
 * a Santa hat for logos/avatars, a Christmas tree for pages/empty states and
 * a Santa line-art accent. Flat rounded shapes with ink lines, matching the
 * warm "周末号外" style; red, green and white are used only here, never as
 * state colours.
 */

import {
  createMotion,
  effect,
  lifecycle,
  View,
  windowSize,
  type Motion,
  type ViewStyle,
} from "nsh";
import {
  SNOW_BORDER_WIDTH,
  SNOW_EDGE,
  SNOW_FLAKE,
  SNOW_FLAKE_SHADOW,
  SNOW_SHADE,
} from "./appearance-snow";
import { IconBar } from "./warm-ui";

/** Decoration-only colours (kept out of every theme token table). */
const FESTIVE_RED = "#C0392B";
const FESTIVE_GREEN = "#2A7352";
const FESTIVE_WHITE = "#FFFFFF";
const FESTIVE_INK = "#17212B";
const FESTIVE_PINK = "#FBDDD7";
const FESTIVE_SKIN = "#F7E3D2";
const FESTIVE_STAR = "#EAB54B";

export const SNOW_CRYSTAL_KINDS = ["dendrite", "star", "hex"] as const;
export type SnowCrystalKind = (typeof SNOW_CRYSTAL_KINDS)[number];

export interface SnowParticle {
  id: number;
  /** Horizontal position as a fraction of the window width. */
  x: number;
  size: number;
  /** Horizontal sway in points over one fall. */
  drift: number;
  duration: number;
  delay: number;
  opacity: number;
  /** Six-armed crystal shape, assigned deterministically from the id. */
  crystal: SnowCrystalKind;
  /** Signed rotation in degrees over one fall (180–360, both directions). */
  spin: number;
}

type SnowParticleSeed = Omit<SnowParticle, "crystal" | "spin">;

/** Rotation magnitudes cycled by particle id so neighbouring flakes differ. */
const SNOW_SPIN_MAGNITUDES = [180, 240, 300, 360, 210] as const;

/**
 * Deterministic heavy snowfall (tasks #87 / #88): 40 flakes mixing 10% large
 * (18–24px), 35% medium (10–14px) and 55% small (5–8px), with the three
 * crystal kinds cycled across the list. Light density uses the first 24
 * entries, which keep all three size tiers and crystal kinds spread across
 * the full width.
 */
export const SNOW_HEAVY_COUNT = 40;
export const SNOW_LIGHT_COUNT = 24;
const SNOW_PARTICLE_SEEDS: readonly SnowParticleSeed[] = [
  { id: 0, x: 0.02, size: 7, drift: 24, duration: 7600, delay: 0, opacity: 0.88 },
  { id: 1, x: 0.06, size: 11, drift: -30, duration: 8200, delay: 120, opacity: 0.92 },
  { id: 2, x: 0.1, size: 6, drift: 20, duration: 6800, delay: 260, opacity: 0.85 },
  { id: 3, x: 0.15, size: 20, drift: 36, duration: 9400, delay: 390, opacity: 0.98 },
  { id: 4, x: 0.19, size: 5, drift: -22, duration: 7800, delay: 530, opacity: 0.9 },
  { id: 5, x: 0.23, size: 12, drift: 28, duration: 8800, delay: 680, opacity: 0.94 },
  { id: 6, x: 0.28, size: 8, drift: -34, duration: 6400, delay: 810, opacity: 0.86 },
  { id: 7, x: 0.32, size: 10, drift: 22, duration: 9000, delay: 950, opacity: 0.93 },
  { id: 8, x: 0.36, size: 7, drift: -26, duration: 7200, delay: 1090, opacity: 0.89 },
  { id: 9, x: 0.41, size: 13, drift: 32, duration: 8600, delay: 1220, opacity: 0.95 },
  { id: 10, x: 0.45, size: 5, drift: -20, duration: 7000, delay: 1360, opacity: 0.87 },
  { id: 11, x: 0.49, size: 11, drift: 38, duration: 9200, delay: 1500, opacity: 0.92 },
  { id: 12, x: 0.53, size: 6, drift: -24, duration: 6600, delay: 1630, opacity: 0.9 },
  { id: 13, x: 0.57, size: 18, drift: 30, duration: 9800, delay: 1770, opacity: 0.96 },
  { id: 14, x: 0.62, size: 8, drift: 20, duration: 8000, delay: 1910, opacity: 0.85 },
  { id: 15, x: 0.66, size: 14, drift: -36, duration: 8400, delay: 2040, opacity: 0.94 },
  { id: 16, x: 0.7, size: 7, drift: 26, duration: 7400, delay: 2180, opacity: 0.88 },
  { id: 17, x: 0.75, size: 10, drift: -28, duration: 9600, delay: 2320, opacity: 0.93 },
  { id: 18, x: 0.79, size: 5, drift: 34, duration: 6200, delay: 2450, opacity: 0.91 },
  { id: 19, x: 0.83, size: 12, drift: -22, duration: 8900, delay: 2590, opacity: 0.95 },
  { id: 20, x: 0.87, size: 6, drift: 28, duration: 7500, delay: 2730, opacity: 0.86 },
  { id: 21, x: 0.91, size: 11, drift: -32, duration: 8100, delay: 2860, opacity: 0.92 },
  { id: 22, x: 0.95, size: 8, drift: 20, duration: 6900, delay: 3000, opacity: 0.89 },
  { id: 23, x: 0.99, size: 5, drift: -38, duration: 10000, delay: 3140, opacity: 0.94 },
  { id: 24, x: 0.04, size: 7, drift: -26, duration: 7700, delay: 3270, opacity: 0.87 },
  { id: 25, x: 0.08, size: 12, drift: 30, duration: 8300, delay: 3410, opacity: 0.94 },
  { id: 26, x: 0.13, size: 8, drift: -20, duration: 6500, delay: 3550, opacity: 0.9 },
  { id: 27, x: 0.17, size: 24, drift: 40, duration: 9500, delay: 3680, opacity: 1 },
  { id: 28, x: 0.25, size: 5, drift: -28, duration: 7900, delay: 3820, opacity: 0.85 },
  { id: 29, x: 0.3, size: 11, drift: 24, duration: 8700, delay: 3960, opacity: 0.92 },
  { id: 30, x: 0.38, size: 8, drift: -36, duration: 7100, delay: 4090, opacity: 0.88 },
  { id: 31, x: 0.43, size: 13, drift: 22, duration: 9300, delay: 4230, opacity: 0.95 },
  { id: 32, x: 0.51, size: 7, drift: -30, duration: 7300, delay: 4370, opacity: 0.91 },
  { id: 33, x: 0.59, size: 10, drift: 34, duration: 8500, delay: 4500, opacity: 0.93 },
  { id: 34, x: 0.64, size: 6, drift: -24, duration: 6700, delay: 4640, opacity: 0.86 },
  { id: 35, x: 0.72, size: 14, drift: 26, duration: 9700, delay: 4780, opacity: 0.94 },
  { id: 36, x: 0.77, size: 5, drift: -40, duration: 7600, delay: 4910, opacity: 0.89 },
  { id: 37, x: 0.85, size: 22, drift: 32, duration: 9900, delay: 5050, opacity: 0.97 },
  { id: 38, x: 0.89, size: 8, drift: -22, duration: 6800, delay: 5180, opacity: 0.85 },
  { id: 39, x: 0.93, size: 7, drift: 36, duration: 9100, delay: 5320, opacity: 0.92 },
];

export const SNOW_PARTICLES: readonly SnowParticle[] = SNOW_PARTICLE_SEEDS.map((seed) => ({
  ...seed,
  crystal: SNOW_CRYSTAL_KINDS[seed.id % SNOW_CRYSTAL_KINDS.length]!,
  spin: (seed.id % 4 < 2 ? 1 : -1) * SNOW_SPIN_MAGNITUDES[seed.id % SNOW_SPIN_MAGNITUDES.length]!,
}));

/** The deterministic particle list for a snow density (light is a full-width subset). */
export function snowParticlesFor(density: "light" | "heavy" = "light"): readonly SnowParticle[] {
  return density === "heavy" ? SNOW_PARTICLES : SNOW_PARTICLES.slice(0, SNOW_LIGHT_COUNT);
}

export interface SnowKeyframe {
  opacity: number;
  translateY: number;
  translateX: number;
  rotate: number;
  offset: number;
}

/**
 * Fall path for one flake: fade in/out at the ends, S-shaped sideways sway and
 * a slow continuous self-rotation. Only transform and opacity are animated.
 */
export function snowKeyframes(particle: SnowParticle, fall: number): SnowKeyframe[] {
  return [
    { opacity: 0, translateY: 0, translateX: 0, rotate: 0, offset: 0 },
    {
      opacity: particle.opacity,
      translateY: fall * 0.1,
      translateX: particle.drift * 0.5,
      rotate: particle.spin * 0.1,
      offset: 0.1,
    },
    {
      opacity: particle.opacity,
      translateY: fall * 0.45,
      translateX: particle.drift,
      rotate: particle.spin * 0.45,
      offset: 0.45,
    },
    {
      opacity: particle.opacity,
      translateY: fall * 0.7,
      translateX: -particle.drift * 0.6,
      rotate: particle.spin * 0.7,
      offset: 0.7,
    },
    {
      opacity: particle.opacity,
      translateY: fall * 0.9,
      translateX: -particle.drift * 0.15,
      rotate: particle.spin * 0.9,
      offset: 0.9,
    },
    {
      opacity: 0,
      translateY: fall,
      translateX: -particle.drift * 0.35,
      rotate: particle.spin,
      offset: 1,
    },
  ];
}

interface SnowflakeBar {
  key: string;
  testID: string;
  left: number;
  top: number;
  width: number;
  height: number;
  angle: number;
}

interface SnowBranchPair {
  /** Position along the arm as a fraction of its radius. */
  at: number;
  /** Branch length as a fraction of the arm radius. */
  length: number;
  /** Branch angle away from the arm direction, in degrees. */
  angle: number;
}

const SNOW_CRYSTAL_BRANCHES: Record<SnowCrystalKind, readonly SnowBranchPair[]> = {
  dendrite: [
    { at: 0.5, length: 0.3, angle: 48 },
    { at: 0.76, length: 0.22, angle: 55 },
  ],
  star: [{ at: 0.66, length: 0.4, angle: 48 }],
  hex: [{ at: 0.68, length: 0.28, angle: 50 }],
};

const roundGeometry = (value: number): number => Math.round(value * 100) / 100;

/**
 * Six-armed snowflake geometry built from rounded white bars: every crystal
 * has six main arms from the centre, 1–2 pairs of short branched tips per arm
 * and, for the "hex" kind, a small central hexagonal ring. Rods are placed by
 * midpoint and rotated around their own centre, matching the app's icon style.
 */
function snowflakeBars(id: number, size: number, crystal: SnowCrystalKind): SnowflakeBar[] {
  const bars: SnowflakeBar[] = [];
  const center = size / 2;
  const radius = size * 0.44;
  const stroke = Math.max(1, size * 0.085);
  const branchStroke = Math.max(0.85, stroke * 0.78);
  const branchPairs = SNOW_CRYSTAL_BRANCHES[crystal];

  for (let arm = 0; arm < 6; arm++) {
    const armDeg = arm * 60;
    const armRad = (armDeg * Math.PI) / 180;
    const dirX = Math.cos(armRad);
    const dirY = Math.sin(armRad);
    const midX = center + dirX * radius * 0.5;
    const midY = center + dirY * radius * 0.5;
    bars.push({
      key: `arm-${arm}`,
      testID: `snow-arm-${id}-${arm}`,
      left: roundGeometry(midX - radius / 2),
      top: roundGeometry(midY - stroke / 2),
      width: roundGeometry(radius),
      height: roundGeometry(stroke),
      angle: armDeg,
    });

    for (let pairIndex = 0; pairIndex < branchPairs.length; pairIndex++) {
      const pair = branchPairs[pairIndex]!;
      const anchorX = center + dirX * radius * pair.at;
      const anchorY = center + dirY * radius * pair.at;
      const branchLength = Math.max(1.2, radius * pair.length);
      for (let sideIndex = 0; sideIndex < 2; sideIndex++) {
        const side = sideIndex === 0 ? 1 : -1;
        const branchDeg = armDeg + side * pair.angle;
        const branchRad = (branchDeg * Math.PI) / 180;
        const branchMidX = anchorX + Math.cos(branchRad) * branchLength * 0.5;
        const branchMidY = anchorY + Math.sin(branchRad) * branchLength * 0.5;
        bars.push({
          key: `branch-${arm}-${pairIndex}-${sideIndex}`,
          testID: `snow-branch-${id}-${arm}-${pairIndex}-${sideIndex}`,
          left: roundGeometry(branchMidX - branchLength / 2),
          top: roundGeometry(branchMidY - branchStroke / 2),
          width: roundGeometry(branchLength),
          height: roundGeometry(branchStroke),
          angle: roundGeometry(branchDeg),
        });
      }
    }
  }

  if (crystal === "hex") {
    const ringRadius = radius * 0.3;
    for (let side = 0; side < 6; side++) {
      const startRad = (side * Math.PI) / 3;
      const endRad = ((side + 1) * Math.PI) / 3;
      const x1 = center + Math.cos(startRad) * ringRadius;
      const y1 = center + Math.sin(startRad) * ringRadius;
      const x2 = center + Math.cos(endRad) * ringRadius;
      const y2 = center + Math.sin(endRad) * ringRadius;
      const length = Math.hypot(x2 - x1, y2 - y1);
      bars.push({
        key: `ring-${side}`,
        testID: `snow-ring-${id}-${side}`,
        left: roundGeometry((x1 + x2) / 2 - length / 2),
        top: roundGeometry((y1 + y2) / 2 - branchStroke / 2),
        width: roundGeometry(length),
        height: roundGeometry(branchStroke),
        angle: roundGeometry((Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI),
      });
    }
  }

  return bars;
}

function SnowflakeShape(props: { particle: SnowParticle }) {
  const particle = props.particle;
  const bars = snowflakeBars(particle.id, particle.size, particle.crystal);
  return (
    <View
      testID={`snow-crystal-${particle.id}-${particle.crystal}`}
      style={{
        position: "absolute",
        left: 0,
        top: 0,
        width: particle.size,
        height: particle.size,
        pointerEvents: "none",
      }}
    >
      <Each of={bars} key={(bar) => bar.key}>
        {(item) => {
          const bar = item();
          return (
            <View
              testID={bar.testID}
              style={{
                position: "absolute",
                left: bar.left,
                top: bar.top,
                width: bar.width,
                height: bar.height,
                borderRadius: bar.height / 2,
                backgroundColor: SNOW_FLAKE,
                transform: `rotate(${bar.angle}deg)`,
                pointerEvents: "none",
              }}
            />
          );
        }}
      </Each>
    </View>
  );
}

/**
 * Full-screen snowfall overlay. Renders above the page without intercepting
 * touches (`pointerEvents: "none"`), only animates transform/opacity, and
 * stops while the app is in the background. Each flake is a six-armed crystal
 * that drifts along an S-shaped path while slowly spinning. With reduced
 * motion enabled the caller does not render it (static decorations stay).
 */
export function SnowLayer(props: { density?: "light" | "heavy" }) {
  const particles = snowParticlesFor(props.density);
  const motions: Motion[] = particles.map(() => createMotion({ initial: { opacity: 0 } }));

  effect(() => {
    const state = lifecycle();
    const height = windowSize().height;
    const fall = (height > 0 ? height : 800) + 48;
    let cancelled = false;
    // Motion writes animation signals; starting it outside the effect run
    // keeps the reactive graph from re-entering itself.
    queueMicrotask(() => {
      if (cancelled) return;
      if (state !== "active") {
        for (const motion of motions) motion.reset();
        return;
      }
      particles.forEach((particle, index) => {
        const motion = motions[index];
        if (motion === undefined) return;
        void motion.play({
          duration: particle.duration,
          delay: particle.delay,
          iterations: "infinite",
          frameRate: 30,
          keyframes: snowKeyframes(particle, fall),
        });
      });
    });
    return () => {
      cancelled = true;
      queueMicrotask(() => {
        for (const motion of motions) motion.stop();
      });
    };
  });

  const width = windowSize().width;
  const surface = width > 0 ? width : 390;
  return (
    <View
      testID="appearance-snow"
      style={{
        position: "absolute",
        left: 0,
        top: 0,
        width: "100%",
        height: "100%",
        overflow: "hidden",
        pointerEvents: "none",
        zIndex: 40,
      }}
    >
      <Each of={particles} key={(particle) => particle.id}>
        {(item, index) => {
          const particle = item();
          const motion = motions[index()];
          return (
            <View
              testID={`snow-flake-${particle.id}`}
              style={[
                {
                  position: "absolute",
                  left: Math.round(particle.x * surface - particle.size / 2),
                  top: -particle.size,
                  width: particle.size,
                  height: particle.size,
                  filter: SNOW_FLAKE_SHADOW,
                  pointerEvents: "none",
                },
                motion?.style ?? {},
              ]}
            >
              <SnowflakeShape particle={particle} />
            </View>
          );
        }}
      </Each>
    </View>
  );
}

interface SnowMound {
  left: number;
  width: number;
  height: number;
  drop: number;
}

/** Mound layouts for the piled-snow cap (percent of the cap width). */
const SNOW_MOUNDS: Record<2 | 3 | 4, readonly SnowMound[]> = {
  2: [
    { left: 0, width: 54, height: 1.16, drop: 0.04 },
    { left: 42, width: 58, height: 1.36, drop: 0 },
  ],
  3: [
    { left: 0, width: 36, height: 1.16, drop: 0.04 },
    { left: 28, width: 44, height: 1.38, drop: 0 },
    { left: 65, width: 35, height: 1.1, drop: 0.06 },
  ],
  4: [
    { left: 0, width: 28, height: 1.16, drop: 0.04 },
    { left: 19, width: 32, height: 1.38, drop: 0 },
    { left: 46, width: 30, height: 1.24, drop: 0.02 },
    { left: 71, width: 29, height: 1.34, drop: 0 },
  ],
};

export interface SnowCapProps {
  testID?: string;
  /** Eave thickness in points (8–16 on cards/nav; scaled down on icons). */
  thickness?: number;
  /** Number of rounded mounds along the cap (2–4). */
  mounds?: 2 | 3 | 4;
  /** "top" rests on the container's top edge; "bottom" is a roof eave. */
  placement?: "top" | "bottom";
  /** Explicit width in points; omitted fills the parent with a slight overhang. */
  width?: number;
  style?: ViewStyle;
}

/**
 * Piled snow cap (task #80): thick white snow with an ice-blue underside and
 * outline, built from rounded mounds and hanging snow tongues. Purely static
 * and non-interactive (`pointerEvents: "none"`), absolutely positioned so it
 * never changes the container's layout height.
 *
 * Mounds and drips are drawn behind/over the base with their top edges open so
 * only the outer silhouette carries the outline; the white fill merges into
 * one thick snow pile instead of showing outlined pill seams.
 */
export function SnowCap(props: SnowCapProps) {
  const t = props.thickness ?? 12;
  const count = props.mounds ?? 3;
  const rows = SNOW_MOUNDS[count];
  const outline = Math.max(1, Math.min(SNOW_BORDER_WIDTH, t * 0.22));
  const drips =
    count >= 3
      ? [
          { id: 0, left: 15, width: 0.62 },
          { id: 1, left: 71, width: 0.5 },
        ]
      : [{ id: 0, left: 30, width: 0.58 }];
  const baseTop = t * 0.68;
  const baseHeight = t * 1.04;
  const baseBottom = baseTop + baseHeight;
  return (
    <View
      testID={props.testID}
      style={[
        {
          position: "absolute",
          height: t * 2,
          pointerEvents: "none",
          zIndex: 3,
          ...(props.width === undefined ? { left: -6, right: -6 } : { width: props.width }),
          ...(props.placement === "bottom" ? { bottom: -t * 0.72 } : { top: -t * 0.35 }),
        },
        props.style ?? {},
      ]}
    >
      <Each of={rows} key={(mound) => mound.left}>
        {(item) => {
          const mound = item();
          return (
            <View
              style={{
                position: "absolute",
                left: `${mound.left}%`,
                width: `${mound.width}%`,
                top: mound.drop * t,
                height: mound.height * t,
                borderTopLeftRadius: 999,
                borderTopRightRadius: 999,
                backgroundColor: SNOW_FLAKE,
                borderWidth: outline,
                borderBottomWidth: 0,
                borderColor: SNOW_EDGE,
              }}
            />
          );
        }}
      </Each>
      <View
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          top: baseTop,
          height: baseHeight,
          borderRadius: t * 0.5,
          backgroundColor: SNOW_FLAKE,
          borderWidth: outline,
          borderTopWidth: 0,
          borderColor: SNOW_EDGE,
          boxShadow: "0 1.5px 3px rgba(187, 216, 238, 0.55)",
          overflow: "hidden",
        }}
      >
        <View
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            bottom: 0,
            height: t * 0.4,
            backgroundColor: SNOW_SHADE,
          }}
        />
      </View>
      <Each of={drips} key={(drip) => drip.id}>
        {(item) => {
          const drip = item();
          return (
            <View
              style={{
                position: "absolute",
                left: `${drip.left}%`,
                top: baseBottom - t * 0.16,
                width: t * drip.width,
                height: t * 0.62,
                borderBottomLeftRadius: 999,
                borderBottomRightRadius: 999,
                backgroundColor: SNOW_FLAKE,
                borderWidth: outline,
                borderTopWidth: 0,
                borderColor: SNOW_EDGE,
              }}
            />
          );
        }}
      </Each>
    </View>
  );
}

export interface SnowDriftProps {
  testID?: string;
  /** Height of the drift's base in points; mounds rise a bit above it. */
  height?: number;
  /** "bottom" rests on the container's bottom edge; "top" hangs from its top edge. */
  placement?: "bottom" | "top";
  /** Explicit width in points; omitted fills the parent. */
  width?: number;
  style?: ViewStyle;
}

/**
 * A low snow drift (task #80) for page bottoms, tree bases and the top edge of
 * the bottom navigation. Same palette as `SnowCap`; static and non-interactive.
 */
export function SnowDrift(props: SnowDriftProps) {
  const h = props.height ?? 22;
  const outline = Math.max(1, Math.min(SNOW_BORDER_WIDTH, h * 0.12));
  const mounds = [
    { id: 0, left: 0, width: 38, height: 0.82, drop: 0.05 },
    { id: 1, left: 24, width: 42, height: 1.12, drop: 0 },
    { id: 2, left: 58, width: 42, height: 0.92, drop: 0.04 },
  ];
  return (
    <View
      testID={props.testID}
      style={[
        {
          position: "absolute",
          height: h * 1.2,
          pointerEvents: "none",
          zIndex: 3,
          ...(props.width === undefined ? { left: 0, right: 0 } : { width: props.width }),
          ...(props.placement === "top" ? { top: -h * 0.78 } : { bottom: 0 }),
        },
        props.style ?? {},
      ]}
    >
      <Each of={mounds} key={(mound) => mound.id}>
        {(item) => {
          const mound = item();
          return (
            <View
              style={{
                position: "absolute",
                left: `${mound.left}%`,
                width: `${mound.width}%`,
                bottom: 0,
                height: h * (mound.height - mound.drop),
                borderTopLeftRadius: 999,
                borderTopRightRadius: 999,
                backgroundColor: SNOW_FLAKE,
                borderWidth: outline,
                borderBottomWidth: 0,
                borderColor: SNOW_EDGE,
              }}
            />
          );
        }}
      </Each>
      <View
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 0,
          height: h * 0.52,
          borderTopLeftRadius: h * 0.3,
          borderTopRightRadius: h * 0.3,
          backgroundColor: SNOW_FLAKE,
          borderWidth: outline,
          borderTopWidth: 0,
          borderColor: SNOW_EDGE,
          boxShadow: "0 -1px 3px rgba(187, 216, 238, 0.45)",
          overflow: "hidden",
        }}
      >
        <View
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            bottom: 0,
            height: h * 0.2,
            backgroundColor: SNOW_SHADE,
          }}
        />
      </View>
    </View>
  );
}

/** A tilted Santa hat drawn with flat rounded shapes and ink outlines. */
export function SantaHat(props: { size?: number; testID?: string; style?: ViewStyle }) {
  const size = props.size ?? 28;
  const width = size * 0.8;
  const height = size * 0.62;
  return (
    <View
      testID={props.testID}
      style={[
        {
          position: "absolute",
          width,
          height,
          pointerEvents: "none",
          zIndex: 2,
        },
        props.style ?? {},
      ]}
    >
      <View
        style={{
          position: "absolute",
          left: width * 0.04,
          bottom: 0,
          width: width * 0.92,
          height: height * 0.3,
          borderRadius: 999,
          backgroundColor: FESTIVE_WHITE,
          borderWidth: 1.5,
          borderColor: FESTIVE_INK,
        }}
      />
      <View
        style={{
          position: "absolute",
          left: width * 0.12,
          bottom: height * 0.2,
          width: width * 0.72,
          height: height * 0.74,
          borderRadius: width * 0.36,
          backgroundColor: FESTIVE_RED,
          borderWidth: 1.5,
          borderColor: FESTIVE_INK,
          transform: "rotate(-14deg)",
        }}
      />
      <View
        style={{
          position: "absolute",
          right: 0,
          top: 0,
          width: size * 0.26,
          height: size * 0.26,
          borderRadius: 999,
          backgroundColor: FESTIVE_WHITE,
          borderWidth: 1.5,
          borderColor: FESTIVE_INK,
        }}
      />
      <View
        testID="festive-snow-cap-hat-tip"
        style={{
          position: "absolute",
          right: width * 0.02,
          top: -height * 0.06,
          width: width * 0.22,
          height: Math.max(3, height * 0.14),
          borderRadius: 999,
          backgroundColor: SNOW_FLAKE,
          borderWidth: 1,
          borderColor: SNOW_EDGE,
        }}
      />
      <View
        testID="festive-snow-cap-hat"
        style={{ position: "absolute", left: 0, top: 0, width, height, pointerEvents: "none" }}
      >
        <Each
          of={[
            { id: 0, left: 0.12, width: 0.26, drop: 0 },
            { id: 1, left: 0.34, width: 0.32, drop: 0.04 },
            { id: 2, left: 0.64, width: 0.24, drop: 0.02 },
          ]}
          key={(lump) => lump.id}
        >
          {(item) => {
            const lump = item();
            return (
              <View
                style={{
                  position: "absolute",
                  left: width * lump.left,
                  top: height * (0.62 + lump.drop),
                  width: width * lump.width,
                  height: Math.max(3, height * 0.22),
                  borderRadius: 999,
                  backgroundColor: SNOW_FLAKE,
                  borderWidth: 1,
                  borderColor: SNOW_EDGE,
                }}
              />
            );
          }}
        </Each>
      </View>
    </View>
  );
}

/**
 * A flat rounded Christmas tree: three ink-outlined green tiers, a trunk and
 * a small amber star. Static (no animation), sized by `size` in points.
 */
export function ChristmasTree(props: { size?: number; testID?: string; style?: ViewStyle }) {
  const size = props.size ?? 48;
  const ink = Math.max(1.5, size * 0.035);
  const cx = size * 0.5;
  const tiers: { apex: number; base: number; half: number; thickness: number }[] = [
    { apex: 0.08, base: 0.42, half: 0.22, thickness: 0.12 },
    { apex: 0.32, base: 0.68, half: 0.32, thickness: 0.14 },
    { apex: 0.54, base: 0.94, half: 0.42, thickness: 0.16 },
  ];
  const bars: { x1: number; y1: number; x2: number; y2: number; thickness: number }[] = [];
  for (const tier of tiers) {
    const ay = tier.apex * size;
    const by = tier.base * size;
    const left = cx - tier.half * size;
    const right = cx + tier.half * size;
    bars.push({ x1: cx, y1: ay, x2: left, y2: by, thickness: tier.thickness * size });
    bars.push({ x1: cx, y1: ay, x2: right, y2: by, thickness: tier.thickness * size });
  }
  const snowCaps = tiers.map((tier, index) => {
    const capWidth = size * tier.half * 1.1;
    return {
      id: index,
      width: capWidth,
      left: cx - capWidth / 2,
      top: size * (tier.apex + (tier.base - tier.apex) * 0.3),
      thickness: Math.max(3, size * 0.085),
    };
  });
  return (
    <View
      testID={props.testID}
      style={[{ width: size, height: size, pointerEvents: "none" }, props.style ?? {}]}
    >
      <View
        style={{
          position: "absolute",
          left: cx - size * 0.06,
          top: size * 0.78,
          width: size * 0.12,
          height: size * 0.18,
          borderRadius: size * 0.04,
          backgroundColor: FESTIVE_INK,
        }}
      />
      <Each of={bars} key={(bar) => `${bar.x1}-${bar.y1}-${bar.x2}-${bar.y2}`}>
        {(item) => {
          const bar = item();
          return (
            <IconBar
              color={FESTIVE_INK}
              x1={bar.x1}
              y1={bar.y1}
              x2={bar.x2}
              y2={bar.y2}
              thickness={bar.thickness + ink * 2}
            />
          );
        }}
      </Each>
      <Each of={bars} key={(bar) => `${bar.x1}-${bar.y1}-${bar.x2}-${bar.y2}`}>
        {(item) => {
          const bar = item();
          return (
            <IconBar
              color={FESTIVE_GREEN}
              x1={bar.x1}
              y1={bar.y1}
              x2={bar.x2}
              y2={bar.y2}
              thickness={bar.thickness}
            />
          );
        }}
      </Each>
      <Each of={snowCaps} key={(cap) => cap.id}>
        {(item) => {
          const cap = item();
          return (
            <SnowCap
              testID={`festive-snow-cap-tree-${cap.id}`}
              width={cap.width}
              thickness={cap.thickness}
              mounds={2}
              style={{ left: cap.left, top: cap.top }}
            />
          );
        }}
      </Each>
      <View
        style={{
          position: "absolute",
          left: cx - size * 0.07,
          top: size * 0.02,
          width: size * 0.14,
          height: size * 0.14,
          borderRadius: size * 0.07,
          backgroundColor: FESTIVE_STAR,
          borderWidth: ink,
          borderColor: FESTIVE_INK,
        }}
      />
      <View
        style={{
          position: "absolute",
          left: cx - size * 0.16,
          top: size * 0.5,
          width: size * 0.08,
          height: size * 0.08,
          borderRadius: 999,
          backgroundColor: FESTIVE_RED,
        }}
      />
      <View
        style={{
          position: "absolute",
          left: cx + size * 0.08,
          top: size * 0.36,
          width: size * 0.07,
          height: size * 0.07,
          borderRadius: 999,
          backgroundColor: FESTIVE_RED,
        }}
      />
      <SnowDrift
        testID="festive-snow-drift-tree"
        width={size * 0.86}
        height={Math.max(4, size * 0.16)}
        style={{ left: size * 0.07, bottom: 0 }}
      />
    </View>
  );
}

/**
 * A small Santa line-art accent: red hat, cream face, pink cheeks and a white
 * beard, all flat shapes with ink outlines. Static decoration.
 */
export function SantaLineArt(props: { size?: number; testID?: string; style?: ViewStyle }) {
  const size = props.size ?? 68;
  const ink = Math.max(1.5, size * 0.03);
  const head = size * 0.5;
  return (
    <View
      testID={props.testID}
      style={[{ width: size, height: size * 1.08, pointerEvents: "none" }, props.style ?? {}]}
    >
      {/* Coat shoulders */}
      <View
        style={{
          position: "absolute",
          left: size * 0.12,
          bottom: 0,
          width: size * 0.76,
          height: size * 0.26,
          borderTopLeftRadius: size * 0.32,
          borderTopRightRadius: size * 0.32,
          borderBottomLeftRadius: size * 0.12,
          borderBottomRightRadius: size * 0.12,
          backgroundColor: FESTIVE_GREEN,
          borderWidth: ink,
          borderColor: FESTIVE_INK,
        }}
      />
      {/* Beard */}
      <View
        style={{
          position: "absolute",
          left: size * 0.2,
          top: size * 0.36,
          width: size * 0.6,
          height: size * 0.56,
          borderRadius: size * 0.3,
          backgroundColor: FESTIVE_WHITE,
          borderWidth: ink,
          borderColor: FESTIVE_INK,
        }}
      />
      {/* Face */}
      <View
        style={{
          position: "absolute",
          left: size * 0.5 - head / 2,
          top: size * 0.2,
          width: head,
          height: head,
          borderRadius: head / 2,
          backgroundColor: FESTIVE_SKIN,
          borderWidth: ink,
          borderColor: FESTIVE_INK,
        }}
      />
      {/* Hat brim */}
      <View
        style={{
          position: "absolute",
          left: size * 0.16,
          top: size * 0.18,
          width: size * 0.68,
          height: size * 0.13,
          borderRadius: 999,
          backgroundColor: FESTIVE_WHITE,
          borderWidth: ink,
          borderColor: FESTIVE_INK,
        }}
      />
      {/* Hat cap */}
      <View
        style={{
          position: "absolute",
          left: size * 0.26,
          top: 0,
          width: size * 0.46,
          height: size * 0.22,
          borderRadius: size * 0.2,
          backgroundColor: FESTIVE_RED,
          borderWidth: ink,
          borderColor: FESTIVE_INK,
          transform: "rotate(-10deg)",
        }}
      />
      {/* Hat pom */}
      <View
        style={{
          position: "absolute",
          right: size * 0.18,
          top: size * 0.02,
          width: size * 0.15,
          height: size * 0.15,
          borderRadius: 999,
          backgroundColor: FESTIVE_WHITE,
          borderWidth: ink,
          borderColor: FESTIVE_INK,
        }}
      />
      {/* Eyes */}
      <View
        style={{
          position: "absolute",
          left: size * 0.38,
          top: size * 0.4,
          width: size * 0.055,
          height: size * 0.055,
          borderRadius: 999,
          backgroundColor: FESTIVE_INK,
        }}
      />
      <View
        style={{
          position: "absolute",
          left: size * 0.57,
          top: size * 0.4,
          width: size * 0.055,
          height: size * 0.055,
          borderRadius: 999,
          backgroundColor: FESTIVE_INK,
        }}
      />
      {/* Cheeks */}
      <View
        style={{
          position: "absolute",
          left: size * 0.3,
          top: size * 0.47,
          width: size * 0.11,
          height: size * 0.11,
          borderRadius: 999,
          backgroundColor: FESTIVE_PINK,
        }}
      />
      <View
        style={{
          position: "absolute",
          left: size * 0.59,
          top: size * 0.47,
          width: size * 0.11,
          height: size * 0.11,
          borderRadius: 999,
          backgroundColor: FESTIVE_PINK,
        }}
      />
      {/* Nose */}
      <View
        style={{
          position: "absolute",
          left: size * 0.5 - size * 0.065,
          top: size * 0.47,
          width: size * 0.13,
          height: size * 0.13,
          borderRadius: 999,
          backgroundColor: FESTIVE_RED,
          borderWidth: ink,
          borderColor: FESTIVE_INK,
        }}
      />
      <SnowCap
        testID="festive-snow-cap-santa-line"
        width={size * 0.34}
        thickness={Math.max(2.5, size * 0.06)}
        mounds={2}
        style={{ left: size * 0.32, top: size * 0.0 }}
      />
      <SnowDrift
        testID="festive-snow-drift-santa"
        width={size}
        height={Math.max(4, size * 0.13)}
        style={{ left: 0, bottom: 0 }}
      />
    </View>
  );
}
