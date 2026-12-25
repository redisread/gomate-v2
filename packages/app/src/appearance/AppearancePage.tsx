/**
 * Settings › Appearance (#58, full version in #60): festive campaign status and
 * switch, the four user palettes × light/dark picker, and the festive
 * decorations switch. Every choice applies immediately and is persisted by
 * the app (account PATCH when signed in, local cache for guests).
 */

import { Text, View, windowSize } from "nsh";
import type { AppearanceMode } from "./appearance";
import { SnowCap, SnowDrift } from "./festive";
import type { AppearanceCampaign } from "./appearance-campaigns";
import { campaignEndLabel } from "./appearance";
import {
  APPEARANCE_THEME_OPTIONS,
  DEFAULT_THEME_ID,
  THEME_TOKENS,
  type AppearanceThemeOption,
  type AppearanceThemeId,
} from "./themes";

export interface AppearancePageProps {
  campaign: AppearanceCampaign | null;
  festiveOn: boolean;
  theme: AppearanceThemeId;
  mode: AppearanceMode;
  syncError: string | null;
  onBack: () => void;
  onToggleFestive: (enabled: boolean) => void;
  onSelectTheme: (theme: AppearanceThemeId) => void;
  onSelectMode: (mode: AppearanceMode) => void;
}

interface ModeOption {
  id: AppearanceMode;
  label: string;
}

const MODE_OPTIONS: readonly ModeOption[] = [
  { id: "system", label: "跟随系统" },
  { id: "light", label: "浅色" },
  { id: "dark", label: "深色" },
];

