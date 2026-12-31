// iPhone: how far a video is, in the Dynamic Island and on the Lock Screen. This is the one place that decides which videos are shown there.
// It is our own display (modules/keep-going and plugins/notch). The one iOS draws for its background tasks says "Task failed" whenever iOS ends the task early.
import { AppState } from "react-native";

import * as keepGoing from "../../modules/keep-going";

type Shown = { title: string; message: string; percent: number; left?: number; stuck?: boolean };
const open = new Set<string>();
/** Somebody has swiped it away: it isn't put there again. */
const gone = new Set<string>();

/** `left`: seconds until it is done. `stuck`: nothing moves right now, which is no reason to start showing it. */
export function showLiveActivity(id: string, p: Shown): void {
  if (gone.has(id)) return;
  const there = keepGoing.show(id, p.title, p.message, p.percent, p.stuck ? undefined : p.left, !p.stuck && !open.has(id) && AppState.currentState === "active");
  if (there) open.add(id);
  else if (open.delete(id)) gone.add(id);
}

const SAID: Record<keepGoing.End, string> = { ready: "Ready to watch", failed: "Needs another try", stopped: "" };
export function endLiveActivity(id: string, how: keepGoing.End = "ready"): void {
  open.delete(id);
  gone.delete(id);
  keepGoing.end(id, how, SAID[how]);
}

/** Whenever the app is opened. What is shown there outlives the app, so what is left of videos that aren't being made any more goes away. */
export const keepLiveActivities = (ids: string[]): void => keepGoing.keepOnly(ids);
