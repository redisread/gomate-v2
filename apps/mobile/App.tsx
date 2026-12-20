import { mount } from "nsh";
import { SecureStore } from "gomate-native";
import { GoMateNativeApp } from "@gomate/app/native";

// Same shared flow as the desktop host; the keychain nshm owns the refresh
// token and the shared app renders the in-app login page.
const secureStore = {
  get: (key: string) => SecureStore.get(key),
  set: (key: string, value: string) => SecureStore.set(key, value),
  delete: (key: string) => SecureStore.delete(key),
};

mount(() => <GoMateNativeApp secureStore={secureStore} />);
