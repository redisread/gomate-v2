import { mount } from "nsh";
import { GoMateApp } from "@gomate/app";
import { bootstrapAppearance } from "@gomate/app/appearance";

// Apply the synchronously cached appearance (Web Storage) before the first
// frame so a saved dark or non-warm theme does not flash warm paper while the
// runtime effects run (#60).
bootstrapAppearance();
mount(GoMateApp);
