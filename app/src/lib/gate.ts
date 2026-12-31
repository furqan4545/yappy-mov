// The app only works with a Mac that can make a video: connected, with its setup finished. This knows whether that is so.
// The Mac says it with every hello (studio/src/ready.ts), and what it said last is kept, so that the app opens without waiting and also works
// away from home, while the Mac sleeps: then a recording waits here for it.
import { computer, markOf, type Computer } from "./connect";
import { readJson, writeJson } from "./files";
import { library } from "./library";
import type { Hello, SetupStep } from "./protocol";
import { online } from "./online";
import { StudioError } from "./protocol";
import { createStore } from "./store";

interface Known {
  /** Which Mac said it. */
  mark: string;
  ready: boolean;
  steps: SetupStep[];
}
const FILE = "ready.json";
/** Before the Mac said it: whoever has a finished video from it, other than the story of the setup, has a Mac that can. The next hello knows better. */
function fromBefore(): Known | null {
  const c = computer.get();
  return c && library.get().some((i) => i.route === "own" && i.phase === "ready" && !i.first) ? { mark: markOf(c), ready: true, steps: [] } : null;
}
export const known = createStore<Known | null>(readJson<Known | null>(FILE, null) ?? fromBefore());
known.subscribe(() => writeJson(FILE, known.get()));

/** Why the Mac didn't answer the last time it was asked, or nothing when it did. */
export const silence = createStore<{ code: string; message: string } | null>(null);

let of = computer.get()?.token;
computer.subscribe(() => {
  if (computer.get()?.token === of) return;
  // Another Mac, or none: how the last one was says nothing about this one.
  of = computer.get()?.token;
  silence.set(null);
});

/** What the Mac says in its hello. */
export function heardFromMac(r: Hello, c = computer.get()): void {
  silence.set(null);
  // null: it has only just started and will know in a moment. Until then the last answer counts.
  if (!c || r.ready === null) return;
  // An older program doesn't say it. Then it is as it always was: the video says what is wrong.
  const next = { mark: markOf(c), ready: r.ready ?? true, steps: r.steps ?? [] };
  if (JSON.stringify(next) !== JSON.stringify(known.get())) known.set(next);
}
export function noAnswer(e: unknown): void {
  const { code, message } = e instanceof StudioError ? e : { code: "offline", message: "Can’t reach your Mac." };
  if (silence.get()?.code !== code || silence.get()?.message !== message) silence.set({ code, message });
}

/**
 * open: go on. connect: there is no Mac yet. setup: there is one, and it says what is still missing. code: it has a new code, so this phone isn't
 * connected any more. asking: it hasn't said anything yet. away: it hasn't, and it can't be reached.
 */
export type Gate = "open" | "connect" | "setup" | "code" | "asking" | "away";
// Screens hand in what they got from useStore, or the React compiler keeps the first answer for ever.
export function gate(c: Computer | null = computer.get(), k = known.get(), s = silence.get()): Gate {
  if (!c) return "connect";
  if (s?.code === "key") return "code";
  if (k?.mark === markOf(c)) return k.ready ? "open" : "setup";
  return s ? "away" : "asking";
}

/**
 * What stands on the first screen. The story is a part of the setup: it needs no AI, so it comes as soon as the Mac asks for it. Whoever has begun
 * with it isn't taken out of it, and neither is somebody who is recording.
 */
export function firstScreen(o: { gate: Gate; busy: boolean; story: { due: boolean; on: boolean; read: boolean }; macWaits: boolean }): "home" | "story" | "closed" {
  if (o.busy) return "home";
  if (o.story.due && o.gate !== "connect" && (o.story.on || o.gate === "open" || (o.gate === "setup" && (o.macWaits || o.story.read)))) return "story";
  return o.gate === "open" ? "home" : "closed";
}

/** What stands on the page: the phone itself, and then what the Mac says about itself. */
export interface Line {
  id: string;
  title: string;
  done: boolean;
  text: string;
}
const TITLES: Record<string, string> = { tools: "Tools for the videos", ai: "Who makes the videos" };
/** What is missing comes first, so that it is on the screen also with large text. While the Mac doesn't answer nobody knows how the rest stands. */
export function linesOf(c: Computer | null, k: Known | null, s: { message: string } | null = null): Line[] {
  if (!c || k?.mark !== markOf(c)) return [];
  const phone = { id: "phone", title: "Phone and Mac", done: !s, text: s ? "No answer right now" : `Connected to ${c.name}` };
  if (s) return [phone];
  const all = [phone, ...k.steps.map((x) => ({ ...x, title: TITLES[x.id] ?? "Setup" }))];
  return [...all.filter((l) => !l.done), ...all.filter((l) => l.done)];
}
/** Only its tools are still on their way: there is nothing to do on the Mac but to leave it on. */
export const loading = (k: Known | null): boolean => !!k && k.steps.filter((s) => !s.done).every((s) => s.id === "tools" && /^Downloading/.test(s.text));

/** The first thing that is missing, as a sentence. */
export const missing = (k = known.get()): string => (k?.steps.find((s) => !s.done)?.text ?? "").replace(/([^.!?])$/, "$1.");

/** The big words on the page for each of these. */
export const titleOf = (why: Exclude<Gate, "open">, k = known.get()): string =>
  ({ connect: "Connect your Mac", setup: loading(k) ? "Your Mac is getting ready" : "Finish the setup on your Mac", code: "Connect your Mac again", away: online.get() ? "Your Mac doesn’t answer" : "Your phone is offline", asking: "One moment" })[why];
