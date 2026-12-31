import { session } from "./cloud";
import { computer } from "./connect";
import { readJson, writeJson } from "./files";
import { createStore } from "./store";
import type { Route } from "./studio";

/** first: only for their first video, which the computer makes by itself. It is much shorter, and before the next video they are asked for "own". */
export type Agreement = Route | "first";
export interface Settings {
  /** Where videos are made when both are set up. */
  route: Route | null;
  /** When the person agreed to where their voice goes. */
  agreed: Partial<Record<Agreement, string>>;
  /** Off with "Keep my original voice": then the recording itself is used, cleaned up and cut. */
  aiVoice: boolean;
  /** A yes to a copy of the voice that the computer hasn't heard yet: see voice.ts. */
  voiceAgreed: string | null;
  /** The switch for the person's own folder of pictures and clips, and the computer whose folder they said yes to: see broll.ts. */
  broll: boolean;
  brollFrom: string | null;
  /** The switch for a length, and the length that was chosen last, in seconds of the finished video. */
  short: boolean;
  most: number;
}
/** The lengths there are to choose from: what the short videos on the big apps are made in. */
export const LENGTHS = [15, 30, 45, 60, 90];
/** What somebody may type in instead. The computer makes nothing longer than two minutes. */
export const SHORTEST = 10;
export const LONGEST = 120;
const FILE = "settings.json";
export const settings = createStore<Settings>({ route: null, agreed: {}, aiVoice: true, voiceAgreed: null, broll: false, brollFrom: null, short: false, most: 60, ...readJson<Partial<Settings>>(FILE, {}) });
settings.subscribe(() => writeJson(FILE, settings.get()));

export const agree = (to: Agreement): void => settings.set((s) => ({ ...s, agreed: { ...s.agreed, [to]: new Date().toISOString() } }));
/** When docs/privacy.md last changed in a way that matters. A yes from before that is asked for again, like the page promises. */
const PRIVACY_CHANGED = "2026-12-26T19:00:00.000Z";
export const agreedTo = (to: Agreement, s = settings.get()): boolean => (s.agreed[to] ?? "") >= PRIVACY_CHANGED;
export const chooseRoute = (route: Route): void => settings.set((s) => ({ ...s, route }));

/** Where the next video is made: what was chosen if it still works, else whatever is set up. Screens hand in what they got from useStore, or the React compiler keeps the first answer. */
export function currentRoute(s = settings.get(), own = !!computer.get(), cloud = !!session.get()): Route | null {
  if (s.route === "own" && own) return "own";
  if (s.route === "cloud" && cloud) return "cloud";
  return own ? "own" : cloud ? "cloud" : null;
}
