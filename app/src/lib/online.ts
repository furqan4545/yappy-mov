// Whether this phone has a network at all: airplane mode, a tunnel, a cellar. Then it isn't the Mac that doesn't answer.
import { addNetworkStateListener, getNetworkStateAsync } from "expo-network";

import { createStore } from "./store";

export const online = createStore(true);
/** Wi-Fi or the phone network. When it changes, every address and every open question from before is worth nothing. */
export const way = createStore("");
// Only what is certain: a Wi-Fi without internet still reaches a Mac on the same one.
const heard = (s: { isConnected?: boolean; type?: string }) => {
  online.set(s.isConnected !== false);
  if (s.isConnected !== false && s.type) way.set(s.type);
};
void getNetworkStateAsync().then(heard, () => {});
addNetworkStateListener(heard);

export const OFFLINE = "Your phone is offline.";
/** Since when the Mac hasn't been on its line (link.ts). null: it is there, or nobody knows. */
export const macGone = createStore<number | null>(null);
const DAY = 24 * 3600_000;
const at = (t: number): string => new Date(t).toLocaleString([], { ...(Date.now() - t > DAY / 2 ? { weekday: "long" } : {}), hour: "numeric", minute: "2-digit" });
/** Why a Mac can't be reached, as far as this phone knows. */
export const cantReach = (name: string): string => {
  const since = macGone.get();
  return !online.get() ? `${OFFLINE} It goes on by itself when you’re back online.` : since ? `${name || "Your Mac"} has been offline since ${at(since)}. Is it on, with Yappy running? It goes on by itself when your Mac is back.` : `Can’t reach ${name}. Is it on, with Yappy running?`;
};
