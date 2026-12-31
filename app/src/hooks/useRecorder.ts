// Records the voice and turns its loudness into a number the face can follow.
import { AudioQuality, IOSOutputFormat, createAudioPlayer, requestRecordingPermissionsAsync, setAudioModeAsync, setIsAudioActiveAsync, useAudioRecorder, type RecordingOptions, type RecordingStatus } from "expo-audio";
import { Directory, File, Paths } from "expo-file-system";
import { useCallback, useEffect, useRef, useState } from "react";
import { Platform } from "react-native";
import { useSharedValue, withTiming } from "react-native-reanimated";

/** Mono AAC, about half a megabyte a minute. The same file on iPhone and Android. */
const VOICE: RecordingOptions = {
  extension: ".m4a",
  sampleRate: 44100,
  numberOfChannels: 1,
  bitRate: 96000,
  isMeteringEnabled: true,
  directory: "document",
  android: { outputFormat: "mpeg4", audioEncoder: "aac", audioSource: "mic" },
  ios: { outputFormat: IOSOutputFormat.MPEG4AAC, audioQuality: AudioQuality.HIGH },
  web: { mimeType: "audio/webm", bitsPerSecond: 96000 },
};
export const MAX_SECONDS = 10 * 60;
const BARS = 56;

export type Phase = "idle" | "starting" | "recording" | "paused";
export interface Recording {
  uri: string;
  seconds: number;
  levels: number[];
}

/** iPhone reports the average level, Android the peak, which sits higher. */
const loudness = (db = -160) => {
  const floor = Platform.OS === "android" ? -42 : -50;
  return Math.pow(Math.min(1, Math.max(0, (db - floor) / -floor)), 1.3);
};

/** Squeezes any number of samples into a fixed number of bars, scaled so the loudest one is full height. */
function toBars(samples: number[]): number[] {
  if (!samples.length) return Array.from({ length: BARS }, () => 0.1);
  const out = Array.from({ length: BARS }, (_, k) => {
    const part = samples.slice(Math.floor((k * samples.length) / BARS), Math.max(Math.floor((k * samples.length) / BARS) + 1, Math.floor(((k + 1) * samples.length) / BARS)));
    return part.reduce((a, b) => a + b, 0) / Math.max(1, part.length);
  });
  const top = Math.max(0.05, ...out);
  return out.map((v) => Math.round(Math.max(0.08, v / top) * 100) / 100);
}

/** Good enough to save a recording at once: 96 kilobits for every second. */
const roughLength = (uri: string): number => ((new File(uri).size ?? 0) * 8) / 96000;

/** The length of a finished recording, asked from the file itself. Needs the app in front: Android stops all timers behind it. */
export async function lengthOf(uri: string): Promise<number> {
  const player = createAudioPlayer({ uri });
  try {
    for (let k = 0; k < 40 && !(player.isLoaded && player.duration > 0); k++) await new Promise((r) => setTimeout(r, 50));
    return player.duration;
  } finally {
    player.remove();
  }
}

/** What was thrown away really goes. */
export function discard(r: Recording | null): void {
  try {
    if (r) new File(r.uri).delete();
  } catch {}
}

/**
 * Recordings that ended while nobody was looking, and whose app was closed before they could be put away. Listed once, at the
 * start, before a new one can lie next to them. What was thrown away isn't here: that is deleted at once.
 */
const left: File[] = ["ExpoAudio", "Audio"].flatMap((name) => {
  try {
    const d = new Directory(Paths.document, name);
    return d.exists ? d.list().filter((f): f is File => f instanceof File) : [];
  } catch {
    return [];
  }
});
export async function findLostRecordings(keep: (r: Recording) => Promise<unknown>): Promise<void> {
  for (const f of left.splice(0)) {
    // One that was cut off in the middle can't be played, so its length stays 0.
    const seconds = (f.size ?? 0) > 18_000 ? await lengthOf(f.uri).catch(() => 0) : 0;
    const r = { uri: f.uri, seconds: Math.min(MAX_SECONDS, seconds), levels: toBars([]) };
    if (seconds >= 1.5) await keep(r).catch(() => {});
    else discard(r);
  }
}

