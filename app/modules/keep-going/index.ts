// How the person hears about a video when the app isn't open. Only on the iPhone: everywhere else nothing here does anything. See docs/first-video.md.
import { type NativeModule, requireOptionalNativeModule } from "expo";

/** `id`: what the studio calls the video. `status`: the HTTP one, 0 when there was no answer. `state`: what the studio said, "" when it said nothing. */
export type Answer = { id: string; status: number; state: "done" | "failed" | "cancelled" | "making" | "" };
/** What the notification says when iOS had ended the app meanwhile, and none of the JavaScript is there to write it. `id`: what the phone calls the video. */
export type Note = { id: string; title: string; body: string; failedTitle: string; failedBody: string };

/** How it ended. "stopped" is taken away at once. */
export type End = "ready" | "failed" | "stopped";

type Events = { onAnswer: (e: Answer) => void };
declare class KeepGoing extends NativeModule<Events> {
  show(id: string, title: string, message: string, percent: number, left: number, start: boolean): boolean;
  end(id: string, how: End, message: string): void;
  keepOnly(ids: string[]): void;
  wait(job: string, urls: string[], headers: Record<string, string>, note: Note): void;
  stopWaiting(job: string): void;
  takeTold(): string[];
  wakes(): Promise<boolean>;
  linger(): void;
}
const native = requireOptionalNativeModule<KeepGoing>("KeepGoing");

// The Dynamic Island and the Lock Screen. Our own display (plugins/notch): the bar and the time go on by themselves while the app sleeps.

/** `left`: seconds until it is done, if that is known. `start`: it may be put there now, which only works while the app is in front. false: nothing to see. */
export const show = (id: string, title: string, message: string, percent: number, left: number | undefined, start: boolean): boolean => native?.show(id, title, message, percent, left ?? -1, start) ?? false;
export const end = (id: string, how: End, message: string): void => native?.end(id, how, message);
/** What is left there of other videos goes away. */
export const keepOnly = (ids: string[]): void => native?.keepOnly(ids);

// The net under it, on every iPhone.

/**
 * Has iOS itself ask the studio, which answers when the video is over. That wakes the app, or starts it again. `urls`: different ways to the same studio. All of
 * them are tried, and the first answer counts. One for each video: a new one takes its place.
 */
export const wait = (job: string, urls: string[], headers: Record<string, string>, note: Note): void => native?.wait(job, urls, headers, note);
export const stopWaiting = (job: string): void => native?.stopWaiting(job);
export const onAnswer = (heard: (a: Answer) => void): void => void native?.addListener("onAnswer", heard);
/** Videos the person was told about while none of the JavaScript ran. Each is only said once. */
export const takeTold = (): string[] => native?.takeTold() ?? [];

/** Whether iOS wakes the app when a call has ended. Not when Background App Refresh is off in the phone's settings. */
export const wakes = async (): Promise<boolean> => (await native?.wakes()) ?? true;

/** About half a minute more, after the app was left. */
export const linger = (): void => native?.linger();
