// Records the story while it is read out loud and says how loud it is. See docs/first-video.md.
// It had the phone's own speech recognition once, always switched off: the words follow the voice (src/lib/follow.ts). It is gone, because the App
// Store refuses an app that has it inside and doesn't say why.
// Only on iPhone. Everywhere else, and in an app that was built before this was in it, there is nothing here: null.
import { type NativeModule, requireOptionalNativeModule } from "expo";

export interface ReadAlongOptions {
  maxSeconds?: number;
  /** Starts without keeping anything, until hold(false). For a screen reader that still has to speak. */
  held?: boolean;
  /** The phone may buzz while it listens. Otherwise iOS keeps it still. */
  buzz?: boolean;
}

export interface ReadAlongRecording {
  uri: string;
  seconds: number;
  /** Loudness over the recording, 56 bars. */
  levels: number[];
}

type Events = {
  /** How loud it is, 0 to 1, and how long the recording is by now. `values` are the steps since the last time, thirty a second. */
  level: (e: { value: number; seconds: number; values: number[] }) => void;
  /**
   * It ended without being asked, and stop() hands over what there is. interrupted: a call, an alarm, or the microphone went away.
   * left: the app was left. full: maxSeconds. broken: it couldn't be written, most likely because the phone is full.
   */
  ended: (e: { reason: "interrupted" | "left" | "full" | "broken" }) => void;
};

declare class ReadAlong extends NativeModule<Events> {
  /** Asks for the microphone. */
  ask(): Promise<{ microphone: boolean }>;
  /** Throws when there is no microphone to be had, during a call for instance. */
  start(options: ReadAlongOptions): Promise<void>;
  /** While this is on nothing is kept and nothing is listened to. */
  hold(on: boolean): Promise<void>;
  /** Ends it. null when nothing was recorded. */
  stop(): Promise<ReadAlongRecording | null>;
}

export default requireOptionalNativeModule<ReadAlong>("ReadAlong");
