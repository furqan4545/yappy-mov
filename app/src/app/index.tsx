// The whole app is this button: tap, say what you feel, tap again.
import * as Haptics from "expo-haptics";
import { useKeepAwake } from "expo-keep-awake";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Alert, BackHandler, Linking, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import Animated, { FadeIn, FadeOut, useAnimatedStyle, useDerivedValue, useReducedMotion, useSharedValue, withDelay, withSequence, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Closed } from "@/components/Closed";
import { First } from "@/components/First";
import { HomeBar } from "@/components/HomeBar";
import { Lyrics } from "@/components/Lyrics";
import { Button } from "@/components/Press";
import { Timer } from "@/components/Timer";
import { Yappy } from "@/components/Yappy";
import { MAX_SECONDS, discard, lengthOf, useRecorder, type Recording } from "@/hooks/useRecorder";
import { useStore } from "@/hooks/useStore";
import { computer } from "@/lib/connect";
import { firstRun, macWaits, ownWordsNext, story } from "@/lib/first";
import { inFront } from "@/lib/front";
import { OFFLINE, online } from "@/lib/online";
import { firstScreen, gate, known, missing, silence, titleOf } from "@/lib/gate";
import { VOICE, addRecording, fileOf, library, patchItem } from "@/lib/library";
import { sayFirst } from "@/lib/say";
import { EASE_IN_OUT, EASE_OUT, MAX_WIDTH, YELLOW, space, type as t, useColors } from "@/theme";

/** The words fill in once, the first time the app opens. After that they just stand there. */
let greeted = false;
/** How far the mouth is open when nobody is talking. */
const REST = 0.8;

/** Somebody new reads our short story first: it becomes their first video. It never comes in the middle of something else. And nobody records
 *  anything before there is a Mac that can make a video of it. */
export default function Index() {
  const due = useStore(story);
  const run = useStore(firstRun);
  const waits = useStore(macWaits);
  const why = gate(useStore(computer), useStore(known), useStore(silence));
  const [busy, setBusy] = useState(false);
  const [on, setOn] = useState(false);
  const now = firstScreen({ gate: why, busy, story: { due, on, read: !!(run.id ?? run.before) }, macWaits: waits });
  if ((now === "story") !== on) setOn(now === "story");

  // The button to record comes and goes by itself. Whoever can't see the screen hears it, and whoever finished the setup feels it in the hand.
  const before = useRef(why);
  useEffect(() => {
    const was = before.current;
    before.current = why;
    if (was === why || was === "asking" || !inFront.get()) return;
    if (why !== "open") return why === "asking" ? undefined : AccessibilityInfo.announceForAccessibility(`${titleOf(why)}. ${why === "setup" ? missing() : ""}`);
    if (was === "setup") void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    AccessibilityInfo.announceForAccessibility("Your Mac is ready. You can record now.");
  }, [why]);
  return now === "story" ? <First /> : now === "home" || why === "open" ? <Home onBusy={setBusy} /> : <Closed why={why} />;
}

