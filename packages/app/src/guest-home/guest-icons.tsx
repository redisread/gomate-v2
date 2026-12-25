/**
 * Line icons and small vector illustrations shared by the guest home cards,
 * draw panel and page chrome. Drawn as views so every platform ships them.
 */

import { View } from "nsh";
import type { GuestColorPalette } from "../appearance/appearance";
import { IconBar } from "../appearance/warm-ui";

export function ShuffleIcon(props: { color: string }) {
  return (
    <View style={{ width: 18, height: 18, position: "relative" }}>
      <IconBar color={props.color} x1={2} y1={5} x2={6} y2={5} />
      <IconBar color={props.color} x1={6} y1={5} x2={12} y2={13} />
      <IconBar color={props.color} x1={12} y1={13} x2={15} y2={13} />
      <IconBar color={props.color} x1={12.6} y1={10.4} x2={15.2} y2={13} />
      <IconBar color={props.color} x1={12.6} y1={15.6} x2={15.2} y2={13} />
      <IconBar color={props.color} x1={2} y1={13} x2={6} y2={13} />
      <IconBar color={props.color} x1={6} y1={13} x2={12} y2={5} />
      <IconBar color={props.color} x1={12} y1={5} x2={15} y2={5} />
      <IconBar color={props.color} x1={12.6} y1={2.4} x2={15.2} y2={5} />
      <IconBar color={props.color} x1={12.6} y1={7.6} x2={15.2} y2={5} />
    </View>
  );
}

export function ArrowRightIcon(props: { color: string }) {
  return (
    <View style={{ width: 16, height: 16, position: "relative" }}>
      <IconBar color={props.color} x1={3} y1={8} x2={12} y2={8} />
      <IconBar color={props.color} x1={8.5} y1={4.5} x2={12} y2={8} />
      <IconBar color={props.color} x1={8.5} y1={11.5} x2={12} y2={8} />
    </View>
  );
}

export function FooterArrowRightIcon(props: { color: string }) {
  const thickness = 2.4;
  return (
    <View style={{ width: 14, height: 14, position: "relative", flexShrink: 0 }}>
      <IconBar color={props.color} thickness={thickness} x1={2.5} y1={7} x2={11.5} y2={7} />
      <IconBar color={props.color} thickness={thickness} x1={8} y1={3.5} x2={11.5} y2={7} />
      <IconBar color={props.color} thickness={thickness} x1={8} y1={10.5} x2={11.5} y2={7} />
    </View>
  );
}

export function FooterArrowUpIcon(props: { color: string }) {
  const thickness = 2.4;
  return (
    <View style={{ width: 14, height: 14, position: "relative", flexShrink: 0 }}>
      <IconBar color={props.color} thickness={thickness} x1={7} y1={11.5} x2={7} y2={2.5} />
      <IconBar color={props.color} thickness={thickness} x1={3} y1={6.5} x2={7} y2={2.5} />
      <IconBar color={props.color} thickness={thickness} x1={11} y1={6.5} x2={7} y2={2.5} />
    </View>
  );
}

export function CompassIllustration(props: { colors: GuestColorPalette }) {
  const C = props.colors;
  return (
    <View
      style={{
        width: 56,
        height: 56,
        borderRadius: 28,
        backgroundColor: C.amberSoft,
        borderWidth: 2,
        borderColor: C.amberDeep,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <View
        style={{
          width: 8,
          height: 32,
          borderRadius: 4,
          overflow: "hidden",
          transform: "rotate(28deg)",
        }}
      >
        <View style={{ flex: 1, backgroundColor: C.amber }} />
        <View style={{ flex: 1, backgroundColor: C.amberDeep }} />
      </View>
      <View
        style={{
          position: "absolute",
          width: 10,
          height: 10,
          borderRadius: 5,
          backgroundColor: C.amberInk,
          borderWidth: 2,
          borderColor: C.amberSoft,
        }}
      />
    </View>
  );
}

export function PinDot(props: { colors: GuestColorPalette }) {
  const C = props.colors;
  return (
    <View style={{ width: 12, height: 12, alignItems: "center", justifyContent: "center" }}>
      <View
        style={{
          width: 10,
          height: 10,
          borderRadius: 5,
          borderWidth: 2,
          borderColor: C.amberInk,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <View style={{ width: 3, height: 3, borderRadius: 2, backgroundColor: C.amberInk }} />
      </View>
    </View>
  );
}
