/**
 * G01 / G01W guest home (docs/design-guest-home.md): the unauthenticated
 * `/` and `/discover` landing page. Warm "周末号外" styling, place draw,
 * hot activities / places, and the sign-in / sign-up entry points.
 */

import {
  createMotion,
  effect,
  reduceMotion,
  Scroll,
  signal,
  Text,
  View,
  type ScrollRef,
  type TextStyle,
  type ViewRef,
  type ViewStyle,
} from "nsh";
import type { ActivityPublic, LocationPublic } from "./types";
import type { GuestColorPalette } from "./appearance";
import type { FestiveDecoration } from "./appearance-campaigns";
import { ChristmasTree, SantaLineArt, SnowCap, SnowDrift } from "./festive";
import { activityListTime } from "./format";
import { activityTypeLabel, hostCredit, spotsLabel } from "./messages";
import {
  GUEST_COLORS,
  hexToRgba,
  hotActivities as pickHotActivities,
  hotPlaces as pickHotPlaces,
  splitGuestDescription,
} from "./guest-home";
import {
  BrandMark,
  IconBar,
  PlaceCover,
  warmActivePrimary as ACTIVE_PRIMARY,
  warmFocusRing as FOCUS_RING,
  warmHoverPrimary as HOVER_PRIMARY,
  WARM_PRESSABLE as PRESSABLE,
  WARM_SHADOW_ACTIVITY_WIDE as SHADOW_ACTIVITY_WIDE,
  WARM_SHADOW_CARD as SHADOW_CARD,
  WARM_SHADOW_PLACE as SHADOW_PLACE,
  WARM_SHADOW_PRIMARY as SHADOW_PRIMARY,
} from "./warm-ui";

export interface GuestHomeProps {
  narrow: () => boolean;
  width: () => number;
  cityName: () => string;
  places: () => LocationPublic[];
  placesLoading: () => boolean;
  placesError: () => string | null;
  activities: () => ActivityPublic[];
  activitiesLoading: () => boolean;
  activitiesError: () => string | null;
  drawn: () => LocationPublic | null;
  drawnK: () => number;
  drawTick: () => number;
  expandedActivities: () => boolean;
  expandedPlaces: () => boolean;
  onOpenCity: () => void;
  onLogin: () => void;
  onRegister: () => void;
  onAbout: () => void;
  onRetryPlaces: () => void;
  onRetryActivities: () => void;
  onDraw: () => void;
  onToggleActivities: () => void;
  onTogglePlaces: () => void;
  onOpenPlace: (id: string) => void;
  onOpenActivity: (id: string) => void;
  /** Theme-derived palette (defaults to the warm GUEST_COLORS). */
  colors?: () => GuestColorPalette;
  /** Active festive decorations; empty or absent means none. */
  decorations?: () => readonly FestiveDecoration[];
  /** Whether a festive campaign is active (shows the bottom toggle). */
  festiveCampaign?: () => boolean;
  /** Whether festive decorations are currently enabled. */
  festiveOn?: () => boolean;
  onToggleFestive?: () => void;
}

function splitActivityTime(item: ActivityPublic): { day: string; time: string } {
  const text = activityListTime(item.starts_at, item.timezone);
  const space = text.indexOf(" ");
  if (space < 0) return { day: text, time: "" };
  return { day: text.slice(0, space), time: text.slice(space + 1) };
}

function placeTypeLabels(place: LocationPublic): string[] {
  const seen = new Set<string>();
  const labels: string[] = [];
  for (const type of place.suitable_activity_types ?? []) {
    const label = activityTypeLabel(type);
    if (seen.has(label)) continue;
    seen.add(label);
    labels.push(label);
    if (labels.length >= 2) break;
  }
  return labels;
}

function placeCountText(place: LocationPublic): string {
  return place.open_activity_count > 0
    ? `${place.open_activity_count} 个活动可加入`
    : "暂无活动，先去踩个点";
}

// ---- Line icons, drawn as views so every platform ships them -------------