/** `onEnded`: the recording stopped without us asking: ten minutes are full, or Stop was pressed in Android's notification. */
export function useRecorder(onEnded: (r: Recording | null) => void) {
  /** 0 to 1, follows the voice. */
  const level = useSharedValue(0);
  const [phase, setPhase] = useState<Phase>("idle");
  const [seconds, setSeconds] = useState(0);
  const samples = useRef<number[]>([]);
  /** True from the first word until somebody, or something, stops it. */
  const running = useRef(false);
  const lastSeconds = useRef(0);
  const heard = useRef<(s: RecordingStatus) => void>(() => {});
  // The recorder keeps the first listener it gets, so this one only passes the news on.
  const recorder = useAudioRecorder(VOICE, (s) => heard.current(s));
  useEffect(() => {
    heard.current = (s) => {
      if (!s.isFinished || !running.current) return;
      running.current = false;
      level.set(withTiming(0, { duration: 80 }));
      setPhase("idle");
      void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
      // Handed over at once, without waiting for anything: the app may be behind another one, and be closed there.
      onEnded(s.url ? { uri: s.url, seconds: Math.min(MAX_SECONDS, roughLength(s.url)), levels: toBars(samples.current) } : null);
    };
  }, [onEnded, level]);

  useEffect(() => {
    if (phase !== "recording" && phase !== "paused") return;
    const timer = setInterval(() => {
      const s = recorder.getStatus();
      const now = s.isRecording ? loudness(s.metering) : 0;
      // Quick to open, a little slower to close, like a real mouth.
      level.set(withTiming(now, { duration: now > level.get() ? 45 : 120 }));
      if (s.isRecording) samples.current.push(now);
      if (!running.current) return;
      lastSeconds.current = Math.max(lastSeconds.current, s.durationMillis / 1000);
      setSeconds(Math.floor(lastSeconds.current));
      // A phone call or Siri pauses the recorder without telling anyone.
      setPhase((p) => (p === "recording" && !s.isRecording ? "paused" : p === "paused" && s.isRecording ? "recording" : p));
    }, 60);
    return () => clearInterval(timer);
  }, [phase, recorder, level]);

  const start = useCallback(async (): Promise<"ok" | "denied" | "failed"> => {
    setPhase("starting");
    try {
      const { granted } = await requestRecordingPermissionsAsync();
      if (!granted) {
        setPhase("idle");
        return "denied";
      }
      samples.current = [];
      setSeconds(0);
      lastSeconds.current = 0;
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true, allowsBackgroundRecording: true, interruptionMode: "doNotMix" });
      await recorder.prepareToRecordAsync();
      // The phone itself keeps the limit: with the screen off nothing in here is running.
      recorder.record({ forDuration: MAX_SECONDS });
      running.current = true;
      setPhase("recording");
      return "ok";
    } catch {
      // Half started, it would keep the microphone and refuse the next try.
      running.current = false;
      await recorder.stop().catch(() => {});
      setPhase("idle");
      return "failed";
    }
  }, [recorder]);

  const resume = useCallback(async () => {
    await setIsAudioActiveAsync(true).catch(() => {});
    // Goes on with the ten minutes it was started with.
    recorder.record();
    setPhase("recording");
  }, [recorder]);

  const stop = useCallback(async (): Promise<Recording | null> => {
    // It ended by itself a moment ago, and that recording is already on its way.
    if (!running.current) return null;
    running.current = false;
    // Read first: it says 0 once the recorder has stopped.
    const length = Math.max(lastSeconds.current, recorder.getStatus().durationMillis / 1000);
    level.set(withTiming(0, { duration: 80 }));
    setPhase("idle");
    await recorder.stop();
    // Otherwise everything that plays afterwards comes out of the earpiece.
    await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
    return recorder.uri ? { uri: recorder.uri, seconds: Math.min(MAX_SECONDS, length), levels: toBars(samples.current) } : null;
  }, [recorder, level]);

  return { phase, seconds, level, start, stop, resume };
}
