// Whether anybody can see the app right now. It also runs behind the Lock Screen, while a video is being made.
import { AppState } from "react-native";

import { jobOf, type Item } from "./library";
import { createStore } from "./store";

export const inFront = createStore(AppState.currentState === "active");
AppState.addEventListener("change", (s) => inFront.set(s === "active"));

/** The film on the screen, and whether they had never seen it when it came there. */
export interface Showing {
  job: string;
  fresh: boolean;
}
/**
 * A film begins by itself, so it only comes on the screen when somebody is there to see it. After that it stays, also when the app is left for a
 * moment. Made once more it is another film.
 */
export function showing(before: Showing | null, item: Item | undefined, seen = inFront.get()): Showing | null {
  if (item?.phase !== "ready") return null;
  const job = jobOf(item);
  if (before?.job === job) return before;
  return seen ? { job, fresh: !item.seen } : null;
}
