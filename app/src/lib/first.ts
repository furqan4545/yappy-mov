// Whether somebody should read our short story now, for their first video. See docs/first-video.md.
import { fileOf, library, patchItem, type Item, type OwnFile } from "./library";
import { readJson, writeJson } from "./files";
import { settings } from "./settings";
import { createStore, type Store } from "./store";

/** Where somebody is with their first video. Kept, so that closing the app in the middle loses nothing. */
export interface FirstRun {
  /** It went off to be made, or was skipped. After that the story doesn't come by itself again. */
  over: boolean;
  /** The video that the story became. */
  id?: string;
  /** The one before, when it is read once more. It goes as soon as the new one is there. */
  before?: string;
  /** Their own photos were asked for already. */
  asked?: boolean;
  /** When it was over. */
  at?: number;
  /** The Mac was still waiting then, or was seen waiting since. */
  waited?: boolean;
}

const FILE = "first.json";
const kept = readJson<FirstRun | null>(FILE, null);
/**
 * Whoever had the app before it had a story knows how it works, also with an empty list. A computer that is still connected says nothing: iOS keeps
 * that when the app is deleted, and whoever installs it anew begins anew.
 */
export const firstRun = createStore<FirstRun>(kept ?? { over: library.get().length > 0 || Object.keys(settings.get().agreed).length > 0 });
if (!kept) writeJson(FILE, firstRun.get());
firstRun.subscribe(() => writeJson(FILE, firstRun.get()));

const mineOf = (run: FirstRun, items = library.get()): Item | undefined => items.find((i) => i.id === run.id);

const waits = createStore(false);
/** The setup on the Mac is at "Your first video" and waits for this phone. Said with every hello. */
export const macWaits: Store<boolean> = {
  get: waits.get,
  subscribe: waits.subscribe,
  set: (next) => {
    const now = typeof next === "function" ? next(waits.get()) : next;
    // It waited, and then it didn't any more. So when it waits again, that is another setup.
    firstRun.set((r) => (r.over && !now && r.waited ? { over: true, id: r.id, asked: r.asked } : r));
    waits.set(now);
    // Looked at every time, not only when it changes: some minutes later the answer can be another one.
    if (storyDue(firstRun.get(), library.get(), now)) show();
    firstRun.set((r) => (r.over && now && !r.waited ? { ...r, waited: true } : r));
  },
};

/** The Mac goes on waiting for a while after the story was read or skipped, and that is no reason to show it again. */
const JUST_NOW = 20 * 60_000;

export function storyDue(run: FirstRun, items: Item[], macIsWaiting: boolean, now = Date.now()): boolean {
  const mine = mineOf(run, items);
  // In the middle of it: read, but not sent off yet.
  if (!run.over) return !mine || mine.phase === "draft";
  if (!macIsWaiting || mine?.phase === "sending" || mine?.phase === "making" || (mine?.phase === "ready" && !mine.seen)) return false;
  // Skipped before there was a Mac that waited: now there is one, and it says that the phone shows the story.
  return !(mine?.first || run.waited) || now - (run.at ?? 0) >= JUST_NOW;
}

/** The story is on the screen. Once it is there, nothing but its own end takes it away again. */
export const story = createStore(storyDue(firstRun.get(), library.get(), false));

function show(): void {
  if (story.get()) return;
  const run = firstRun.get();
  if (run.over) {
    const mine = mineOf(run);
    // What they read and never sent off goes on where it stopped. One they stopped themselves waits for their yes.
    firstRun.set(mine?.phase === "draft" ? { over: false, id: mine.id, asked: run.asked && !mine.first } : { over: false });
  }
  story.set(true);
}

/** A Mac was connected just now. When the story was read before and still lies here, it goes on by itself. Answers whether the story is on the screen. */
export function goOnWithStory(): boolean {
  const mine = mineOf(firstRun.get());
  if (firstRun.get().over && mine?.phase === "draft" && !mine.first) show();
  return story.get();
}

// It went off by another way while the story waited underneath, from their list of videos for instance.
library.subscribe(() => {
  const run = firstRun.get();
  const mine = mineOf(run);
  if (!story.get() || run.over || !mine || mine.phase === "draft") return;
  storyOver();
  leaveStory();
});

/** It was read, and this is the recording. Says which one it takes the place of. */
export function storyRead(id: string): string | undefined {
  const { before, asked } = firstRun.get();
  firstRun.set({ over: false, id, asked });
  return before === id ? undefined : before;
}
export const photosAsked = (): void => firstRun.set((r) => ({ ...r, asked: true }));
/** Once more. The last recording stays until there is a new one. */
export function readAgain(id?: string): void {
  firstRun.set((r) => ({ over: false, before: id ?? r.id ?? r.before, asked: r.asked }));
  story.set(true);
}
/** The photos they picked for the last recording belong to the new one. */
export async function takePhotos(from: Item, to: string): Promise<void> {
  const own: OwnFile[] = [];
  for (const o of from.own) {
    try {
      await fileOf(from.id, o.name).move(fileOf(to, o.name), { overwrite: true });
      own.push(o);
    } catch {}
  }
  patchItem(to, { own });
}
/** Sent off, or skipped. The screen goes with leaveStory, when what comes after it is there. */
export function storyOver(): void {
  firstRun.set((r) => ({ over: true, id: r.id ?? r.before, asked: r.asked, at: Date.now(), waited: waits.get() || undefined }));
}
export const leaveStory = (): void => story.set(false);

/** Their first video was made and watched, and nothing of their own was recorded yet. */
export const ownWordsNext = (items: Item[]): boolean => items.length > 0 && items.every((i) => i.first && i.phase === "ready");
