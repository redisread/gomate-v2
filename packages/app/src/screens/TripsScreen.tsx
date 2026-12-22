import { Text, View } from "nsh";
import type { FestiveDecoration } from "../appearance-campaigns";
import { ChristmasTree } from "../festive";
import { activityTimeRange, tripDateLabel } from "../format";
import { TRIPS_COPY, lifecycleLabel } from "../messages";
import type { ActivityDetail } from "../types";

function tripStatusText(item: ActivityDetail): string {
  const role = item.viewer?.role ?? "none";
  const lifecycle = item.lifecycle;
  if (role === "host") {
    if (lifecycle === "pending_confirmation") return TRIPS_COPY.roleHostPending;
    return `${TRIPS_COPY.roleHostPrefix}${lifecycleLabel(lifecycle)}`;
  }
  if (role === "member") {
    if (lifecycle === "pending_confirmation") return TRIPS_COPY.statusJoined;
    return `${TRIPS_COPY.statusJoinedPrefix}${lifecycleLabel(lifecycle)}`;
  }
  if (role === "former_member") return TRIPS_COPY.formerMember;
  return lifecycleLabel(lifecycle);
}

function TripCard(props: { item: () => ActivityDetail; onPress: (id: string) => void }) {
  const item = (): ActivityDetail => props.item();
  const timezone = (): string => item().timezone || "Asia/Shanghai";
  return (
    <View
      testID={`trip-item-${item().id}`}
      role="button"
      onPress={() => props.onPress(item().id)}
      class="gap-1 rounded-(--radius-card) border border-border bg-card p-4 shadow-card"
    >
      <Text testID={`trip-date-${item().id}`} class="text-xs text-muted-foreground">
        {tripDateLabel(item().starts_at, timezone())}
      </Text>
      <Text testID={`trip-title-${item().id}`} class="text-base font-bold text-foreground">
        {item().title}
      </Text>
      <Text class="text-sm text-muted-foreground">
        {`${activityTimeRange(item().starts_at, item().ends_at, timezone())} · ${item().primary_location.name}`}
      </Text>
      <View
        class={
          item().lifecycle === "confirmed" || item().lifecycle === "in_progress"
            ? "self-start rounded-(--radius-chip) bg-(--green-soft) px-3 py-1"
            : item().lifecycle === "pending_confirmation"
              ? "self-start rounded-(--radius-chip) bg-(--pink) px-3 py-1"
              : "self-start rounded-(--radius-chip) bg-muted px-3 py-1"
        }
      >
        <Text
          testID={`trip-status-${item().id}`}
          class={
            item().lifecycle === "confirmed" || item().lifecycle === "in_progress"
              ? "text-xs font-semibold text-(--green)"
              : item().lifecycle === "pending_confirmation"
                ? "text-xs font-semibold text-(--pink-ink)"
                : "text-xs font-semibold text-muted-foreground"
          }
        >
          {tripStatusText(item())}
        </Text>
      </View>
      <Text class="text-sm text-muted-foreground">{TRIPS_COPY.viewDetail}</Text>
    </View>
  );
}

export interface TripsScreenProps {
  when: () => "upcoming" | "past";
  items: () => ActivityDetail[];
  role: () => "joined" | "hosted" | null;
  loading: () => boolean;
  loadingMore: () => boolean;
  cursor: () => string | null;
  error: () => string | null;
  decorations: () => readonly FestiveDecoration[];
  onSetWhen: (when: "upcoming" | "past") => void;
  onSetRole: (role: "joined" | "hosted" | null) => void;
  onRetry: () => void;
  onLoadMore: () => void;
  onNewActivity: () => void;
  onOpenDiscover: () => void;
  onPressActivity: (id: string) => void;
}

