import { View } from "nsh";

export function PencilIcon() {
  return (
    <View style={{ width: 14, height: 14, position: "relative" }}>
      <View
        class="bg-(--ink-2)"
        style={{
          position: "absolute",
          width: 11,
          height: 1.8,
          borderRadius: 1,
          left: 1.5,
          top: 6.1,
          transform: "rotate(-45deg)",
        }}
      />
      <View
        class="bg-(--ink-2)"
        style={{
          position: "absolute",
          width: 4,
          height: 4,
          borderRadius: 1,
          left: 1.2,
          top: 8.8,
          transform: "rotate(-45deg)",
        }}
      />
    </View>
  );
}

export function CloseIcon() {
  return (
    <View style={{ width: 18, height: 18, position: "relative" }}>
      <View
        class="bg-(--muted-foreground)"
        style={{
          position: "absolute",
          width: 16,
          height: 2,
          borderRadius: 1,
          left: 1,
          top: 8,
          transform: "rotate(45deg)",
        }}
      />
      <View
        class="bg-(--muted-foreground)"
        style={{
          position: "absolute",
          width: 16,
          height: 2,
          borderRadius: 1,
          left: 1,
          top: 8,
          transform: "rotate(-45deg)",
        }}
      />
    </View>
  );
}

export function SearchIcon() {
  return (
    <View style={{ width: 16, height: 16, position: "relative" }}>
      <View
        class="border border-(--muted-foreground)"
        style={{ position: "absolute", width: 11, height: 11, borderRadius: 6, left: 1, top: 1 }}
      />
      <View
        class="bg-(--muted-foreground)"
        style={{
          position: "absolute",
          width: 6,
          height: 1.8,
          borderRadius: 1,
          left: 10,
          top: 12,
          transform: "rotate(45deg)",
        }}
      />
    </View>
  );
}
