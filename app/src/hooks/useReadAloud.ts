// Somebody reads the story out loud: records it, knows which word they are at, and ends by itself when the last one was said.
// On iPhone our own part (modules/read-along) records and says how loud it is, everywhere else the ordinary recorder does. The place in the story
// follows the voice and the breaths between the sentences.
import { requestRecordingPermissionsAsync } from "expo-audio";
import * as Haptics from "expo-haptics";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { AccessibilityInfo, AppState } from "react-native";
import { useSharedValue, withSequence, withTiming, type SharedValue } from "react-native-reanimated";

import ReadAlong from "../../modules/read-along";
import { follow, type End, type Follower, type Verdict } from "@/lib/follow";
import { sayFirst } from "@/lib/say";
import { SENTENCES, WORDS } from "@/lib/story";
import { discard, useRecorder, type Recording } from "./useRecorder";

/** Nobody needs longer for 41 words. */
const MAX_SECONDS = 120;
/** A microphone that says nothing for this long isn't listening. */
const DEAD = 3000;

/** Everything judge() in lib/follow.ts needs, and the recording. */
export interface Read {
  recording: Recording | null;
  how: End;
  verdict: Verdict;
  /** How much of the story was over, 0 to 1. */
  share: number;
  heard: { story: number; all: number };
}

interface News {
  /** The steps since the last time, and the time at the last one, in seconds. */
  level(values: number[], at: number): void;
  /** Ended without being asked. */
  ended(): void;
}
interface Ear {
  /** 0 to 1, follows the voice. */
  level: SharedValue<number>;
  ask(): Promise<boolean>;
  start(held: boolean): Promise<boolean>;
  hold(on: boolean): Promise<void>;
  stop(): Promise<Recording | null>;
}

function useOwnEar(news: RefObject<News>): Ear {
  const own = ReadAlong!;
  const level = useSharedValue(0);
  useEffect(() => {
    const on = [
      own.addListener("level", ({ values, seconds }) => {
        // A tenth of a second comes at once, so the mouth plays it step by step.
        level.set(withSequence(...values.map((v) => withTiming(v, { duration: 1000 / 30 }))));
        news.current.level(values, seconds);
      }),
      own.addListener("ended", () => news.current.ended()),
    ];
    return () => {
      for (const s of on) s.remove();
    };
  }, [own, level, news]);
  const ask = useCallback(async () => (await own.ask()).microphone, [own]);
  const start = useCallback(
    (held: boolean) =>
      own.start({ maxSeconds: MAX_SECONDS, held, buzz: held }).then(
        () => true,
        () => false,
      ),
    [own],
  );
  const hold = useCallback(
    async (on: boolean) => {
      await own.hold(on);
      if (on) level.set(withTiming(0, { duration: 80 }));
    },
    [own, level],
  );
  const stop = useCallback(async () => {
    level.set(withTiming(0, { duration: 80 }));
    return own.stop();
  }, [own, level]);
  return { level, ask, start, hold, stop };
}

function useRecorderEar(news: RefObject<News>): Ear {
  /** It stopped by itself, and this is what it left. */
  const left = useRef<Recording | null>(null);
  const onEnded = useCallback(
    (r: Recording | null) => {
      left.current = r;
      news.current.ended();
    },
    [news],
  );
  const { phase, level, start: record, stop: end } = useRecorder(onEnded);
  useEffect(() => {
    // A call pauses it. The story is short, so it ends here and can be read again.
    if (phase === "paused") news.current.ended();
    if (phase !== "recording") return;
    const from = performance.now();
    const timer = setInterval(() => news.current.level([level.get()], (performance.now() - from) / 1000), 50);
    return () => clearInterval(timer);
  }, [phase, level, news]);
  const ask = useCallback(async () => (await requestRecordingPermissionsAsync()).granted, []);
  const start = useCallback(async () => {
    left.current = null;
    return (await record()) === "ok";
  }, [record]);
  const hold = useCallback(async () => {}, []);
  const stop = useCallback(async () => (await end().catch(() => null)) ?? left.current, [end]);
  return { level, ask, start, hold, stop };
}

const useEar = ReadAlong ? useOwnEar : useRecorderEar;

