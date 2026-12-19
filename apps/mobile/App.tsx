import { mount } from "nsh";
import { OAuth2 } from "nsh-oauth2";
import { SecureStore } from "gomate-native";
import { GoMateNativeApp } from "@gomate/app/native";
import type { NativeBridge } from "@gomate/app/native-auth";

// Same shared flow as the desktop host; ASWebAuthenticationSession (iOS) and
// Custom Tabs (Android) show the sign-in page and hand the callback back.
const bridge: NativeBridge = {
  openAuthSession: (options) => OAuth2.openAuthSession(options),
  closeAuthSession: () => OAuth2.closeAuthSession(),
  secureStore: {
    get: (key) => SecureStore.get(key),
    set: (key, value) => SecureStore.set(key, value),
    delete: (key) => SecureStore.delete(key),
  },
};

mount(() => <GoMateNativeApp bridge={bridge} />);
