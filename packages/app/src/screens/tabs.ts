export type TabKey = "discover" | "places" | "trips" | "messages" | "me";

export const TABS: { key: TabKey; label: string }[] = [
  { key: "discover", label: "发现" },
  { key: "places", label: "地点" },
  { key: "trips", label: "行程" },
  { key: "messages", label: "消息" },
  { key: "me", label: "我的" },
];