export function TripsScreen(props: TripsScreenProps) {
  const past = (): boolean => tripsWhen() === "past";
  const items = (): ActivityDetail[] => tripsItems();
  const tripsWhen = () => props.when();
  const tripsItems = () => props.items();
  const tripsRole = () => props.role();
  const tripsLoading = () => props.loading();
  const tripsLoadingMore = () => props.loadingMore();
  const tripsError = () => props.error();
  const tripsCursor = () => props.cursor();
  return (
    <View class="gap-4">
      <Text class="text-xs font-semibold tracking-wide text-(--amber-ink)">
        {past() ? TRIPS_COPY.eyebrowPast : TRIPS_COPY.eyebrowUpcoming}
      </Text>
      <Text
        role="header"
        accessibilityLevel={1}
        class="text-2xl font-extrabold tracking-tight text-foreground"
      >
        {TRIPS_COPY.title}
      </Text>
      <View class="flex-row gap-2">
        <View
          testID="trips-tab-upcoming"
          role="tab"
          accessibilityState={{ selected: !past() }}
          onPress={() => props.onSetWhen("upcoming")}
          class={
            !past()
              ? "min-h-11 flex-1 items-center justify-center rounded-(--radius-chip) bg-primary px-3 py-2"
              : "min-h-11 flex-1 items-center justify-center rounded-(--radius-chip) border border-border bg-card px-3 py-2"
          }
        >
          <Text
            class={
              !past() ? "text-sm font-semibold text-primary-foreground" : "text-sm text-(--ink-2)"
            }
          >
            {TRIPS_COPY.tabUpcoming}
          </Text>
        </View>
        <View
          testID="trips-tab-past"
          role="tab"
          accessibilityState={{ selected: past() }}
          onPress={() => props.onSetWhen("past")}
          class={
            past()
              ? "min-h-11 flex-1 items-center justify-center rounded-(--radius-chip) bg-primary px-3 py-2"
              : "min-h-11 flex-1 items-center justify-center rounded-(--radius-chip) border border-border bg-card px-3 py-2"
          }
        >
          <Text
            class={
              past() ? "text-sm font-semibold text-primary-foreground" : "text-sm text-(--ink-2)"
            }
          >
            {TRIPS_COPY.tabPast}
          </Text>
        </View>
      </View>
      <View class="flex-row flex-wrap gap-2">
        <View
          testID="trips-filter-all"
          role="button"
          accessibilityState={{ selected: tripsRole() === null }}
          onPress={() => props.onSetRole(null)}
          class={
            tripsRole() === null
              ? "min-h-11 items-center justify-center rounded-(--radius-chip) bg-primary px-4 py-2"
              : "min-h-11 items-center justify-center rounded-(--radius-chip) border border-border bg-card px-4 py-2"
          }
        >
          <Text
            class={
              tripsRole() === null
                ? "text-sm font-semibold text-primary-foreground"
                : "text-sm text-(--ink-2)"
            }
          >
            {TRIPS_COPY.roleAll}
          </Text>
        </View>
        <View
          testID="trips-filter-joined"
          role="button"
          accessibilityState={{ selected: tripsRole() === "joined" }}
          onPress={() => props.onSetRole("joined")}
          class={
            tripsRole() === "joined"
              ? "min-h-11 items-center justify-center rounded-(--radius-chip) bg-primary px-4 py-2"
              : "min-h-11 items-center justify-center rounded-(--radius-chip) border border-border bg-card px-4 py-2"
          }
        >
          <Text
            class={
              tripsRole() === "joined"
                ? "text-sm font-semibold text-primary-foreground"
                : "text-sm text-(--ink-2)"
            }
          >
            {TRIPS_COPY.roleFilterJoined}
          </Text>
        </View>
        <View
          testID="trips-filter-hosted"
          role="button"
          accessibilityState={{ selected: tripsRole() === "hosted" }}
          onPress={() => props.onSetRole("hosted")}
          class={
            tripsRole() === "hosted"
              ? "min-h-11 items-center justify-center rounded-(--radius-chip) bg-primary px-4 py-2"
              : "min-h-11 items-center justify-center rounded-(--radius-chip) border border-border bg-card px-4 py-2"
          }
        >
          <Text
            class={
              tripsRole() === "hosted"
                ? "text-sm font-semibold text-primary-foreground"
                : "text-sm text-(--ink-2)"
            }
          >
            {TRIPS_COPY.roleFilterHosted}
          </Text>
        </View>
      </View>

      <View
        testID="new-activity"
        role="button"
        onPress={props.onNewActivity}
        class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) bg-primary px-5 py-3 shadow-amber active:bg-(--amber-deep)"
      >
        <Text class="text-base font-bold text-primary-foreground">{TRIPS_COPY.newActivity}</Text>
      </View>

      <If when={tripsLoading() && items().length === 0}>
        <Text testID="trips-loading" class="text-base text-muted-foreground">
          {TRIPS_COPY.loading}
        </Text>
      </If>

      <If when={tripsError() !== null && items().length === 0}>
        <View
          testID="trips-error"
          class="gap-2 rounded-(--radius-field) border border-destructive bg-card p-4"
        >
          <Text class="text-base text-destructive">{tripsError() ?? ""}</Text>
          <View
            testID="trips-retry"
            role="button"
            onPress={props.onRetry}
            class="min-h-11 self-start items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-4 py-2 active:bg-(--amber-soft)"
          >
            <Text class="text-sm font-semibold text-(--ink-2)">{TRIPS_COPY.retry}</Text>
          </View>
        </View>
      </If>

      <If when={!tripsLoading() && tripsError() === null && items().length === 0}>
        <View
          testID="trips-empty"
          class="gap-2 rounded-(--radius-card) border border-border bg-card p-4 shadow-card"
        >
          <If when={props.decorations().includes("tree")}>
            <ChristmasTree testID="festive-tree" size={30} />
          </If>
          <Text class="text-base font-bold text-foreground">
            {past() ? TRIPS_COPY.emptyPastTitle : TRIPS_COPY.emptyTitle}
          </Text>
          <Text class="text-sm text-muted-foreground">
            {past() ? TRIPS_COPY.emptyPastBody : TRIPS_COPY.emptyBody}
          </Text>
          <If when={!past()}>
            <View class="flex-row gap-2">
              <View
                testID="trips-empty-discover"
                role="button"
                onPress={props.onOpenDiscover}
                class="min-h-11 flex-1 items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-4 py-2 active:bg-(--amber-soft)"
              >
                <Text class="text-sm font-semibold text-(--ink-2)">{TRIPS_COPY.emptyDiscover}</Text>
              </View>
              <View
                testID="trips-empty-publish"
                role="button"
                onPress={props.onNewActivity}
                class="min-h-11 flex-1 items-center justify-center rounded-(--radius-chip) bg-primary px-4 py-2 shadow-amber active:bg-(--amber-deep)"
              >
                <Text class="text-sm font-bold text-primary-foreground">
                  {TRIPS_COPY.emptyPublish}
                </Text>
              </View>
            </View>
          </If>
        </View>
      </If>

      <If when={items().length > 0}>
        <View testID="trips-list" class="gap-3">
          <Each of={items()} key={(entry) => entry.id}>
            {(entry) => <TripCard item={entry} onPress={props.onPressActivity} />}
          </Each>
        </View>
        <If when={tripsError() !== null}>
          <View class="gap-2 rounded-(--radius-field) border border-destructive bg-card p-3">
            <Text class="text-sm text-destructive">{tripsError() ?? ""}</Text>
            <View
              testID="trips-load-more-retry"
              role="button"
              onPress={props.onLoadMore}
              class="min-h-11 self-start items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-4 py-2 active:bg-(--amber-soft)"
            >
              <Text class="text-sm font-semibold text-(--ink-2)">{TRIPS_COPY.retry}</Text>
            </View>
          </View>
        </If>
        <If when={tripsCursor() !== null && tripsError() === null}>
          <View
            testID="trips-load-more"
            role="button"
            accessibilityState={{ disabled: tripsLoadingMore() }}
            onPress={props.onLoadMore}
            class="min-h-11 w-full items-center justify-center rounded-(--radius-chip) border-[1.5px] border-border bg-card px-5 py-3 active:bg-(--amber-soft)"
          >
            <Text class="text-sm font-semibold text-(--ink-2)">
              {tripsLoadingMore() ? TRIPS_COPY.loadingMore : TRIPS_COPY.loadMore}
            </Text>
          </View>
        </If>
        <If when={tripsCursor() === null && tripsError() === null && !tripsLoadingMore()}>
          <Text testID="trips-end" class="text-center text-xs text-muted-foreground">
            {TRIPS_COPY.end}
          </Text>
        </If>
      </If>
    </View>
  );
}