export function useReadAloud(onEnd: (r: Read) => void) {
  const [phase, setPhase] = useState<"idle" | "starting" | "reading">("idle");
  /** The word that is being said. As many as there are when all of them are. */
  const [now, setNow] = useState(0);
  const story = useRef<Follower | null>(null);
  const running = useRef(false);
  /** The time in the recording, in seconds. */
  const clock = useRef(0);
  /** With a screen reader: it says each sentence, and nothing else ends the reading before the last one. */
  const guided = useRef(false);
  const news = useRef<News>({ level: () => {}, ended: () => {} });
  const { level, ask, start: listen, hold, stop } = useEar(news);
  const watch = useRef<ReturnType<typeof setTimeout>>(undefined);

  const finish = useCallback(
    async (how: End) => {
      if (!running.current) return;
      running.current = false;
      clearTimeout(watch.current);
      const f = story.current!;
      const recording = await stop().catch(() => null);
      setPhase("idle");
      onEnd({ recording, how, verdict: f.verdict(), share: f.now() / WORDS.length, heard: f.heardOf() });
    },
    [stop, onEnd],
  );

  /** Set anew with every sound: headphones that go away can take the microphone with them, also in the middle, and nobody says so. */
  const expectSound = useCallback(() => {
    clearTimeout(watch.current);
    // While a screen reader speaks nothing is listened to.
    if (!guided.current) watch.current = setTimeout(() => void finish(clock.current > 0 ? "cut" : "dead"), DEAD);
  }, [finish]);

  useEffect(() => {
    const show = () => {
      const f = story.current;
      if (!f || !running.current) return;
      setNow(f.now());
      if (!guided.current && f.done()) void finish("read");
    };
    news.current = {
      level: (values, at) => {
        if (running.current) expectSound();
        clock.current = at;
        values.forEach((v, k) => story.current?.level(v, at - (values.length - 1 - k) / 30));
        show();
      },
      ended: () => void finish("cut"),
    };
  }, [finish, expectSound]);

  // Nobody reads it from another app, and a microphone that stays on there would only frighten people.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => s === "background" && void finish("cut"));
    return () => sub.remove();
  }, [finish]);
  /** The screen can be gone before the microphone is on. */
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
      if (!running.current) return;
      running.current = false;
      clearTimeout(watch.current);
      void stop().then(discard, () => {});
    };
  }, [stop]);

  /** One sentence after the other: the phone says it and buzzes, they say it. What the phone says is never in the recording. */
  const guide = useCallback(async () => {
    for (const sentence of SENTENCES) {
      await hold(true);
      await sayFirst(sentence);
      if (!running.current) return;
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      await wait(200);
      await hold(false);
      const from = clock.current;
      const f = story.current!;
      // Until they have said something and are quiet again. Whoever says nothing for a while hears the next one.
      for (let k = 0; k < 90 && running.current; k++) {
        await wait(100);
        const spoke = f.quiet() < clock.current - from;
        if (spoke ? f.quiet() > 1 : k > 70) break;
      }
      if (!running.current) return;
    }
    await finish("read");
  }, [finish, hold]);

  const start = useCallback(async (): Promise<"ok" | "denied" | "failed"> => {
    setPhase("starting");
    const spoken = await AccessibilityInfo.isScreenReaderEnabled().catch(() => false);
    guided.current = spoken && !!ReadAlong;
    if (!(await ask().catch(() => false))) {
      setPhase("idle");
      return "denied";
    }
    if (spoken) {
      await sayFirst(guided.current ? "You hear the story one sentence at a time. Say each one after the buzz." : "Recording starts after the buzz. Say the story, and tap twice when you are done.");
      if (!guided.current) await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    }
    clock.current = 0;
    story.current = follow(WORDS);
    setNow(0);
    if (!(await listen(guided.current))) {
      setPhase("idle");
      return "failed";
    }
    if (!here.current) {
      void stop().then(discard, () => {});
      return "ok";
    }
    running.current = true;
    setPhase("reading");
    if (guided.current) void guide();
    else expectSound();
    return "ok";
  }, [ask, expectSound, guide, listen, stop]);

  const press = useCallback(() => void finish("pressed"), [finish]);
  return { phase, now, level, start, stop: press };
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
