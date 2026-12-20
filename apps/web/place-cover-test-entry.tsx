import { host, mount, signal, Text, View } from "nsh";
import { PlaceCover } from "@gomate/app";

/**
 * Test-only entry: renders `PlaceCover` alone and exposes its image status, so
 * tests can assert when the cover image is requested and how failure falls back.
 */
function testEntry() {
  const params = host.params as Record<string, unknown> | undefined;
  const id = typeof params?.id === "string" ? params.id : "loc-test";
  const name = typeof params?.name === "string" ? params.name : "大雁顶";
  const images = Array.isArray(params?.images) ? (params.images as string[]) : [];
  const status = signal("idle");
  return (
    <View>
      <PlaceCover
        testID="place-cover"
        place={{ id, name, images }}
        style={{ width: 318, height: 132 }}
        monogramSize={64}
        decorSize={104}
        radius={12}
        onStatusChange={(event) => status.set(event.status)}
      />
      <Text testID="cover-status">{status()}</Text>
    </View>
  );
}

mount(testEntry);
