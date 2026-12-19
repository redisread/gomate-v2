import { mount } from "nsh";
import { Window } from "nsh/desktop";
import { OAuth2 } from "nsh-oauth2";
import { SecureStore } from "gomate-native";
import { GoMateNativeApp } from "@gomate/app/native";
import type { NativeBridge } from "@gomate/app/native-auth";

// The host wires the vendored nsh-oauth2 nshm (system browser + callback
// scheme) and the self-built keychain nshm; the shared flow owns tokens.
const bridge: NativeBridge = {
  openAuthSession: (options) => OAuth2.openAuthSession(options),
  closeAuthSession: () => OAuth2.closeAuthSession(),
  secureStore: {
    get: (key) => SecureStore.get(key),
    set: (key, value) => SecureStore.set(key, value),
    delete: (key) => SecureStore.delete(key),
  },
};

mount(() => (
  <Window id="main">
    <GoMateNativeApp bridge={bridge} />
  </Window>
));