function ThemeOption(props: {
  option: AppearanceThemeOption;
  selected: boolean;
  onSelect: (theme: AppearanceThemeId) => void;
}) {
  const preview = THEME_TOKENS[props.option.id].cssVars.light;
  const isDefault = props.option.id === DEFAULT_THEME_ID;
  return (
    <View
      testID={`appearance-theme-${props.option.id}`}
      role="radio"
      accessibilityLabel={`${props.option.label}，${props.option.tagline}${
        isDefault ? "，默认" : ""
      }`}
      accessibilityState={{ selected: props.selected, checked: props.selected }}
      onPress={() => props.onSelect(props.option.id)}
      class={
        props.selected
          ? "min-h-[64px] flex-row items-center gap-3 rounded-(--radius-field) border-2 border-primary bg-(--amber-soft) px-3 py-2.5 active:opacity-90"
          : "min-h-[64px] flex-row items-center gap-3 rounded-(--radius-field) border-2 border-border bg-card px-3 py-2.5 active:bg-(--amber-soft)"
      }
    >
      <View
        testID={`appearance-theme-swatch-${props.option.id}`}
        style={{
          width: 44,
          height: 44,
          borderRadius: 14,
          backgroundColor: preview["background"],
          borderWidth: 1,
          borderColor: preview["border"],
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <View
          style={{
            width: 18,
            height: 18,
            borderRadius: 9,
            backgroundColor: preview["primary"],
          }}
        />
      </View>
      <View class="min-w-0 flex-1 gap-0.5">
        <View class="flex-row items-center gap-1.5">
          <Text class="text-[15px] font-semibold text-foreground">{props.option.label}</Text>
          <If when={isDefault}>
            <Text
              testID="appearance-theme-default"
              class="rounded-(--radius-chip) bg-muted px-1.5 text-[11px] font-semibold text-muted-foreground"
            >
              默认
            </Text>
          </If>
        </View>
        <Text class="text-[13px] text-muted-foreground">{props.option.tagline}</Text>
      </View>
      <If when={props.selected}>
        <View
          testID={`appearance-theme-check-${props.option.id}`}
          class="h-5 w-5 items-center justify-center rounded-full bg-primary"
        >
          <Text class="text-[12px] font-bold text-primary-foreground">✓</Text>
        </View>
      </If>
    </View>
  );
}

function ModeOptionView(props: {
  option: ModeOption;
  selected: boolean;
  onSelect: (mode: AppearanceMode) => void;
}) {
  return (
    <View
      testID={`appearance-mode-${props.option.id}`}
      role="radio"
      accessibilityLabel={props.option.label}
      accessibilityState={{ selected: props.selected, checked: props.selected }}
      onPress={() => props.onSelect(props.option.id)}
      class={
        props.selected
          ? "min-h-[48px] flex-1 items-center justify-center rounded-(--radius-chip) bg-primary px-2 py-2 active:opacity-90"
          : "min-h-[48px] flex-1 items-center justify-center rounded-(--radius-chip) border border-border bg-card px-2 py-2 active:bg-(--amber-soft)"
      }
    >
      <Text
        class={
          props.selected
            ? "text-[14px] font-bold text-primary-foreground"
            : "text-[14px] font-semibold text-(--ink-2)"
        }
      >
        {props.option.label}
      </Text>
    </View>
  );
}

export function AppearancePage(props: AppearancePageProps) {
  const twoColumns = (): boolean => windowSize().width >= 600;
  return (
    <View testID="appearance-page" class="w-full max-w-[560px] self-center gap-4">
      <View
        testID="appearance-back"
        role="button"
        onPress={props.onBack}
        class="min-h-11 self-start justify-center px-1"
      >
        <Text class="text-sm text-muted-foreground">‹ 返回</Text>
      </View>

      <View class="gap-1 px-1">
        <Text testID="appearance-breadcrumb" class="text-xs text-muted-foreground">
          设置 › 外观
        </Text>
        <Text
          testID="appearance-title"
          role="header"
          accessibilityLevel={1}
          class="text-2xl font-extrabold tracking-tight text-foreground"
        >
          外观
        </Text>
      </View>

      <If when={props.campaign !== null}>
        <View
          testID="appearance-campaign"
          class="gap-1.5 rounded-(--radius-card) border border-(--amber-border) bg-(--amber-soft) p-4"
        >
          <Text class="text-[15px] font-bold text-(--amber-ink)">
            {`当前：${props.campaign?.title ?? ""} · 至 ${
              props.campaign === null ? "" : campaignEndLabel(props.campaign)
            }`}
          </Text>
          <Text class="text-[13px] leading-snug text-(--ink-2)">
            节日期间会自动换上限定配色和小装饰；如果想早点切回平时，关掉下方开关就行，节日结束后也会自动恢复。
          </Text>
        </View>
      </If>

      <View style={{ position: "relative" }}>
        <View
          testID="appearance-theme-card"
          class="overflow-hidden rounded-(--radius-card) border border-border bg-card shadow-card"
        >
          <View class="gap-1 border-b border-(--line-2) px-4 pb-2 pt-4">
            <Text class="text-[13px] font-bold text-(--ink-2)">主题配色</Text>
          </View>
          <View
            testID="appearance-theme-group"
            role="radiogroup"
            accessibilityLabel="主题配色"
            class="flex-row flex-wrap gap-3 p-4"
          >
            <Each of={APPEARANCE_THEME_OPTIONS} key={(option) => option.id}>
              {(entry) => {
                const option = entry();
                return (
                  <View style={{ flexGrow: 1, flexBasis: twoColumns() ? "45%" : "100%" }}>
                    <ThemeOption
                      option={option}
                      selected={props.theme === option.id}
                      onSelect={props.onSelectTheme}
                    />
                  </View>
                );
              }}
            </Each>
          </View>
        </View>
        <If when={props.campaign !== null && props.festiveOn}>
          <SnowCap testID="festive-snow-cap-appearance" thickness={10} mounds={3} />
          <SnowDrift testID="festive-snow-drift-appearance" height={12} />
        </If>
      </View>

      <View
        testID="appearance-mode-card"
        class="overflow-hidden rounded-(--radius-card) border border-border bg-card shadow-card"
      >
        <View class="gap-1 border-b border-(--line-2) px-4 pb-2 pt-4">
          <Text class="text-[13px] font-bold text-(--ink-2)">深浅色</Text>
        </View>
        <View
          testID="appearance-mode-group"
          role="radiogroup"
          accessibilityLabel="深浅色"
          class="flex-row gap-2 p-4"
        >
          <Each of={MODE_OPTIONS} key={(option) => option.id}>
            {(entry) => {
              const option = entry();
              return (
                <ModeOptionView
                  option={option}
                  selected={props.mode === option.id}
                  onSelect={props.onSelectMode}
                />
              );
            }}
          </Each>
        </View>
        <View class="border-t border-(--line-2) px-4 py-3">
          <Text class="text-[13px] leading-snug text-muted-foreground">
            选「跟随系统」，就会跟着手机或电脑的日夜模式自动切换。
          </Text>
        </View>
      </View>

      <View class="overflow-hidden rounded-(--radius-card) border border-border bg-card shadow-card">
        <View class="gap-1 border-b border-(--line-2) px-4 pb-2 pt-4">
          <Text class="text-[13px] font-bold text-(--ink-2)">外观</Text>
        </View>
        <View
          testID="appearance-festive-toggle"
          role="switch"
          accessibilityLabel="节日装饰"
          accessibilityState={{ checked: props.festiveOn }}
          onPress={() => props.onToggleFestive(!props.festiveOn)}
          class="min-h-[60px] flex-row items-center justify-between gap-3 px-4 py-3.5 active:bg-(--amber-soft)"
        >
          <View class="min-w-0 flex-1 gap-0.5">
            <Text class="text-[15px] font-semibold text-foreground">节日装饰</Text>
            <Text testID="appearance-festive-state" class="text-[13px] text-muted-foreground">
              {props.festiveOn ? "已开启" : "已关闭"}
            </Text>
          </View>
          <View
            class={
              props.festiveOn
                ? "h-7 w-12 flex-row items-center justify-end rounded-full border-[1.5px] border-foreground bg-primary p-[3px]"
                : "h-7 w-12 flex-row items-center justify-start rounded-full border-[1.5px] border-(--input) bg-muted p-[3px]"
            }
          >
            <View class="h-[19px] w-[19px] rounded-full border-[1.5px] border-foreground bg-card" />
          </View>
        </View>
        <View class="border-t border-(--line-2) px-4 py-3">
          <Text class="text-[13px] leading-snug text-muted-foreground">
            开启后会在节日期间悄悄下点雪、换上氛围配色；关掉就立刻回到你选的主题，我们也会记住你的偏好。
          </Text>
        </View>
      </View>

      <If when={props.syncError !== null}>
        <Text testID="appearance-sync-hint" class="px-1 text-[13px] leading-snug text-destructive">
          {`暂时没同步到云端，已先在这台设备上生效：${props.syncError ?? ""}`}
        </Text>
      </If>
    </View>
  );
}
