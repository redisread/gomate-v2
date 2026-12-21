import { mount, View } from "nsh";
import { applyAppearanceTheme } from "@gomate/app/appearance";
import { BrandMark, warmHoverPrimary } from "@gomate/app/warm-ui";

// Apply a non-warm theme in "system" mode before mounting: assertions read the
// resolved primary/hover tokens while the device scheme changes.
applyAppearanceTheme("forest", "system");

/** Test-only entry: renders theme-token-driven warm-ui pieces for assertions. */
function Probe() {
  return (
    <View style={{ flex: 1 }}>
      <BrandMark testID="probe-brand" size={40} />
      <View testID="probe-hover" style={{ width: 40, height: 40, ...warmHoverPrimary() }} />
    </View>
  );
}

mount(Probe);
