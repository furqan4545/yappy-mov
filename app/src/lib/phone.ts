// Which phone this is, for the person's own computer: it shows the phones that are connected to it. Our own studio is never told.
import * as SecureStore from "expo-secure-store";
import { Platform, Settings } from "react-native";

import { newNonce } from "./hmac";

const KEY = "phone-id";

/** Made up once. Two phones of the same kind are told apart by it, and it says nothing about the person. */
function id(): string {
  try {
    const old = SecureStore.getItem(KEY);
    if (old) return old;
    const fresh = newNonce().slice(0, 16);
    SecureStore.setItem(KEY, fresh, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY });
    return fresh;
  } catch {
    return "";
  }
}

/** "iPhone18,2": the Mac knows what that is called. Written down by plugins/phone-model.js. On Android "Google Pixel 9". */
function model(): string {
  if (Platform.OS === "ios") return String(Settings.get("phoneModel") ?? "iPhone");
  if (Platform.OS !== "android") return "";
  const { Brand = "", Model = "" } = Platform.constants;
  return Model.toLowerCase().startsWith(Brand.toLowerCase()) ? Model : `${Brand.charAt(0).toUpperCase()}${Brand.slice(1)} ${Model}`;
}

let header: Record<string, string> | null = null;
export function phoneHeader(): Record<string, string> {
  if (header) return header;
  const who = id();
  const what = model().trim();
  if (!who || !what) return {};
  return (header = { "X-Yappy-Phone": `${who};${encodeURIComponent(what)}` });
}
