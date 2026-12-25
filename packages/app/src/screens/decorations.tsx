import { SnowCap } from "../appearance/festive";
import type { FestiveDecoration } from "../appearance/appearance-campaigns";

export interface SnowDecorationProps {
  hasDecoration: (decoration: FestiveDecoration) => boolean;
}

/** One shared top snow cap for every dialog; clear of the dialog's own padding. */
export function screenDialogSnow(hasDecoration: (decoration: FestiveDecoration) => boolean) {
  return (
    <If when={hasDecoration("snow")}>
      <SnowCap testID="festive-snow-cap-dialog" thickness={9} mounds={3} style={{ top: 0 }} />
    </If>
  );
}

export function screenSnowCap(
  hasDecoration: (decoration: FestiveDecoration) => boolean,
  testID: string,
  thickness = 9,
  mounds: 2 | 3 | 4 = 2,
) {
  return (
    <If when={hasDecoration("snow")}>
      <SnowCap testID={testID} thickness={thickness} mounds={mounds} />
    </If>
  );
}
