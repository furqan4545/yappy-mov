// The studio voice: the words of a video, spoken again in the person's own voice by their own computer.
// The computer makes a copy of the voice for it, so it is only used after a clear yes. Our paid studio doesn't have it.
import { computer, markOf, type Computer } from "./connect";
import { readJson, writeJson } from "./files";
import { StudioError, type StudioVoice } from "./protocol";
import { settings, type Settings } from "./settings";
import { createStore } from "./store";
import { agreeToVoice, deleteVoice, getVoice, type Route } from "./studio";

interface Known {
  /** Which computer said it. */
  mark: string;
  /** null: an older program that knows nothing about voices. */
  voice: StudioVoice | null;
}
const FILE = "voice.json";
/** What the computer said last time, so the switch is there at once and also while the computer is off. */
export const known = createStore<Known | null>(readJson<Known | null>(FILE, null));
known.subscribe(() => writeJson(FILE, known.get()));

function keep(mark: string, voice: StudioVoice | null): void {
  const next = { mark, voice };
  if (JSON.stringify(next) !== JSON.stringify(known.get())) known.set(next);
}

const about = (c: Computer | null, k: Known | null): Known | null => (c && k && k.mark === markOf(c) ? k : null);
// Screens hand in what they got from useStore. Without that the React compiler keeps the first answer for ever.
/** The voice on the connected computer, or null when it has none of this or was never asked. */
export const theVoice = (c = computer.get(), k = known.get()): StudioVoice | null => about(c, k)?.voice ?? null;
/** The connected computer runs a program from before voices and the "real" kind. */
export const oldStudio = (c = computer.get(), k = known.get()): boolean => about(c, k)?.voice === null;

export async function refreshVoice(): Promise<void> {
  const c = computer.get();
  if (!c) return;
  try {
    keep(markOf(c), await getVoice());
  } catch (e) {
    // Out of reach: what it said last time still counts.
    if (e instanceof StudioError && e.status === 404) keep(markOf(c), null);
  }
}

/** The recording and the words go to a company called Fish Audio, instead of staying on the computer. */
export const usesFish = (v: StudioVoice): boolean => /fish/i.test(v.engine ?? "");
export const cantSpeak = (v: StudioVoice): boolean => v.state === "unavailable";
/** One short line: the first sentence of what the computer says. */
export const whyNot = (v: StudioVoice): string => v.reason?.trim().split(/(?<=[.!?])\s/)[0] || "This computer can’t do it yet.";

/** What a yes was for. Another computer, or Fish Audio instead of the computer itself, is another question. */
const agreement = (mark: string, fish: boolean) => `${mark}:${fish ? "fish" : "computer"}`;
/** Said yes here, and the computer doesn't know it yet. */
function saidYes(v: StudioVoice, s: Settings): boolean {
  const c = computer.get();
  const yes = s.voiceAgreed;
  return !!c && !!yes && (yes === agreement(markOf(c), usesFish(v)) || yes === agreement(markOf(c), true));
}

/** The next video. hidden: nothing to choose. cant: the computer says why not. ask: on, but nobody said yes to a copy of their voice yet. */
export type VoicePlan = "hidden" | "cant" | "off" | "ask" | "on";
export function voicePlan(route: Route | null, v = theVoice(), s = settings.get()): VoicePlan {
  if (route !== "own" || !v) return "hidden";
  // Most people have no program for this on their Mac. A switch that never works only confuses them. Whoever has a voice already sees why it can't be used right now.
  if (cantSpeak(v)) return v.name ? "cant" : "hidden";
  if (!s.aiVoice) return "off";
  // The computer keeps the yes. "off" is the only state without one.
  return v.state !== "off" || saidYes(v, s) ? "on" : "ask";
}

/** Both answers are remembered: "no" turns the switch off, and it can be turned on again. */
export function answerVoice(yes: boolean): void {
  const c = computer.get();
  const v = theVoice();
  settings.set((s) => (yes && c && v ? { ...s, aiVoice: true, voiceAgreed: agreement(markOf(c), usesFish(v)) } : { ...s, aiVoice: false }));
}

/** Tells the computer about the yes, just before the video that needs it. So a yes given while the computer is off isn't lost. */
export async function tellAgreed(): Promise<void> {
  const c = computer.get();
  const v = theVoice();
  if (!c || !v || !saidYes(v, settings.get())) return;
  try {
    const now = await agreeToVoice();
    if (now) keep(markOf(c), now);
  } catch (e) {
    // Anything but "out of reach": the video is still made, with the recording as it is.
    if (!(e instanceof StudioError) || e.status === 0) throw e;
  }
  settings.set((s) => ({ ...s, voiceAgreed: null }));
}

/** Removes the copy from the computer, and from Fish Audio when it is there. The next video asks again before a new one is made. */
export async function deleteStudioVoice(): Promise<void> {
  const c = computer.get();
  if (!c) return;
  await deleteVoice().catch((e: unknown) => {
    // Already gone.
    if (!(e instanceof StudioError) || e.status !== 404) throw e;
  });
  settings.set((s) => ({ ...s, voiceAgreed: null }));
  const v = theVoice();
  if (v) keep(markOf(c), { ...v, state: "off", name: null, reason: null, made: null });
  await refreshVoice();
}
