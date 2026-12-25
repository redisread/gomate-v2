/**
 * GoMate shared app entry. The controller owns domain wiring and lifecycle
 * orchestration while this module remains the host-facing composition root.
 */
import { GoMateAppController, type GoMateAppOptions } from "./app/app-controller";

export { BrandMark, PlaceCover, UserAvatar, warmHoverPrimary } from "./appearance/warm-ui";
export type { GoMateAppOptions } from "./app/app-controller";

export function GoMateApp(props: GoMateAppOptions = {}) {
  return <GoMateAppController {...props} />;
}
