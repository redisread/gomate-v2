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
import { SNOW_BORDER_WIDTH, SNOW_EDGE, SNOW_FLAKE, SNOW_GLOW } from "./appearance-snow";
import { IconBar } from "./warm-ui";

/** Decoration-only colours (kept out of every theme token table). */
const FESTIVE_RED = "#C0392B";
const FESTIVE_GREEN = "#2A7352";
const FESTIVE_WHITE = "#FFFFFF";
const FESTIVE_INK = "#17212B";
const FESTIVE_PINK = "#FBDDD7";
const FESTIVE_SKIN = "#F7E3D2";
const FESTIVE_STAR = "#EAB54B";

interface SnowParticle {
  id: number;
  /** Horizontal position as a fraction of the window width. */
  x: number;
  size: number;
  /** Horizontal sway in points over one fall. */
  drift: number;
  duration: number;
  delay: number;
  opacity: number;
}

/** Deterministic snowfall: 18 flakes, light mode uses the first 16. */
const SNOW_PARTICLES: readonly SnowParticle[] = [
  { id: 0, x: 0.05, size: 5, drift: 14, duration: 7800, delay: 0, opacity: 0.85 },
  { id: 1, x: 0.12, size: 3, drift: -10, duration: 9200, delay: 1400, opacity: 0.7 },
  { id: 2, x: 0.19, size: 6, drift: 16, duration: 8600, delay: 600, opacity: 0.8 },
  { id: 3, x: 0.27, size: 4, drift: -14, duration: 10400, delay: 2400, opacity: 0.72 },
  { id: 4, x: 0.34, size: 5, drift: 12, duration: 8200, delay: 3200, opacity: 0.82 },
  { id: 5, x: 0.41, size: 3, drift: -8, duration: 11200, delay: 800, opacity: 0.68 },
  { id: 6, x: 0.48, size: 6, drift: 18, duration: 9000, delay: 2000, opacity: 0.78 },
  { id: 7, x: 0.55, size: 4, drift: -12, duration: 9800, delay: 3600, opacity: 0.75 },
  { id: 8, x: 0.62, size: 5, drift: 10, duration: 8000, delay: 1200, opacity: 0.84 },
  { id: 9, x: 0.69, size: 3, drift: -16, duration: 10800, delay: 2800, opacity: 0.7 },
  { id: 10, x: 0.76, size: 5, drift: 14, duration: 9400, delay: 400, opacity: 0.8 },
  { id: 11, x: 0.83, size: 4, drift: -10, duration: 8800, delay: 1800, opacity: 0.74 },
  { id: 12, x: 0.9, size: 6, drift: 12, duration: 10200, delay: 3000, opacity: 0.78 },
  { id: 13, x: 0.96, size: 3, drift: -12, duration: 8400, delay: 1000, opacity: 0.68 },
  { id: 14, x: 0.23, size: 4, drift: 10, duration: 11600, delay: 4200, opacity: 0.72 },
  { id: 15, x: 0.72, size: 4, drift: -10, duration: 10600, delay: 4600, opacity: 0.74 },
  { id: 16, x: 0.58, size: 3, drift: 12, duration: 9600, delay: 5200, opacity: 0.66 },
  { id: 17, x: 0.37, size: 5, drift: -14, duration: 10000, delay: 5600, opacity: 0.76 },
];

/**
 * Full-screen snowfall overlay. Renders above the page without intercepting
 * touches (`pointerEvents: "none"`), only animates translate/opacity, and
 * stops while the app is in the background. With reduced motion enabled the
 * caller does not render it (static decorations stay).
 */
export function SnowLayer(props: { density?: "light" | "heavy" }) {
  const particles = props.density === "heavy" ? SNOW_PARTICLES : SNOW_PARTICLES.slice(0, 16);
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
          keyframes: [
            { opacity: 0, translateY: 0, translateX: 0, offset: 0 },
            {
              opacity: particle.opacity,
              translateY: fall * 0.45,
              translateX: particle.drift,
              offset: 0.45,
            },
            {
              opacity: particle.opacity,
              translateY: fall * 0.88,
              translateX: 0,
              offset: 0.88,
            },
            { opacity: 0, translateY: fall, translateX: -particle.drift * 0.4, offset: 1 },
          ],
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
                  borderRadius: particle.size / 2,
                  backgroundColor: SNOW_FLAKE,
                  borderWidth: SNOW_BORDER_WIDTH,
                  borderColor: SNOW_EDGE,
                  boxShadow: `0 0 4px ${SNOW_GLOW}`,
                  pointerEvents: "none",
                },
                motion?.style ?? {},
              ]}
            />
          );
        }}
      </Each>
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
    </View>
  );
}