function Home({ onBusy }: { onBusy: (busy: boolean) => void }) {
  const c = useColors();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const reduced = useReducedMotion();

  const landed = useRef<(r: Recording | null) => void>(() => {});
  const onEnded = useCallback((r: Recording | null) => landed.current(r), []);
  const { phase, seconds, level, start, stop, resume } = useRecorder(onEnded);
  /** From the tap until the microphone is on, so a second tap can't start a second recording. */
  const starting = useRef(false);
  const talking = phase === "recording" || phase === "paused";
  /** The microphone is really on. A phone call switches it off in the middle. */
  const recording = phase === "recording";

  const open = useSharedValue(REST);
  const press = useSharedValue(1);
  const squash = useSharedValue(1);
  const filled = useSharedValue(greeted || reduced ? 1 : 0);
  const [saving, setSaving] = useState(false);
  const busy = phase !== "idle" || saving;
  useEffect(() => onBusy(busy), [busy, onBusy]);
  /** Right after their first film. From then on it asks how they feel. */
  const next = ownWordsNext(useStore(library));
  const away = useStore(silence);
  const net = useStore(online);
  /** 1 while the mouth follows the voice. */
  const live = useSharedValue(0);

  useEffect(() => {
    if (!greeted && !reduced) filled.set(withDelay(500, withTiming(1, { duration: 1500, easing: EASE_IN_OUT })));
    greeted = true;
  }, [filled, reduced]);

  // The mouth is wherever the voice puts it while recording, and where `open` says the rest of the time.
  const mouth = useDerivedValue(() => (live.get() === 1 ? 0.06 + level.get() * 0.94 : open.get()));

  const begin = async () => {
    if (starting.current) return;
    starting.current = true;
    try {
      await reallyBegin();
    } finally {
      starting.current = false;
    }
  };
  const reallyBegin = async () => {
    // The phone must not talk into the recording, so a screen reader finishes first and a buzz is the signal.
    const spoken = await AccessibilityInfo.isScreenReaderEnabled().catch(() => false);
    if (spoken) {
      await sayFirst("Recording starts after the buzz. Tap again when you are done.");
      // Before it begins: an iPhone doesn't buzz while it records.
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } else void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const r = await start();
    if (r === "ok") live.set(1);
    else if (r === "denied") {
      Alert.alert("Yappy.mov can’t hear you", "Turn on the microphone for Yappy.mov in Settings.", [
        { text: "Not now", style: "cancel" },
        { text: "Open Settings", onPress: () => void Linking.openSettings() },
      ]);
    } else Alert.alert("The microphone is busy", "Another app may be using it. Close it and try again.");
  };

  /** `ended`: the recording that is already there, when it stopped by itself. */
  const finish = useCallback(async (ended?: Recording | null) => {
    setSaving(true);
    // The mouth snaps shut, the toy gives a little, and the phone feels it land.
    live.set(0);
    open.set(withTiming(0, { duration: reduced ? 0 : 90 }));
    squash.set(reduced ? 1 : withSequence(withDelay(80, withTiming(0.94, { duration: 50 })), withTiming(1, { duration: 220, easing: EASE_OUT })));
    setTimeout(() => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy), reduced ? 0 : 80);
    const rec: Recording | null = ended === undefined ? await stop().catch(() => null) : ended;
    setTimeout(() => {
      open.set(withTiming(REST, { duration: 260, easing: EASE_OUT }));
      setSaving(false);
    }, 900);
    if (!rec) {
      if (ended === null) Alert.alert("The recording stopped", "Your phone needed the microphone for something else. Please say it again.");
      return;
    }
    if (rec.seconds < 1.5) {
      discard(rec);
      Alert.alert("That was very short", "Say a little more: a few sentences is plenty.");
      return;
    }
    const item = await addRecording(rec.uri, rec.seconds, rec.levels);
    // It was saved with a rough length. The file knows the real one.
    if (ended) void lengthOf(fileOf(item.id, VOICE).uri).then((s) => s > 0 && patchItem(item.id, { seconds: Math.min(MAX_SECONDS, s) }), () => {});
    router.push({ pathname: "/make/[id]", params: { id: item.id } });
  }, [live, open, reduced, router, squash, stop]);
  useEffect(() => {
    landed.current = (r) => void finish(r);
  }, [finish]);

  const startOver = useCallback(() => {
    Alert.alert("Start over?", "What you just said will be thrown away.", [
      { text: "Keep recording", style: "cancel" },
      {
        text: "Throw away",
        style: "destructive",
        onPress: () => {
          live.set(0);
          open.set(withTiming(REST, { duration: 260, easing: EASE_OUT }));
          void stop().then(discard, () => {});
        },
      },
    ]);
  }, [live, open, stop]);

  // Android's back button must not silently lose a recording.
  useEffect(() => {
    if (!talking) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      startOver();
      return true;
    });
    return () => sub.remove();
  }, [talking, startOver]);

  // On its side the words stand next to the face.
  const wide = width > height;
  const short = height < 620;
  const face = wide ? Math.min(340, width * 0.34, height * 0.62) : Math.min(340, width * 0.68, height * (short ? 0.36 : 0.32));
  const body = useAnimatedStyle(() => ({ transform: [{ scale: press.get() }, { scaleY: squash.get() }] }));
  const fade = reduced ? {} : { entering: FadeIn.duration(200), exiting: FadeOut.duration(140) };

  return (
    <View style={[styles.stage, { backgroundColor: c.stage, paddingTop: insets.top + space.s, paddingBottom: Math.max(insets.bottom, space.l), paddingLeft: Math.max(insets.left, space.xl), paddingRight: Math.max(insets.right, space.xl) }]}>
      {talking ? <StayAwake /> : null}

      <View style={wide ? styles.sideBySide : styles.stacked}>
      <View style={wide ? styles.half : [styles.top, short && { minHeight: 90 }]}>
        {talking ? (
          <Animated.View key="timer" {...fade} style={styles.center}>
            <Timer seconds={seconds} on={recording} />
          </Animated.View>
        ) : (
          <Animated.View key="ask" exiting={reduced ? undefined : FadeOut.duration(140)} style={{ width: "100%" }}>
            <Lyrics text={next ? "Now say something of your own." : "What are you feeling?"} progress={filled} color={YELLOW} style={short ? t.display : t.question} />
          </Animated.View>
        )}
      </View>

      <View style={wide ? styles.half : styles.middle}>
        <Pressable
          onPress={() => (saving || phase === "starting" ? undefined : phase === "paused" ? void resume() : talking ? void finish() : void begin())}
          onPressIn={() => press.set(withTiming(reduced ? 1 : 0.95, { duration: 100, easing: EASE_OUT }))}
          onPressOut={() => press.set(withTiming(1, { duration: 180, easing: EASE_OUT }))}
          hitSlop={24}
          pressRetentionOffset={40}
          accessibilityRole="button"
          accessibilityLabel={phase === "paused" ? "Go on recording" : talking ? "Stop recording" : "Record your voice"}
          accessibilityHint={talking ? undefined : "Say what you feel. It becomes a video."}
          testID="record"
        >
          <Animated.View style={body}>
            <Yappy width={face} open={mouth} mic={{ on: recording, level }} />
          </Animated.View>
        </Pressable>
        <Text style={[t.headline, styles.hint, { color: c.onStage }]} accessibilityLiveRegion={talking || phase === "starting" ? "none" : "polite"}>
          {phase === "paused" ? "Paused. Tap to go on" : talking ? "Recording. Tap when you’re done" : "Tap and talk"}
        </Text>
        {/* It was ready when it was last there. So this one waits here for it, and that is said before and not after. */}
        {away && !talking ? <Text style={[t.small, styles.away, { color: c.onStageSoft }]} maxFontSizeMultiplier={1.4}>{net ? "Your Mac doesn’t answer right now." : OFFLINE} Your recording waits here.</Text> : null}
      </View>
      </View>

      <View style={styles.bottom}>
        {talking ? (
          <Animated.View key="over" {...fade} style={styles.center}>
            <Button title="Start over" kind="stageQuiet" onPress={startOver} />
          </Animated.View>
        ) : (
          <Animated.View key="bar" {...fade}>
            <HomeBar />
          </Animated.View>
        )}
      </View>
    </View>
  );
}

function StayAwake() {
  useKeepAwake();
  return null;
}

const styles = StyleSheet.create({
  stage: { flex: 1, alignItems: "center" },
  top: { width: "100%", maxWidth: MAX_WIDTH, minHeight: 150, justifyContent: "center", alignItems: "center", flexGrow: 2 },
  middle: { alignItems: "center", justifyContent: "center", flexGrow: 3 },
  stacked: { flex: 1, width: "100%", alignItems: "center" },
  sideBySide: { flex: 1, width: "100%", maxWidth: 1000, flexDirection: "row", alignItems: "center", gap: space.xl },
  half: { flex: 1, alignItems: "center", justifyContent: "center" },
  /** Far enough down for the red ring at its widest. */
  hint: { marginTop: space.xxl, textAlign: "center" },
  away: { marginTop: space.s, textAlign: "center", maxWidth: 320 },
  bottom: { width: "100%", maxWidth: MAX_WIDTH, minHeight: 64, justifyContent: "flex-end" },
  center: { alignItems: "center" },
});
