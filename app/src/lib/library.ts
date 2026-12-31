// Every video on this phone: from the recording to the finished film. Kept in one small file.
import { randomUUID } from "expo-crypto";
import { File } from "expo-file-system";

import { readJson, videoFolder, writeJson } from "./files";
import type { RemoteVideo, StyleChoice } from "./protocol";
import { createStore } from "./store";
import type { Route } from "./studio";

export interface OwnFile {
  /** Name in this video's folder and in the studio: own-1.jpg */
  name: string;
  kind: "image" | "video";
}

export interface Item {
  id: string;
  createdAt: number;
  seconds: number;
  /** Loudness over the recording, 0 to 1, for the little picture of it. */
  levels: number[];
  style: StyleChoice;
  own: OwnFile[];
  /** Spoken again in the studio voice. Not there when the computer was never asked about it. */
  aiVoice?: boolean;
  /** Claude may pick from the person's own folder on the computer. */
  broll?: boolean;
  /** The video is no longer than so many seconds. */
  most?: number;
  /** Our short story, read aloud, as somebody's first video. Its film is prepared. See docs/first-video.md. */
  first?: boolean;
  route?: Route;
  /** What the studio calls it. New every time a video is made, so a stopped or failed one is never mixed up with the next. */
  job?: string;
  /** draft: only on this phone. sending: on its way. making: the studio works on it. ready: here to watch. */
  phase: "draft" | "sending" | "making" | "ready" | "failed";
  /** Share of the upload that has arrived. */
  sent: number;
  remote?: RemoteVideo;
  /** What went wrong, in plain words. While "sending" this is why it is waiting. */
  problem?: string;
  /** `problem` only says that the Mac couldn't be reached. */
  cut?: true;
  /** The film has been watched, so it is no longer new. */
  seen?: boolean;
}

export const VOICE = "voice.m4a";

const FILE = "videos.json";
export const library = createStore<Item[]>(readJson<Item[]>(FILE, []));
library.subscribe(() => writeJson(FILE, library.get()));

/** The id the studio knows this video by. */
export const jobOf = (i: Item): string => i.job ?? i.id;
/** The other way round, for a message from the studio. */
export const itemOfJob = (job: string): Item | undefined => library.get().find((i) => jobOf(i) === job || i.id === job);

export const getItem = (id: string): Item | undefined => library.get().find((i) => i.id === id);

export function patchItem(id: string, patch: Partial<Item> | ((i: Item) => Partial<Item>)): void {
  library.set((all) => all.map((i) => (i.id === id ? { ...i, ...(typeof patch === "function" ? patch(i) : patch) } : i)));
}

/** Moves a fresh recording into its own folder, so the system can't clear it away. */
export async function addRecording(uri: string, seconds: number, levels: number[]): Promise<Item> {
  const id = randomUUID().toLowerCase();
  await new File(uri).move(new File(videoFolder(id), VOICE), { overwrite: true });
  const item: Item = { id, createdAt: Date.now(), seconds, levels, style: "auto", own: [], phase: "draft", sent: 0 };
  library.set((all) => [item, ...all]);
  return item;
}

/** The same recording again, for another kind of video. */
export async function copyItem(from: Item): Promise<Item> {
  const id = randomUUID().toLowerCase();
  const old = videoFolder(from.id);
  const next = videoFolder(id);
  for (const name of [VOICE, ...from.own.map((o) => o.name)]) await new File(old, name).copy(new File(next, name));
  const item: Item = { id, createdAt: Date.now(), seconds: from.seconds, levels: from.levels, style: from.style, own: from.own, phase: "draft", sent: 0 };
  library.set((all) => [item, ...all]);
  return item;
}

export function removeItem(id: string): void {
  library.set((all) => all.filter((i) => i.id !== id));
  const dir = videoFolder(id);
  if (dir.exists) dir.delete();
}

export const fileOf = (id: string, name: string): File => new File(videoFolder(id), name);
export const filmOf = (id: string): File => fileOf(id, "film.mp4");
export const posterOf = (id: string): File => fileOf(id, "poster.jpg");

export const titleOf = (i: Item): string => i.remote?.title ?? "Untitled";

/** It isn't allowed, and trying again won't help: which rule it is about, or null. What was found in a finished video is another matter: the next one is another video. */
export const notAllowed = (i: Item): string | null => (i.phase === "failed" && i.remote?.error?.canRetry === false ? i.remote.error.rule ?? null : null);
