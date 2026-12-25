import { Text, token, View } from "nsh";
import { activityListTime } from "../core/format";
import { activityCardStatus, hostCredit } from "../core/messages";
import type { ActivityPublic } from "../core/types";
import { PlaceCover } from "../appearance/warm-ui";

export function ActivityCard(props: {
  item: () => ActivityPublic;
  selected?: () => boolean;
  onPress: (id: string) => void;
}) {
  const item = (): ActivityPublic => props.item();
  const selected = (): boolean => props.selected?.() ?? false;
  const tone = (): "pink" | "amber" | "green" | "muted" => activityStatusTone(item());
  const coverImages = (): string[] => {
    const location = item().primary_location;
    return location.cover_image === null ? [] : [location.cover_image];
  };
  return (
    <View
      testID={`activity-card-${item().id}`}
      role="button"
      accessibilityState={{ selected: selected() }}
      onPress={() => props.onPress(item().id)}
      class={
        selected()
          ? "gap-1 rounded-(--radius-card) border border-(--amber-line) bg-(--amber-soft) p-4 shadow-card"
          : "gap-1 rounded-(--radius-card) border border-border bg-card p-4 shadow-card"
      }
    >
      <PlaceCover
        testID={`activity-cover-${item().id}`}
        place={{
          id: item().primary_location.id,
          name: item().primary_location.name,
          images: coverImages(),
        }}
        style={{ width: "100%", height: 132, borderWidth: 1, borderColor: token("border") }}
        monogramSize={64}
        decorSize={104}
        radius={12}
      />
      <Text class="text-base font-bold text-foreground">{item().title}</Text>
      <Text testID={`activity-card-time-${item().id}`} class="text-sm text-muted-foreground">
        {activityListTime(item().starts_at, item().timezone)}
      </Text>
      <Text class="text-sm text-muted-foreground">
        {`${item().primary_location.name} · ${hostCredit(item().host.nickname)}`}
      </Text>
      <View
        class={
          tone() === "pink"
            ? "self-start rounded-(--radius-chip) bg-(--pink) px-3 py-1"
            : tone() === "amber"
              ? "self-start rounded-(--radius-chip) bg-(--amber-soft) px-3 py-1"
              : tone() === "green"
                ? "self-start rounded-(--radius-chip) bg-(--green-soft) px-3 py-1"
                : "self-start rounded-(--radius-chip) bg-muted px-3 py-1"
        }
      >
        <Text
          testID={`activity-card-spots-${item().id}`}
          class={
            tone() === "pink"
              ? "text-xs font-semibold text-(--pink-ink)"
              : tone() === "amber"
                ? "text-xs font-semibold text-(--amber-ink)"
                : tone() === "green"
                  ? "text-xs font-semibold text-(--green)"
                  : "text-xs font-semibold text-muted-foreground"
          }
        >
          {activityCardStatus(item())}
        </Text>
      </View>
    </View>
  );
}

function activityStatusTone(item: ActivityPublic): "pink" | "amber" | "green" | "muted" {
  if (item.lifecycle !== "pending_confirmation") {
    return item.lifecycle === "confirmed" || item.lifecycle === "in_progress" ? "green" : "muted";
  }
  if (item.spots_left <= 0) return "amber";
  if (!item.recruitment_open) return "muted";
  return "pink";
}
