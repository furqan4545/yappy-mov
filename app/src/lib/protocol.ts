// The shapes the studio sends. Same as studio/src/types.ts; docs/protocol.md describes the conversation.
import type { Mood } from "@/theme";

export type StyleChoice = "auto" | "real" | "explainer" | "cartoon" | "sketch" | "clips" | "3d";

export interface PairingPayload {
  v: 1;
  name: string;
  token: string;
  urls: string[];
}

export interface RemoteVideo {
  id: string;
  rev: number;
  state: "uploading" | "queued" | "working" | "done" | "failed" | "cancelled";
  step: "sending" | "waiting" | "listening" | "choosing" | "gathering" | "building" | "mixing" | "checking" | "done";
  percent: number;
  message: string;
  secondsLeft?: number;
  updatedAt?: string;
  styleChoice: StyleChoice;
  style?: StyleChoice;
  title?: string;
  mood?: Mood;
  moodWhy?: string;
  words?: string;
  scenes?: { id: string; words: string; ready: boolean; still?: string }[];
  files: { name: string; kind: "voice" | "image" | "video"; bytes: number; received: boolean }[];
  result?: { seconds: number; bytes: number; width: number; height: number; credits: string[] };
  /** How many of the person's own photos and videos couldn't be used. */
  skipped?: number;
  /** How many pictures and clips from their own folder are in the film. Only there when there was something to choose from. */
  brollUsed?: number;
  /** Why their folder couldn't be used, when it was allowed. */
  brollProblem?: "missing" | "blocked";
  /** `rule`: it isn't allowed (docs/rules.md), and why. `file`: because of this photo or video of the person's own. */
  error?: { message: string; canRetry: boolean; rule?: string; file?: string };
}

/** One thing the Mac needs before it can make a video. `text`: what is missing, or how far it is. */
export interface SetupStep {
  id: string;
  done: boolean;
  text: string;
}
/** What the Mac answers when the app is opened. An older program only says the first one or two. */
export interface Hello {
  ok: boolean;
  /** Its setup is at "Your first video", and waits for this phone. */
  firstVideo?: boolean;
  /** Whether it has all it needs to make videos. null: it has only just started and doesn't know yet. */
  ready?: boolean | null;
  steps?: SetupStep[];
}

/** The copy of the person's voice on their own computer. */
export interface StudioVoice {
  /** off: nobody said yes yet. none: there was a yes, the next video makes the copy. unavailable: it doesn't work right now, `reason` says why. */
  state: "off" | "none" | "making" | "ready" | "unavailable";
  name?: string | null;
  /** What makes it: "local" or "voicestudio", both on the computer itself, or "fish", the Fish Audio service. */
  engine?: string | null;
  reason?: string | null;
  made?: string | number | null;
}

/** The folder on the person's own computer with their pictures and clips. */
export interface BrollFolder {
  /** Where it is, in words: Movies › Yappy B-roll */
  place: string;
  /** How many pictures and videos lie in it. */
  files: number;
  /** new: not made yet. missing: moved, or its disk isn't connected. blocked: the computer doesn't let its program look inside. */
  state: "new" | "empty" | "ready" | "missing" | "blocked";
  /** The chooser is open on the computer, because this phone asked for another folder. */
  choosing: boolean;
}

export class StudioError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