function ShuffleIcon(props: { color: string }) {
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

function ArrowRightIcon(props: { color: string }) {
  return (
    <View style={{ width: 16, height: 16, position: "relative" }}>
      <IconBar color={props.color} x1={3} y1={8} x2={12} y2={8} />
      <IconBar color={props.color} x1={8.5} y1={4.5} x2={12} y2={8} />
      <IconBar color={props.color} x1={8.5} y1={11.5} x2={12} y2={8} />
    </View>
  );
}

function FooterArrowRightIcon(props: { color: string }) {
  const thickness = 2.4;
  return (
    <View style={{ width: 14, height: 14, position: "relative", flexShrink: 0 }}>
      <IconBar color={props.color} thickness={thickness} x1={2.5} y1={7} x2={11.5} y2={7} />
      <IconBar color={props.color} thickness={thickness} x1={8} y1={3.5} x2={11.5} y2={7} />
      <IconBar color={props.color} thickness={thickness} x1={8} y1={10.5} x2={11.5} y2={7} />
    </View>
  );
}

function FooterArrowUpIcon(props: { color: string }) {
  const thickness = 2.4;
  return (
    <View style={{ width: 14, height: 14, position: "relative", flexShrink: 0 }}>
      <IconBar color={props.color} thickness={thickness} x1={7} y1={11.5} x2={7} y2={2.5} />
      <IconBar color={props.color} thickness={thickness} x1={3} y1={6.5} x2={7} y2={2.5} />
      <IconBar color={props.color} thickness={thickness} x1={11} y1={6.5} x2={7} y2={2.5} />
    </View>
  );
}

function RouteIcon(props: { color: string }) {
  const stroke = 2.2;
  return (
    <View style={{ width: 13, height: 13, position: "relative", flexShrink: 0 }}>
      <IconBar color={props.color} thickness={stroke} x1={3} y1={10} x2={5.4} y2={7.6} />
      <IconBar color={props.color} thickness={stroke} x1={5.4} y1={7.6} x2={7.2} y2={6.2} />
      <IconBar color={props.color} thickness={stroke} x1={7.2} y1={6.2} x2={9.6} y2={3.8} />
      <View
        style={{
          position: "absolute",
          left: 1.4,
          top: 8.4,
          width: 3.2,
          height: 3.2,
          borderRadius: 1.6,
          backgroundColor: props.color,
        }}
      />
      <View
        style={{
          position: "absolute",
          left: 8.4,
          top: 1.4,
          width: 3.2,
          height: 3.2,
          borderRadius: 1.6,
          backgroundColor: props.color,
        }}
      />
    </View>
  );
}

function CompassIllustration(props: { colors: GuestColorPalette }) {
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

function PinDot(props: { colors: GuestColorPalette }) {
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

export function GuestHome(props: GuestHomeProps) {
  const C = (): GuestColorPalette => props.colors?.() ?? GUEST_COLORS;
  const decorations = (): readonly FestiveDecoration[] => props.decorations?.() ?? [];
  const hasDecoration = (decoration: FestiveDecoration): boolean =>
    decorations().includes(decoration);
  const resultMotion = createMotion();
  const wantFocus = signal(false);
  let scrollRef: ScrollRef | null = null;
  let hotRef: ViewRef | null = null;
  let againRef: ViewRef | null = null;

  effect(() => {
    const tick = props.drawTick();
    if (tick <= 0 || props.drawn() === null) return;
    const shouldFocus = wantFocus();
    queueMicrotask(() => {
      if (!reduceMotion()) {
        void resultMotion.play({
          duration: 180,
          keyframes: [
            { opacity: 0, translateY: 10, easing: "easeOut" },
            { opacity: 1, translateY: 0 },
          ],
        });
      }
      if (shouldFocus) {
        wantFocus.set(false);
        againRef?.focus();
      }
    });
  });

  function scrollToHot(): void {
    hotRef?.reveal({ vertical: "start", animated: !reduceMotion() });
  }

  function scrollToTop(): void {
    scrollRef?.scrollTo({ y: 0, animated: !reduceMotion() });
  }

  function drawDisabled(): boolean {
    return props.placesLoading() || props.places().length === 0;
  }

  function isActivitiesExpanded(): boolean {
    return props.expandedActivities() && props.activities().length > 3;
  }

  function isPlacesExpanded(): boolean {
    return props.expandedPlaces() && props.places().length > 3;
  }

  // ---- Layout helpers ---------------------------------------------------

  function narrowContainerStyle(): ViewStyle {
    const width = props.width();
    return {
      width: "100%",
      alignSelf: "center",
      paddingHorizontal: 20,
      maxWidth: width >= 600 && width < 900 ? 560 : undefined,
    };
  }

  function wideContainerStyle(): ViewStyle {
    return {
      width: "100%",
      maxWidth: 1180,
      alignSelf: "center",
      paddingHorizontal: 24,
    };
  }

  // Wide hero columns: the copy column keeps up to 560px and yields width
  // first, so the draw panel never drops below 372px (a 330px deck plus the
  // panel's 20px padding and 1px border on each side) across the whole ≥900px
  // range instead of overflowing between 900px and ~1040px.
  function wideHeroLayout(): { left: number; gap: number; right: number } {
    const inner = Math.min(props.width(), 1180) - 48;
    const gap = 56;
    const left = Math.max(360, Math.min(560, inner - gap - 372));
    return { left, gap, right: inner - gap - left };
  }

  function drawPanelInnerWidth(): number {
    return wideHeroLayout().right - 42;
  }

  function cityButton(wide: boolean) {
    const wideStyle: ViewStyle = {
      ...PRESSABLE,
      height: 40,
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: 16,
      borderWidth: 1,
      borderColor: C().line,
      borderRadius: 999,
      backgroundColor: C().card,
    };
    const narrowStyle: ViewStyle = {
      ...PRESSABLE,
      minHeight: 44,
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: 8,
      borderRadius: 999,
    };
    return (
      <View
        testID="city-switch"
        role="button"
        hitSlop={4}
        onPress={props.onOpenCity}
        style={[{ position: "relative" }, wide ? wideStyle : narrowStyle]}
        hoverStyle={{ backgroundColor: C().amberSoft }}
        activeStyle={{ opacity: 0.75 }}
        focusVisibleStyle={FOCUS_RING()}
      >
        <Text
          testID="city-name"
          style={{ fontSize: wide ? 15 : 14, fontWeight: 700, color: C().ink }}
        >
          {`${props.cityName()} ⌄`}
        </Text>
        <If when={hasDecoration("snow")}>
          <SnowCap
            testID="festive-snow-cap-city"
            thickness={5}
            mounds={2}
            style={{ left: 8, right: 8, top: -4 }}
          />
        </If>
      </View>
    );
  }

  function topbarNarrow() {
    return (
      <View
        testID="guest-topbar-narrow"
        style={{
          position: "relative",
          width: "100%",
          borderBottomWidth: 1,
          borderBottomColor: C().line,
          backgroundColor: C().bg,
        }}
      >
        <View
          style={[
            narrowContainerStyle(),
            {
              height: 64,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
            },
          ]}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <BrandMark size={34} hat={hasDecoration("santa_hat")} />
            <Text style={{ fontSize: 20, fontWeight: 800, letterSpacing: -0.4, color: C().ink }}>
              GoMate
            </Text>
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            {cityButton(false)}
            <View
              testID="guest-login"
              role="button"
              hitSlop={6}
              onPress={props.onLogin}
              style={{
                ...PRESSABLE,
                height: 36,
                paddingHorizontal: 18,
                borderRadius: 999,
                backgroundColor: C().amber,
                alignItems: "center",
                justifyContent: "center",
                boxShadow: SHADOW_PRIMARY,
              }}
              hoverStyle={HOVER_PRIMARY()}
              activeStyle={ACTIVE_PRIMARY()}
              focusVisibleStyle={FOCUS_RING()}
            >
              <Text style={{ fontSize: 14, fontWeight: 700, color: C().amberText }}>登录</Text>
            </View>
          </View>
        </View>
        <If when={hasDecoration("snow")}>
          <SnowCap
            testID="festive-snow-cap-topbar-narrow"
            placement="bottom"
            thickness={11}
            mounds={4}
          />
        </If>
      </View>
    );
  }

  function topbarWide() {
    return (
      <View
        testID="guest-topbar-wide"
        style={{
          position: "relative",
          width: "100%",
          borderBottomWidth: 1,
          borderBottomColor: C().line,
          backgroundColor: C().bg,
        }}
      >
        <View
          style={[
            wideContainerStyle(),
            {
              height: 78,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
            },
          ]}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 28 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <BrandMark size={38} hat={hasDecoration("santa_hat")} />
              <Text style={{ fontSize: 26, fontWeight: 800, letterSpacing: -0.52, color: C().ink }}>
                GoMate
              </Text>
            </View>
            {cityButton(true)}
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <View
              testID="guest-login"
              role="button"
              onPress={props.onLogin}
              style={{
                ...PRESSABLE,
                height: 44,
                paddingHorizontal: 14,
                borderRadius: 999,
                alignItems: "center",
                justifyContent: "center",
              }}
              hoverStyle={{ backgroundColor: C().amberSoft }}
              activeStyle={{ opacity: 0.75 }}
              focusVisibleStyle={FOCUS_RING()}
            >
              <Text style={{ fontSize: 15, fontWeight: 700, color: C().ink }}>登录</Text>
            </View>
            <View
              testID="guest-register"
              role="button"
              onPress={props.onRegister}
              style={{
                ...PRESSABLE,
                height: 44,
                paddingHorizontal: 22,
                borderRadius: 999,
                backgroundColor: C().amber,
                alignItems: "center",
                justifyContent: "center",
                boxShadow: SHADOW_PRIMARY,
              }}
              hoverStyle={HOVER_PRIMARY()}
              activeStyle={ACTIVE_PRIMARY()}
              focusVisibleStyle={FOCUS_RING()}
            >
              <Text style={{ fontSize: 15, fontWeight: 700, color: C().amberText }}>注册</Text>
            </View>
          </View>
        </View>
        <If when={hasDecoration("snow")}>
          <SnowCap
            testID="festive-snow-cap-topbar-wide"
            placement="bottom"
            thickness={14}
            mounds={4}
          />
        </If>
      </View>
    );
  }

  // ---- Hero -------------------------------------------------------------

  function heroTitleStyle(): TextStyle {
    const wide = !props.narrow();
    if (!wide) {
      return {
        marginTop: 14,
        fontSize: 38,
        lineHeight: 44,
        fontWeight: 800,
        letterSpacing: -0.76,
        color: C().ink,
      };
    }
    // Both H1 lines are seven CJK glyphs: shrink the type with the copy column
    // so neither line breaks at the narrow end of the wide layout (900–960px).
    const { left } = wideHeroLayout();
    const fontSize = Math.min(62, Math.floor((left - 8) / 7));
    const scale = fontSize / 62;
    return {
      marginTop: 18,
      fontSize,
      lineHeight: Math.round(69 * scale),
      fontWeight: 800,
      letterSpacing: Math.round(-1.55 * scale * 100) / 100,
      color: C().ink,
    };
  }

  function heroCopy() {
    const wide = !props.narrow();
    return (
      <View style={{ paddingTop: wide ? 0 : 24 }}>
        <View
          style={{
            position: "relative",
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            alignSelf: "flex-start",
            height: 32,
            paddingHorizontal: 14,
            borderRadius: 999,
            backgroundColor: C().amberSoft,
          }}
        >
          <View
            style={{
              width: 7,
              height: 7,
              borderRadius: 4,
              backgroundColor: C().amberDeep,
              boxShadow: `0 0 0 4px ${hexToRgba(C().amber, 0.25)}`,
            }}
          />
          <Text style={{ fontSize: 13, fontWeight: 700, color: C().amberInk }}>
            {`周末号外 · ${props.cityName()}`}
          </Text>
          <If when={hasDecoration("snow")}>
            <SnowCap
              testID="festive-snow-cap-hero"
              thickness={5}
              mounds={2}
              style={{ left: 4, right: 4, top: -5 }}
            />
          </If>
        </View>
        <Text
          testID="guest-hero-title"
          role="header"
          accessibilityLevel={1}
          style={heroTitleStyle()}
        >
          {"还没想好去哪？\n"}
          <Text style={{ color: C().amberDeep }}>先抽一个地方。</Text>
        </Text>
        <Text
          style={{
            marginTop: wide ? 18 : 12,
            fontSize: wide ? 17.5 : 15,
            lineHeight: wide ? 31.5 : 25.5,
            color: C().ink2,
            maxWidth: wide ? 500 : undefined,
          }}
        >
          把周末交给一点偶然：抽一个地点，看看那里正在发生的活动，再决定要不要一起去。
        </Text>
        <If when={props.drawn() !== null}>
          <View
            style={{
              marginTop: wide ? 26 : 20,
              flexDirection: "row",
              alignItems: "center",
              flexWrap: "wrap",
              gap: wide ? 18 : 14,
            }}
          >
            <View
              testID="guest-hero-draw"
              role="button"
              disabled={drawDisabled()}
              accessibilityState={{ disabled: drawDisabled() }}
              onPress={props.onDraw}
              style={{
                ...PRESSABLE,
                height: 52,
                paddingHorizontal: 26,
                borderRadius: 999,
                backgroundColor: C().amber,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
                boxShadow: SHADOW_PRIMARY,
              }}
              hoverStyle={HOVER_PRIMARY()}
              activeStyle={ACTIVE_PRIMARY()}
              focusVisibleStyle={FOCUS_RING()}
              disabledStyle={{ opacity: 0.55, boxShadow: "none" }}
            >
              <ShuffleIcon color={C().amberText} />
              <Text style={{ fontSize: 16, fontWeight: 700, color: C().amberText }}>
                帮我选个地方
              </Text>
            </View>
            <View
              testID="guest-hero-hot-link"
              role="button"
              onPress={scrollToHot}
              style={{
                ...PRESSABLE,
                minHeight: 44,
                paddingHorizontal: 6,
                alignItems: "center",
                justifyContent: "center",
                borderRadius: 999,
              }}
              hoverStyle={{ backgroundColor: C().amberSoft }}
              activeStyle={{ opacity: 0.7 }}
              focusVisibleStyle={FOCUS_RING()}
            >
              <Text
                style={{
                  fontSize: wide ? 15 : 13.5,
                  fontWeight: 700,
                  color: C().amberInk,
                }}
              >
                先看看大家在去哪 ↓
              </Text>
            </View>
          </View>
        </If>
        <Text
          style={{
            marginTop: wide ? 12 : 10,
            fontSize: wide ? 13 : 12.5,
            lineHeight: 20,
            color: C().muted,
          }}
        >
          浏览公开地点和活动无需登录
        </Text>
      </View>
    );
  }

  // ---- Cover placeholders ----------------------------------------------

  function coverArt(
    place: LocationPublic,
    options: {
      style: ViewStyle;
      monogramSize: number;
      decorSize: number;
      radius: number;
      compact?: boolean;
      testID?: string;
    },
  ) {
    return (
      <PlaceCover
        place={place}
        testID={options.testID}
        style={options.style}
        monogramSize={options.monogramSize}
        decorSize={options.decorSize}
        radius={options.radius}
        compact={options.compact}
      />
    );
  }

  // ---- Draw panel -------------------------------------------------------

  function deckCardWidth(): number {
    if (!props.narrow()) {
      // Leave room beside the deck for the two rotated back cards inside the
      // panel padding when the panel is at its 372px minimum.
      return Math.min(330, Math.max(216, drawPanelInnerWidth() - 48));
    }
    return Math.min(262, Math.max(216, props.width() - 76));
  }

  function backCardStyle(
    width: number,
    color: string,
    transform: string,
    opacity: number,
  ): ViewStyle {
    return {
      position: "absolute",
      top: 8,
      left: "50%",
      marginLeft: -width / 2,
      width,
      height: 252,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: C().line,
      backgroundColor: color,
      opacity,
      transform,
    };
  }

  function emptyDeck() {
    const width = deckCardWidth();
    return (
      <View style={{ position: "relative", paddingTop: 8, paddingBottom: 12 }}>
        <View
          style={backCardStyle(
            width,
            C().deckBack1,
            "rotate(-7deg) translate(-22px, 8px) scale(0.94)",
            0.92,
          )}
        />
        <View
          style={[
            backCardStyle(
              width,
              C().deckBack2,
              "rotate(6deg) translate(22px, 6px) scale(0.94)",
              0.86,
            ),
            { zIndex: 1 },
          ]}
        />
        <View
          testID="guest-deck"
          style={{
            position: "relative",
            width,
            minHeight: 252,
            alignSelf: "center",
            zIndex: 2,
            borderRadius: 20,
            borderWidth: 1,
            borderColor: C().line,
            backgroundColor: C().card,
            boxShadow: SHADOW_CARD,
            paddingTop: 18,
            paddingBottom: 18,
            paddingHorizontal: props.narrow() ? 20 : 24,
            alignItems: "center",
          }}
        >
          <If when={hasDecoration("tree")}>
            <ChristmasTree
              testID="festive-tree"
              size={props.narrow() ? 40 : 46}
              style={{ position: "absolute", left: 10, top: 8 }}
            />
          </If>
          <If when={hasDecoration("santa")}>
            <SantaLineArt
              testID="festive-santa"
              size={props.narrow() ? 42 : 48}
              style={{ position: "absolute", right: 8, top: 6 }}
            />
          </If>
          <If when={hasDecoration("snow")}>
            <SnowCap testID="festive-snow-cap-deck" thickness={10} mounds={3} />
          </If>
          <CompassIllustration colors={C()} />
          <Text
            style={{
              marginTop: 10,
              fontSize: props.narrow() ? 21 : 22,
              fontWeight: 800,
              letterSpacing: -0.21,
              color: C().ink,
              textAlign: "center",
            }}
          >
            会遇见怎样的风景？
          </Text>
          <If when={!props.placesLoading() && props.places().length > 0}>
            <Text
              style={{
                marginTop: 8,
                maxWidth: 216,
                alignSelf: "center",
                fontSize: 13,
                lineHeight: 21.5,
                color: C().muted,
                textAlign: "center",
              }}
            >
              {`从${props.cityName()}的 ${props.places().length} 个地点里等概率抽一个，不按热度排名。`}
            </Text>
          </If>
          <View
            testID="guest-draw-button"
            role="button"
            disabled={drawDisabled()}
            accessibilityState={{ disabled: drawDisabled() }}
            onPress={() => {
              wantFocus.set(true);
              props.onDraw();
            }}
            style={{
              ...PRESSABLE,
              marginTop: 14,
              width: "100%",
              height: 52,
              borderRadius: 999,
              backgroundColor: C().amber,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              gap: 8,
              boxShadow: SHADOW_PRIMARY,
            }}
            hoverStyle={HOVER_PRIMARY()}
            activeStyle={ACTIVE_PRIMARY()}
            focusVisibleStyle={FOCUS_RING()}
            disabledStyle={{ opacity: 0.55, boxShadow: "none" }}
          >
            <ShuffleIcon color={props.placesLoading() ? C().ink2 : C().amberText} />
            <Text style={{ fontSize: 16, fontWeight: 700, color: C().amberText }}>
              {props.placesLoading() ? "正在加载地点…" : "帮我选个地方"}
            </Text>
          </View>
        </View>
      </View>
    );
  }

  function resultCardWidth(wide: boolean): number {
    if (wide) return drawPanelInnerWidth();
    const width = props.width();
    const container = width >= 600 && width < 900 ? Math.min(width, 560) : width;
    return container - 40 - 34;
  }

  function resultCoverHeight(wide: boolean): number {
    return Math.round((resultCardWidth(wide) * 9) / 16);
  }

  function resultCard(wide: boolean) {
    const coverHeight = resultCoverHeight(wide);
    return (
      <If when={props.drawn()}>
        {(place) => {
          const parts = () => splitGuestDescription(place().description);
          return (
            <View>
              <View style={[{ marginTop: 14 }, resultMotion.style]}>
                <View style={{ position: "relative" }}>
                  <View
                    style={{
                      position: "absolute",
                      top: -14,
                      left: 16,
                      right: 16,
                      height: 28,
                      borderTopLeftRadius: 16,
                      borderTopRightRadius: 16,
                      backgroundColor: C().deckBack1,
                      zIndex: 0,
                    }}
                  />
                  <View
                    testID="guest-result-card"
                    accessibilityLiveRegion="polite"
                    style={{
                      position: "relative",
                      zIndex: 1,
                      backgroundColor: C().card,
                      borderWidth: 1,
                      borderColor: C().line,
                      borderRadius: wide ? 22 : 18,
                      overflow: "hidden",
                      boxShadow: SHADOW_PLACE,
                      flexDirection: "column",
                      alignItems: "stretch",
                    }}
                  >
                    <View style={{ position: "relative", flexShrink: 0 }}>
                      {coverArt(place(), {
                        style: { width: "100%", height: coverHeight },
                        monogramSize: Math.round(coverHeight * 0.5),
                        decorSize: Math.round(coverHeight * 0.6),
                        radius: 0,
                        testID: "guest-result-cover",
                      })}
                      <View
                        style={{
                          position: "absolute",
                          left: 14,
                          top: 14,
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 5,
                          paddingHorizontal: 11,
                          paddingVertical: 5,
                          borderRadius: 999,
                          backgroundColor: hexToRgba(C().card, 0.92),
                        }}
                      >
                        <PinDot colors={C()} />
                        <Text style={{ fontSize: 12, fontWeight: 700, color: C().ink2 }}>
                          {props.cityName()}
                        </Text>
                      </View>
                    </View>
                    <View
                      style={{
                        paddingTop: wide ? 16 : 14,
                        paddingBottom: 16,
                        paddingHorizontal: wide ? 20 : 16,
                        backgroundColor: C().card,
                      }}
                    >
                      <Text
                        testID="guest-result-name"
                        role="header"
                        accessibilityLevel={2}
                        style={{
                          fontSize: wide ? 28 : 24,
                          fontWeight: 800,
                          letterSpacing: wide ? -0.42 : -0.26,
                          lineHeight: wide ? 34 : 30,
                          color: C().ink,
                        }}
                      >
                        {place().name}
                      </Text>
                      <If when={parts().tagline}>
                        {(tagline) => (
                          <Text
                            testID="guest-result-tagline"
                            style={{
                              marginTop: wide ? 3 : 2,
                              fontSize: wide ? 14 : 13.5,
                              fontWeight: 600,
                              lineHeight: wide ? 20 : 19,
                              color: C().ink2,
                            }}
                          >
                            {tagline()}
                          </Text>
                        )}
                      </If>
                      <Text
                        testID="guest-result-desc"
                        style={{
                          marginTop: parts().tagline !== null ? 5 : 6,
                          fontSize: wide ? 15 : 14,
                          fontWeight: 400,
                          lineHeight: wide ? 23 : 22.5,
                          color: C().ink2,
                          numberOfLines: 2,
                          textOverflow: "ellipsis",
                        }}
                      >
                        {parts().desc}
                      </Text>
                      <If when={parts().route}>
                        {(route) => (
                          <View
                            testID="guest-result-route"
                            style={{
                              marginTop: 8,
                              flexDirection: "row",
                              alignItems: "flex-start",
                              gap: 6,
                              borderRadius: 10,
                              paddingVertical: 6,
                              paddingHorizontal: 10,
                              backgroundColor: C().amberSoft,
                            }}
                          >
                            <View style={{ marginTop: 2.5 }}>
                              <RouteIcon color={C().amberInk} />
                            </View>
                            <Text
                              style={{
                                flex: 1,
                                minWidth: 0,
                                fontSize: wide ? 12.5 : 12,
                                lineHeight: 18,
                                fontWeight: 600,
                                color: C().amberInk,
                                numberOfLines: 2,
                                textOverflow: "ellipsis",
                              }}
                            >
                              {route()}
                            </Text>
                          </View>
                        )}
                      </If>
                      <View
                        style={{
                          marginTop: 10,
                          flexDirection: "row",
                          flexWrap: "wrap",
                          alignItems: "center",
                          gap: 6,
                        }}
                      >
                        <View
                          testID="guest-result-count"
                          role="button"
                          hitSlop={8}
                          onPress={() => props.onOpenPlace(place().id)}
                          style={{
                            ...PRESSABLE,
                            height: 26,
                            paddingHorizontal: 10,
                            borderRadius: 999,
                            alignItems: "center",
                            justifyContent: "center",
                            backgroundColor:
                              place().open_activity_count > 0 ? C().amberSoft : "transparent",
                            borderWidth: place().open_activity_count > 0 ? 0 : 1,
                            borderColor: C().line,
                          }}
                          hoverStyle={{ opacity: 0.78 }}
                          activeStyle={{ opacity: 0.65 }}
                          focusVisibleStyle={FOCUS_RING()}
                        >
                          <Text
                            style={{
                              fontSize: 12,
                              fontWeight: 600,
                              color: place().open_activity_count > 0 ? C().amberInk : C().muted,
                            }}
                          >
                            {placeCountText(place())}
                          </Text>
                        </View>
                        <Each of={placeTypeLabels(place())} key={(entry) => entry}>
                          {(label) => (
                            <View
                              style={{
                                height: 26,
                                paddingHorizontal: 10,
                                borderRadius: 999,
                                borderWidth: 1,
                                borderColor: C().line,
                                alignItems: "center",
                                justifyContent: "center",
                                backgroundColor: "transparent",
                              }}
                            >
                              <Text style={{ fontSize: 12, fontWeight: 600, color: C().ink2 }}>
                                {label()}
                              </Text>
                            </View>
                          )}
                        </Each>
                      </View>
                      <View
                        style={{
                          marginTop: 12,
                          flexDirection: "row",
                          gap: 10,
                        }}
                      >
                        <View
                          testID="guest-result-view"
                          role="button"
                          onPress={() => props.onOpenPlace(place().id)}
                          style={{
                            ...PRESSABLE,
                            flex: wide ? 1.2 : 1.45,
                            height: 44,
                            paddingHorizontal: 8,
                            borderRadius: 999,
                            backgroundColor: C().amber,
                            flexDirection: "row",
                            alignItems: "center",
                            justifyContent: "center",
                            gap: 6,
                            boxShadow: SHADOW_PRIMARY,
                          }}
                          hoverStyle={HOVER_PRIMARY()}
                          activeStyle={ACTIVE_PRIMARY()}
                          focusVisibleStyle={FOCUS_RING()}
                        >
                          <Text
                            style={{
                              fontSize: wide ? 13.5 : 14,
                              fontWeight: 700,
                              color: C().amberText,
                            }}
                          >
                            查看地点
                          </Text>
                          <ArrowRightIcon color={C().amberText} />
                        </View>
                        <View
                          testID="guest-result-again"
                          ref={(node) => {
                            againRef = node;
                          }}
                          role="button"
                          disabled={drawDisabled()}
                          accessibilityState={{ disabled: drawDisabled() }}
                          onPress={props.onDraw}
                          style={{
                            ...PRESSABLE,
                            flex: 1,
                            height: 44,
                            paddingHorizontal: 8,
                            borderRadius: 999,
                            borderWidth: 1.5,
                            borderColor: C().line,
                            flexDirection: "row",
                            alignItems: "center",
                            justifyContent: "center",
                            gap: 6,
                            backgroundColor: "transparent",
                          }}
                          hoverStyle={{ backgroundColor: C().amberSoft }}
                          activeStyle={{ opacity: 0.72 }}
                          focusVisibleStyle={FOCUS_RING()}
                          disabledStyle={{ opacity: 0.5 }}
                        >
                          <ShuffleIcon color={C().ink2} />
                          <Text
                            style={{
                              fontSize: wide ? 13.5 : 14,
                              fontWeight: 700,
                              color: C().ink,
                            }}
                          >
                            再抽一个
                          </Text>
                        </View>
                      </View>
                    </View>
                  </View>
                  <If when={hasDecoration("snow")}>
                    <SnowCap testID="festive-snow-cap-result" thickness={10} mounds={3} />
                  </If>
                </View>
              </View>
              <Text
                testID="guest-fair"
                style={{
                  marginTop: wide ? 12 : 10,
                  fontSize: wide ? 12.5 : 12,
                  lineHeight: 19,
                  color: C().muted,
                  textAlign: "center",
                }}
              >
                {props.drawnK() > 0
                  ? `每个地点机会均等，不按热度排名 · 已避开最近 ${props.drawnK()} 个`
                  : "每个地点机会均等，不按热度排名"}
              </Text>
            </View>
          );
        }}
      </If>
    );
  }

  function retryButton(testID: string, onPress: () => void) {
    return (
      <View
        testID={testID}
        role="button"
        hitSlop={6}
        onPress={onPress}
        style={{
          ...PRESSABLE,
          height: 36,
          paddingHorizontal: 16,
          borderRadius: 999,
          borderWidth: 1.5,
          borderColor: C().line,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "transparent",
        }}
        hoverStyle={{ backgroundColor: C().amberSoft }}
        activeStyle={{ opacity: 0.72 }}
        focusVisibleStyle={FOCUS_RING()}
      >
        <Text style={{ fontSize: 13, fontWeight: 700, color: C().ink }}>重试</Text>
      </View>
    );
  }

  function drawPanel() {
    const wide = !props.narrow();
    return (
      <View
        testID="guest-draw"
        style={{
          position: "relative",
          marginTop: wide ? 0 : 20,
          backgroundColor: C().bgSoft,
          borderWidth: 1,
          borderColor: C().line,
          borderRadius: wide ? 26 : 22,
          padding: wide ? 20 : 16,
        }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            marginBottom: wide ? 14 : 12,
            paddingHorizontal: wide ? 4 : 0,
          }}
        >
          <Text
            testID="guest-draw-title"
            role="header"
            accessibilityLevel={2}
            style={{
              fontSize: wide ? 18 : 17,
              fontWeight: 800,
              letterSpacing: -0.18,
              color: C().ink,
            }}
          >
            下一站，交给一点偶然
          </Text>
          <If when={!props.placesLoading() && props.placesError() === null}>
            <Text
              testID="guest-draw-count"
              style={{ fontSize: wide ? 12.5 : 12, color: C().muted, flexShrink: 0 }}
            >
              {`${props.cityName()} · ${props.places().length} 个地点`}
            </Text>
          </If>
        </View>

        <If when={props.placesError() !== null}>
          <View style={{ alignItems: "flex-start", gap: 12, paddingVertical: 8 }}>
            <Text testID="guest-places-error" style={{ fontSize: 14, color: C().pinkInk }}>
              {props.placesError() ?? ""}
            </Text>
            {retryButton("guest-places-retry", props.onRetryPlaces)}
          </View>
        </If>

        <If when={props.placesError() === null}>
          <If when={props.drawn() !== null}>{resultCard(wide)}</If>
          <If when={props.drawn() === null}>
            <If when={props.placesLoading() || props.places().length > 0}>
              {emptyDeck()}
              <Text
                style={{
                  marginTop: wide ? 12 : 14,
                  fontSize: wide ? 12.5 : 12,
                  lineHeight: 19,
                  color: C().muted,
                  textAlign: "center",
                }}
              >
                抽完可以「再抽一个」，会避开你刚抽到的地点
              </Text>
            </If>
            <If when={!props.placesLoading() && props.places().length === 0}>
              <Text
                testID="guest-places-empty"
                style={{
                  paddingVertical: 20,
                  fontSize: 14,
                  lineHeight: 1.7,
                  color: C().muted,
                  textAlign: "center",
                }}
              >
                {`${props.cityName()}还没有公开地点，过几天再来看看。`}
              </Text>
            </If>
          </If>
        </If>
        <If when={hasDecoration("snow")}>
          <SnowCap testID="festive-snow-cap-draw" thickness={wide ? 12 : 10} mounds={3} />
        </If>
      </View>
    );
  }

  // ---- Hot activities ---------------------------------------------------

  function activityRow(item: ActivityPublic, index: number, last: boolean, wide: boolean) {
    const { day, time } = splitActivityTime(item);
    const meta = `${item.primary_location.name} · ${hostCredit(item.host.nickname)}`;
    const rowStyle: ViewStyle = wide
      ? {
          ...PRESSABLE,
          flexDirection: "row",
          alignItems: "center",
          gap: 18,
          backgroundColor: index === 0 ? C().bgSoft : C().card,
          borderWidth: 1,
          borderColor: index === 0 ? C().amberBorder : C().line,
          borderRadius: 18,
          paddingVertical: 16,
          paddingHorizontal: 20,
          boxShadow: SHADOW_ACTIVITY_WIDE,
        }
      : {
          ...PRESSABLE,
          flexDirection: "row",
          gap: 14,
          paddingVertical: 14,
          paddingHorizontal: 8,
          marginHorizontal: -8,
          borderBottomWidth: last ? 0 : 1,
          borderBottomColor: C().line,
        };
    return (
      <View
        testID={`guest-activity-${item.id}`}
        role="button"
        onPress={() => props.onOpenActivity(item.id)}
        style={rowStyle}
        hoverStyle={
          wide
            ? { backgroundColor: C().card, borderColor: C().amberBorder }
            : { backgroundColor: C().amberSoft, borderRadius: 14 }
        }
        activeStyle={{ opacity: 0.82 }}
        focusVisibleStyle={FOCUS_RING()}
      >
        <View style={{ width: wide ? 84 : 76, flexShrink: 0, paddingTop: wide ? 0 : 2 }}>
          <Text style={{ fontSize: wide ? 16 : 15, fontWeight: 800, color: C().ink }}>{day}</Text>
          <Text
            style={{
              marginTop: 2,
              fontSize: wide ? 13.5 : 13,
              fontWeight: 600,
              color: C().ink2,
            }}
          >
            {time}
          </Text>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text
            style={{
              fontSize: wide ? 19 : 17.5,
              fontWeight: 800,
              letterSpacing: wide ? -0.19 : -0.175,
              lineHeight: wide ? 25 : 24,
              color: C().ink,
            }}
          >
            {item.title}
          </Text>
          <Text style={{ marginTop: 4, fontSize: wide ? 13.5 : 13, color: C().muted }}>{meta}</Text>
          <View
            style={{
              marginTop: wide ? 8 : 9,
              alignSelf: "flex-start",
              height: 26,
              paddingHorizontal: 10,
              borderRadius: 999,
              backgroundColor: C().pink,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text style={{ fontSize: 12, fontWeight: 600, color: C().pinkInk }}>
              {spotsLabel(item.going_count, item.capacity, item.spots_left)}
            </Text>
          </View>
        </View>
      </View>
    );
  }

  function activitiesForDisplay(): ActivityPublic[] {
    const all = props.activities();
    return isActivitiesExpanded() ? all : pickHotActivities(all, 3);
  }

  function hotActivitiesSection() {
    const wide = !props.narrow();
    return (
      <View
        testID="guest-hot-activities"
        ref={(node) => {
          hotRef = node;
        }}
        style={{
          marginTop: props.narrow() ? 30 : 0,
          flex: 1,
          minWidth: 0,
        }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "baseline",
            justifyContent: "space-between",
            gap: 12,
          }}
        >
          <Text
            testID="guest-activities-title"
            role="header"
            accessibilityLevel={2}
            style={{
              fontSize: wide ? 26 : 24,
              fontWeight: 800,
              letterSpacing: wide ? -0.26 : -0.24,
              color: C().ink,
            }}
          >
            {isActivitiesExpanded() ? "全部活动" : "热门活动"}
          </Text>
          <If when={props.activities().length > 3}>
            <View
              testID="guest-activities-toggle"
              role="button"
              hitSlop={8}
              onPress={props.onToggleActivities}
              style={{
                ...PRESSABLE,
                minHeight: 44,
                paddingHorizontal: 4,
                alignItems: "center",
                justifyContent: "center",
                borderRadius: 999,
              }}
              hoverStyle={{ opacity: 0.7 }}
              activeStyle={{ opacity: 0.55 }}
              focusVisibleStyle={FOCUS_RING()}
            >
              <Text
                style={{
                  fontSize: wide ? 14 : 13.5,
                  fontWeight: 700,
                  color: C().amberInk,
                }}
              >
                {isActivitiesExpanded() ? "收起" : "全部活动 →"}
              </Text>
            </View>
          </If>
        </View>
        <If when={!isActivitiesExpanded()}>
          <Text
            style={{
              marginTop: 6,
              fontSize: wide ? 14 : 13.5,
              color: C().muted,
            }}
          >
            这几天大家报名最多的几场，都还空着位
          </Text>
        </If>

        <If when={props.activitiesLoading()}>
          <Text
            testID="guest-activities-loading"
            style={{ marginTop: 14, fontSize: 13.5, color: C().muted }}
          >
            加载中…
          </Text>
        </If>

        <If when={!props.activitiesLoading() && props.activitiesError() !== null}>
          <View style={{ marginTop: 14, alignItems: "flex-start", gap: 12 }}>
            <Text testID="guest-activities-error" style={{ fontSize: 14, color: C().pinkInk }}>
              {props.activitiesError() ?? ""}
            </Text>
            {retryButton("guest-activities-retry", props.onRetryActivities)}
          </View>
        </If>

        <If
          when={
            !props.activitiesLoading() &&
            props.activitiesError() === null &&
            props.activities().length === 0
          }
        >
          <Text
            testID="guest-activities-empty"
            style={{
              marginTop: 14,
              fontSize: 14,
              lineHeight: 23.8,
              color: C().muted,
            }}
          >
            这几天还没有可加入的活动，先去地点看看，或者登录后发起一场。
          </Text>
        </If>

        <If
          when={
            !props.activitiesLoading() &&
            props.activitiesError() === null &&
            props.activities().length > 0
          }
        >
          <View
            role="list"
            style={
              wide
                ? { marginTop: 16, gap: 12 }
                : { marginTop: 14, borderTopWidth: 1, borderTopColor: C().line }
            }
          >
            <Each of={activitiesForDisplay()} key={(entry) => entry.id}>
              {(entry, index) => {
                const item = entry();
                const list = activitiesForDisplay();
                return activityRow(item, index(), index() === list.length - 1, wide);
              }}
            </Each>
          </View>
        </If>
      </View>
    );
  }

  // ---- Hot places -------------------------------------------------------

  function placeRow(item: LocationPublic, last: boolean, wide: boolean) {
    const countText = placeCountText(item);
    const hasOpen = item.open_activity_count > 0;
    const rowStyle: ViewStyle = wide
      ? {
          ...PRESSABLE,
          flexDirection: "row",
          alignItems: "center",
          gap: 16,
          paddingVertical: 14,
          borderBottomWidth: last ? 0 : 1,
          borderBottomColor: C().line2,
        }
      : {
          ...PRESSABLE,
          flexDirection: "row",
          alignItems: "center",
          gap: 14,
          paddingVertical: 14,
          paddingHorizontal: 8,
          marginHorizontal: -8,
          borderBottomWidth: last ? 0 : 1,
          borderBottomColor: C().line,
        };
    return (
      <View
        testID={`guest-place-${item.id}`}
        role="button"
        onPress={() => props.onOpenPlace(item.id)}
        style={rowStyle}
        hoverStyle={
          wide
            ? { backgroundColor: C().card, borderRadius: 12 }
            : { backgroundColor: C().amberSoft, borderRadius: 14 }
        }
        activeStyle={{ opacity: 0.82 }}
        focusVisibleStyle={FOCUS_RING()}
      >
        <View style={{ flexShrink: 0 }}>
          {coverArt(item, {
            style: wide
              ? { width: 108, height: 78, borderWidth: 1, borderColor: C().line }
              : { width: 92, height: 68, borderWidth: 1, borderColor: C().line },
            monogramSize: wide ? 44 : 38,
            decorSize: wide ? 58 : 50,
            radius: 12,
            compact: true,
          })}
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text
            style={{
              fontSize: wide ? 18 : 17,
              fontWeight: 800,
              lineHeight: wide ? 24 : 23,
              color: C().ink,
            }}
          >
            {item.name}
          </Text>
          <Text
            style={{
              marginTop: 3,
              fontSize: wide ? 13 : 12.5,
              lineHeight: wide ? 19.5 : 18.75,
              color: C().muted,
            }}
          >
            {item.description}
          </Text>
          <Text
            style={{
              marginTop: 6,
              fontSize: wide ? 12.5 : 12,
              fontWeight: hasOpen ? 700 : 600,
              color: hasOpen ? C().amberInk : C().muted,
            }}
          >
            {countText}
          </Text>
        </View>
        <View
          style={{
            width: wide ? 32 : 30,
            height: wide ? 32 : 30,
            borderRadius: 999,
            borderWidth: 1,
            borderColor: C().line,
            alignItems: "center",
            justifyContent: "center",
            flexShrink: 0,
          }}
        >
          <ArrowRightIcon color={C().ink2} />
        </View>
      </View>
    );
  }

  function placesForDisplay(): LocationPublic[] {
    const all = props.places();
    return isPlacesExpanded() ? all : pickHotPlaces(all, 3);
  }

  function hotPlacesSection() {
    const wide = !props.narrow();
    return (
      <View
        testID="guest-hot-places"
        style={{
          marginTop: props.narrow() ? 30 : 0,
          flex: 1,
          minWidth: 0,
        }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "baseline",
            justifyContent: "space-between",
            gap: 12,
          }}
        >
          <Text
            testID="guest-places-title"
            role="header"
            accessibilityLevel={2}
            style={{
              fontSize: wide ? 26 : 24,
              fontWeight: 800,
              letterSpacing: wide ? -0.26 : -0.24,
              color: C().ink,
            }}
          >
            {isPlacesExpanded() ? "全部地点" : "热门地点"}
          </Text>
          <If when={props.places().length > 3}>
            <View
              testID="guest-places-toggle"
              role="button"
              hitSlop={8}
              onPress={props.onTogglePlaces}
              style={{
                ...PRESSABLE,
                minHeight: 44,
                paddingHorizontal: 4,
                alignItems: "center",
                justifyContent: "center",
                borderRadius: 999,
              }}
              hoverStyle={{ opacity: 0.7 }}
              activeStyle={{ opacity: 0.55 }}
              focusVisibleStyle={FOCUS_RING()}
            >
              <Text
                style={{
                  fontSize: wide ? 14 : 13.5,
                  fontWeight: 700,
                  color: C().amberInk,
                }}
              >
                {isPlacesExpanded() ? "收起" : "全部地点 →"}
              </Text>
            </View>
          </If>
        </View>
        <If when={!isPlacesExpanded()}>
          <Text
            style={{
              marginTop: 6,
              fontSize: wide ? 14 : 13.5,
              color: C().muted,
            }}
          >
            可加入的活动最多的地方
          </Text>
        </If>

        <If when={props.placesLoading() && props.places().length === 0}>
          <Text
            testID="guest-places-list-loading"
            style={{ marginTop: 14, fontSize: 13.5, color: C().muted }}
          >
            加载中…
          </Text>
        </If>

        <If when={props.placesError() !== null}>
          <View style={{ marginTop: 14, alignItems: "flex-start", gap: 12 }}>
            <Text testID="guest-hot-places-error" style={{ fontSize: 14, color: C().pinkInk }}>
              {props.placesError() ?? ""}
            </Text>
            {retryButton("guest-hot-places-retry", props.onRetryPlaces)}
          </View>
        </If>

        <If
          when={
            !props.placesLoading() && props.placesError() === null && props.places().length === 0
          }
        >
          <Text
            testID="guest-hot-places-empty"
            style={{ marginTop: 14, fontSize: 14, color: C().muted }}
          >
            还没有地点
          </Text>
        </If>

        <If
          when={
            !(props.placesLoading() && props.places().length === 0) &&
            props.placesError() === null &&
            props.places().length > 0
          }
        >
          <View
            role="list"
            style={
              wide
                ? {
                    position: "relative",
                    marginTop: 16,
                    backgroundColor: C().card,
                    borderWidth: 1,
                    borderColor: C().line,
                    borderRadius: 18,
                    paddingHorizontal: 20,
                    paddingVertical: 4,
                    boxShadow: SHADOW_CARD,
                  }
                : {
                    position: "relative",
                    marginTop: 14,
                    borderTopWidth: 1,
                    borderTopColor: C().line,
                  }
            }
          >
            <If when={hasDecoration("snow")}>
              <SnowCap testID="festive-snow-cap-places" thickness={9} mounds={3} />
            </If>
            <Each of={placesForDisplay()} key={(entry) => entry.id}>
              {(entry, index) => {
                const item = entry();
                const list = placesForDisplay();
                return placeRow(item, index() === list.length - 1, wide);
              }}
            </Each>
          </View>
        </If>
      </View>
    );
  }

  // ---- Sign-in guide + footer ------------------------------------------

  function joinBanner() {
    const wide = !props.narrow();
    const buttonHeight = wide ? 52 : 44;
    const buttonFont = wide ? 16 : 14;
    return (
      <View
        testID="guest-join"
        style={[
          { position: "relative" },
          wide
            ? {
                marginTop: 44,
                backgroundColor: C().amberSoft,
                borderWidth: 1,
                borderColor: C().amberBorder,
                borderRadius: 26,
                paddingVertical: 30,
                paddingHorizontal: 36,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 32,
              }
            : {
                marginTop: 34,
                backgroundColor: C().amberSoft,
                borderWidth: 1,
                borderColor: C().amberBorder,
                borderRadius: 22,
                paddingTop: 22,
                paddingBottom: 18,
                paddingHorizontal: 18,
              },
        ]}
      >
        <View style={{ flexGrow: wide ? 1 : 0, flexShrink: 1, minWidth: 0 }}>
          <Text
            testID="guest-join-title"
            role="header"
            accessibilityLevel={2}
            style={{
              fontSize: wide ? 29 : 24,
              fontWeight: 800,
              letterSpacing: wide ? -0.435 : -0.24,
              color: C().ink,
            }}
          >
            想加入？先认个门。
          </Text>
          <Text
            style={{
              marginTop: 8,
              fontSize: wide ? 15 : 14,
              lineHeight: wide ? 25.5 : 23.8,
              color: C().ink2,
              maxWidth: wide ? 640 : undefined,
            }}
          >
            登录后可以加入活动、发起自己的行程、和同行者聊天。只是逛逛的话，不用登录。
          </Text>
          <Text
            style={{
              marginTop: wide ? 10 : 12,
              fontSize: 12.5,
              lineHeight: 20,
              color: C().muted,
            }}
          >
            登录后进入你的「发现」页：行程、消息都在那里。
          </Text>
        </View>
        <View
          style={{
            marginTop: wide ? 0 : 16,
            flexDirection: "row",
            gap: 10,
            flexShrink: 0,
          }}
        >
          <View
            testID="guest-join-login"
            role="button"
            onPress={props.onLogin}
            style={
              wide
                ? {
                    ...PRESSABLE,
                    height: buttonHeight,
                    paddingHorizontal: 28,
                    borderRadius: 999,
                    backgroundColor: C().amber,
                    alignItems: "center",
                    justifyContent: "center",
                    boxShadow: SHADOW_PRIMARY,
                  }
                : {
                    ...PRESSABLE,
                    flex: 1,
                    height: buttonHeight,
                    borderRadius: 999,
                    backgroundColor: C().amber,
                    alignItems: "center",
                    justifyContent: "center",
                    boxShadow: SHADOW_PRIMARY,
                  }
            }
            hoverStyle={HOVER_PRIMARY()}
            activeStyle={ACTIVE_PRIMARY()}
            focusVisibleStyle={FOCUS_RING()}
          >
            <Text style={{ fontSize: buttonFont, fontWeight: 700, color: C().amberText }}>
              登录
            </Text>
          </View>
          <View
            testID="guest-join-register"
            role="button"
            onPress={props.onRegister}
            style={
              wide
                ? {
                    ...PRESSABLE,
                    height: buttonHeight,
                    paddingHorizontal: 26,
                    borderRadius: 999,
                    borderWidth: 1.5,
                    borderColor: C().line,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: "transparent",
                  }
                : {
                    ...PRESSABLE,
                    flex: 1,
                    height: buttonHeight,
                    borderRadius: 999,
                    borderWidth: 1.5,
                    borderColor: C().line,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: "transparent",
                  }
            }
            hoverStyle={{ backgroundColor: C().amberSoft }}
            activeStyle={{ opacity: 0.72 }}
            focusVisibleStyle={FOCUS_RING()}
          >
            <Text style={{ fontSize: buttonFont, fontWeight: 700, color: C().ink }}>
              注册新账号
            </Text>
          </View>
        </View>
        <If when={hasDecoration("snow")}>
          <SnowCap testID="festive-snow-cap-join" thickness={11} mounds={3} />
        </If>
      </View>
    );
  }

  function footer() {
    const wide = !props.narrow();
    const pillBase: ViewStyle = {
      ...PRESSABLE,
      height: 44,
      paddingHorizontal: wide ? 18 : 14,
      borderRadius: 999,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
    };
    return (
      <View
        testID="guest-footer"
        style={{
          marginTop: wide ? 52 : 40,
          paddingTop: wide ? 34 : 26,
          paddingBottom: wide ? 44 : 40,
          paddingHorizontal: wide ? 4 : 2,
          borderTopWidth: 1,
          borderTopColor: C().line,
        }}
      >
        <View
          style={{
            flexDirection: wide ? "row" : "column",
            alignItems: wide ? "flex-end" : "flex-start",
            justifyContent: "space-between",
            gap: wide ? 24 : 0,
          }}
        >
          <View style={{ flexGrow: wide ? 1 : 0, flexShrink: 1, minWidth: 0 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: wide ? 10 : 9 }}>
              <BrandMark testID="guest-footer-mark" size={wide ? 36 : 30} />
              <Text
                testID="guest-footer-brand"
                style={{
                  fontSize: wide ? 22 : 19,
                  fontWeight: 800,
                  letterSpacing: -0.3,
                  color: C().ink,
                }}
              >
                GoMate
              </Text>
            </View>
            <Text
              testID="guest-footer-slogan"
              style={{
                marginTop: wide ? 10 : 8,
                fontSize: wide ? 14.5 : 13.5,
                lineHeight: wide ? 24 : 22,
                color: C().ink2,
                letterSpacing: 0.1,
              }}
            >
              发现有趣的地方，找到同行的人。
            </Text>
          </View>
          <View
            style={{
              marginTop: wide ? 0 : 18,
              width: wide ? undefined : "100%",
              flexDirection: "row",
              alignItems: "center",
              gap: 10,
              flexShrink: 0,
            }}
          >
            <If when={wide}>
              <View
                testID="guest-about-link"
                role="button"
                onPress={props.onAbout}
                style={[
                  pillBase,
                  {
                    backgroundColor: "transparent",
                    borderWidth: 1,
                    borderColor: C().line,
                  },
                ]}
                hoverStyle={{ backgroundColor: C().amberSoft }}
                activeStyle={{ opacity: 0.72 }}
                focusVisibleStyle={FOCUS_RING()}
              >
                <Text style={{ fontSize: 14, fontWeight: 700, color: C().ink2 }}>关于我们</Text>
                <FooterArrowRightIcon color={C().ink2} />
              </View>
            </If>
            <View
              testID="guest-back-to-top"
              role="button"
              onPress={scrollToTop}
              style={[
                pillBase,
                {
                  width: wide ? undefined : "100%",
                  backgroundColor: C().amberSoft,
                  borderWidth: 1,
                  borderColor: C().amberBorder,
                },
              ]}
              hoverStyle={{ backgroundColor: C().amberBorder }}
              activeStyle={{ opacity: 0.72 }}
              focusVisibleStyle={FOCUS_RING()}
            >
              <Text style={{ fontSize: 14, fontWeight: 700, color: C().amberInk }}>回到顶部</Text>
              <FooterArrowUpIcon color={C().amberInk} />
            </View>
          </View>
        </View>
        <View
          style={{
            marginTop: wide ? 26 : 20,
            paddingTop: wide ? 16 : 14,
            borderTopWidth: 1,
            borderTopColor: C().line2,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <Text
            testID="guest-footer-copy"
            style={{ fontSize: 12.5, color: C().muted, letterSpacing: 0.2 }}
          >
            © 2026 GoMate 版权所有
          </Text>
          <If when={props.festiveCampaign?.() === true && props.onToggleFestive !== undefined}>
            <View
              testID="guest-festive-toggle"
              role="button"
              onPress={props.onToggleFestive}
              style={{
                ...PRESSABLE,
                minHeight: 44,
                paddingHorizontal: 4,
                alignItems: "center",
                justifyContent: "center",
              }}
              hoverStyle={{ backgroundColor: C().amberSoft }}
              activeStyle={{ opacity: 0.7 }}
              focusVisibleStyle={FOCUS_RING()}
            >
              <Text
                style={{
                  fontSize: 12.5,
                  fontWeight: 700,
                  color: C().amberInk,
                  textDecorationLine: "underline",
                }}
              >
                {props.festiveOn?.() === false ? "开启节日装饰" : "关闭节日装饰"}
              </Text>
            </View>
          </If>
        </View>
      </View>
    );
  }

  // ---- Page -------------------------------------------------------------

  return (
    <View testID="guest-home" style={{ position: "relative", flex: 1, backgroundColor: C().bg }}>
      <If when={props.narrow()}>
        <View testID="guest-home-narrow" style={{ flex: 1 }}>
          {topbarNarrow()}
          <Scroll
            testID="guest-scroll"
            ref={(node) => {
              scrollRef = node;
            }}
            style={{ flex: 1 }}
          >
            <View style={narrowContainerStyle()}>
              {heroCopy()}
              {drawPanel()}
              {hotActivitiesSection()}
              {hotPlacesSection()}
              {joinBanner()}
              {footer()}
            </View>
          </Scroll>
        </View>
      </If>
      <If when={!props.narrow()}>
        <View testID="guest-home-wide" style={{ flex: 1 }}>
          {topbarWide()}
          <Scroll
            testID="guest-scroll"
            ref={(node) => {
              scrollRef = node;
            }}
            style={{ flex: 1 }}
          >
            <View style={wideContainerStyle()}>
              <View
                style={{
                  paddingTop: 46,
                  paddingBottom: 40,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: wideHeroLayout().gap,
                }}
              >
                <View style={{ width: wideHeroLayout().left, flexShrink: 0 }}>{heroCopy()}</View>
                <View style={{ flex: 1, minWidth: 0 }}>{drawPanel()}</View>
              </View>
              <View
                style={{ marginTop: 12, flexDirection: "row", alignItems: "flex-start", gap: 48 }}
              >
                <View style={{ flex: 1.08, minWidth: 0 }}>{hotActivitiesSection()}</View>
                <View style={{ flex: 0.92, minWidth: 0 }}>{hotPlacesSection()}</View>
              </View>
              {joinBanner()}
              {footer()}
            </View>
          </Scroll>
        </View>
      </If>
      <If when={hasDecoration("snow")}>
        <SnowDrift testID="festive-snow-drift-guest" height={26} />
      </If>
    </View>
  );
}
