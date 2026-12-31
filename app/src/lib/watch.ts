// Asks the Mac again and again how it is, while the app is open: so the Mac knows that this phone is here, the app opens by itself when the setup there is finished,
// closes when something goes missing, and shows the story as soon as the Mac's setup is at "Your first video".
import { computer } from "./connect";
import { inFront } from "./front";
import { gate, silence } from "./gate";
import { macOnLine } from "./link";
import { online, cantReach, way } from "./online";
import { askMac } from "./studio";

/** In milliseconds. Changed only by the tests. Somebody who waits for the setup has the Mac right next to them, so the phone has to notice soon. */
export const every = { waiting: 2500, open: 8000, unreachedWaiting: 8000, unreached: 20_000 };

let notBefore = 0;
let busy = false;
function look(): void {
  if (busy || !computer.get() || !inFront.get() || Date.now() < notBefore) return;
  busy = true;
  void askMac().finally(() => {
    busy = false;
    const open = gate() === "open";
    notBefore = Date.now() + (silence.get() ? (open ? every.unreached : every.unreachedWaiting) : open ? every.open : every.waiting) - 100;
  });
}
/** Right now, because somebody has come back to the app. */
export function lookNow(): void {
  notBefore = 0;
  look();
}
/** For a button: done when the Mac has answered or can't be reached, and never so fast that nobody sees that something happened. */
export const tryNow = (): Promise<unknown> => Promise.all([askMac(), new Promise((done) => setTimeout(done, 600))]);

export function watchMac(): () => void {
  lookNow();
  const timer = setInterval(look, every.waiting);
  // Airplane mode is said at once, and when it is over the Mac is looked for at once.
  const network = () => {
    if (!online.get()) silence.set({ code: "offline", message: cantReach("") });
    lookNow();
  };
  const stops = [inFront.subscribe(lookNow), computer.subscribe(look), online.subscribe(network), way.subscribe(lookNow), macOnLine.subscribe(lookNow)];
  return () => {
    clearInterval(timer);
    for (const stop of stops) stop();
  };
}
