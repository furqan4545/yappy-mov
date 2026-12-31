// The person's own pictures and clips: one folder on their computer that Claude may pick from while it edits. Off until they turn
// it on and have seen which folder it is. Our paid studio has no such folder.
import { computer, markOf, type Computer } from "./connect";
import { readJson, writeJson } from "./files";
import { StudioError, type BrollFolder } from "./protocol";
import { settings } from "./settings";
import { createStore } from "./store";
import { askBroll, getBroll, type Route } from "./studio";

interface Known {
  /** Which computer said it. */
  mark: string;
  /** null: an older program that knows nothing about this. */
  folder: BrollFolder | null;
}
const FILE = "broll.json";
export const knownBroll = createStore<Known | null>(readJson<Known | null>(FILE, null));
knownBroll.subscribe(() => writeJson(FILE, knownBroll.get()));

function keep(mark: string, folder: BrollFolder | null): void {
  const next = { mark, folder };
  if (JSON.stringify(next) !== JSON.stringify(knownBroll.get())) knownBroll.set(next);
}

// Screens hand in what they got from useStore. Without that the React compiler keeps the first answer for ever.
/** The folder on the connected computer, or null when its program knows nothing about this or was never asked. */
export const theFolder = (c: Computer | null = computer.get(), k = knownBroll.get()): BrollFolder | null => (c && k && k.mark === markOf(c) ? k.folder : null);

/** The person said yes to the folder on this very computer. */
const yesTo = (c: Computer, s = settings.get()): boolean => s.brollFrom === markOf(c);

/** Asks the computer. False when it can't be reached. */
export async function refreshBroll(): Promise<boolean> {
  const c = computer.get();
  if (!c) return false;
  try {
    let folder = await getBroll();
    // Said yes while the computer was off: now the folder is made, so that there is something to put files in.
    if (folder.state === "new" && settings.get().broll && yesTo(c)) folder = await askBroll("make");
    keep(markOf(c), folder);
    return true;
  } catch (e) {
    // Out of reach: what it said last time still counts.
    const old = e instanceof StudioError && e.status === 404;
    if (old) keep(markOf(c), null);
    return old;
  }
}

/** The next video. hidden: nothing to choose. new: the person hasn't said yes to the folder of this computer yet. */
export type BrollPlan = "hidden" | "new" | "off" | "on";
export function brollPlan(route: Route | null, folder = theFolder(), s = settings.get(), c = computer.get()): BrollPlan {
  if (route !== "own" || !folder || !c) return "hidden";
  if (!yesTo(c, s)) return "new";
  return s.broll ? "on" : "off";
}

/** A video that waited may meet another computer than the one it was meant for. That one's folder is only used after its own yes. */
export const mayUse = (c = computer.get()): boolean => !!c && yesTo(c);

/** Yes to this folder. The computer makes it when it isn't there yet; when the computer is off, it does that with the next video. */
export async function useFolder(): Promise<void> {
  const c = computer.get();
  if (!c) return;
  settings.set((s) => ({ ...s, broll: true, brollFrom: markOf(c) }));
  await askBroll("make").then((f) => keep(markOf(c), f), () => {});
}

/** Opens the chooser on the computer's own screen. Which folder it is can only be said there. */
export async function chooseOnComputer(): Promise<void> {
  const c = computer.get();
  if (c) keep(markOf(c), await askBroll("choose"));
}

/** What is in it, or what is wrong with it, in one line. */
export function aboutFolder(f: BrollFolder, computerName: string): string {
  if (f.state === "missing") return "This folder isn’t there right now. Choose another one, or connect its disk.";
  if (f.state === "blocked") return `${computerName} doesn’t let Yappy look in there. Choose the folder again to allow it.`;
  if (f.state !== "ready") return `Empty. Put pictures and videos in it on ${computerName}.`;
  return f.files === 1 ? "1 picture or video" : `${f.files.toLocaleString()} pictures and videos`;
}
