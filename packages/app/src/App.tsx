/**
 * GoMate shared app entry. The controller owns domain wiring and lifecycle
 * orchestration while this module remains the host-facing composition root.
 */
import { GoMateAppController, type GoMateAppOptions } from "./app-controller";

export { PlaceCover, UserAvatar } from "./warm-ui";
export type { GoMateAppOptions } from "./app-controller";

export function GoMateApp(props: GoMateAppOptions = {}) {
  return <GoMateAppController {...props} />;
}
