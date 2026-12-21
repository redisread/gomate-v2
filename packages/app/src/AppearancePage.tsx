/**
 * Minimal settings › appearance page (task #58). Phase 1 shows the active
 * festive campaign status and the "节日装饰" switch; the palette and
 * light/dark choices land in this page in phase 2 (see the slot comment).
 */

import { Text, View } from "nsh";
import type { AppearanceCampaign } from "./appearance-campaigns";
import { campaignEndLabel } from "./appearance";

export interface AppearancePageProps {
  campaign: AppearanceCampaign | null;
  festiveOn: boolean;
  syncError: string | null;
  onBack: () => void;
  onToggleFestive: (enabled: boolean) => void;
}

export function AppearancePage(props: AppearancePageProps) {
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
            节日期间会换上限定配色与圣诞装饰，结束后自动恢复。
          </Text>
        </View>
      </If>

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
            节日期间会换上限定配色与装饰；关闭后回到你选择的主题，并记住这个选择。
          </Text>
        </View>
        {/* Phase 2: theme palette × light/dark pickers slot in below this row. */}
      </View>

      <If when={props.syncError !== null}>
        <Text testID="appearance-sync-hint" class="px-1 text-[13px] leading-snug text-destructive">
          {`保存到账号失败，已先在本机生效：${props.syncError ?? ""}`}
        </Text>
      </If>
    </View>
  );
}
