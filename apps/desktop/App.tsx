import { mount } from "nsh";
import { Window } from "nsh/desktop";
import { SecureStore } from "gomate-native";
import { GoMateNativeApp } from "@gomate/app/native";

// The host wires the self-built keychain nshm; the shared flow owns tokens
// and renders the in-app login page.
const secureStore = {
  get: (key: string) => SecureStore.get(key),
  set: (key: string, value: string) => SecureStore.set(key, value),
  delete: (key: string) => SecureStore.delete(key),
};

mount(() => (
  <Window id="main">
    <GoMateNativeApp secureStore={secureStore} />
  </Window>
));
