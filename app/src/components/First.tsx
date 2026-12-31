// The very first thing somebody sees: our short story. They read it out loud, it lights up word by word, and it becomes their
// first video. Home shows this in its place for as long as lib/first.ts says so. See docs/first-video.md.
import * as Haptics from "expo-haptics";
import { useKeepAwake } from "expo-keep-awake";
import { useIsFocused, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Alert, BackHandler, Linking, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import Animated, { FadeIn, FadeOut, useAnimatedStyle, useDerivedValue, useReducedMotion, useSharedValue, withDelay, withSequence, withSpring, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useReadAloud, type Read } from "@/hooks/useReadAloud";
import { discard, type Recording } from "@/hooks/useRecorder";
import { useStore } from "@/hooks/useStore";
import { computer } from "@/lib/connect";
import { firstRun, leaveStory, readAgain, storyOver, storyRead, takePhotos } from "@/lib/first";
import { judge, type Outcome } from "@/lib/follow";
import { addRecording, getItem, library, removeItem } from "@/lib/library";
import { agreedTo, settings } from "@/lib/settings";
import { WORDS } from "@/lib/story";
import { forgetInStudio, makeFirst } from "@/lib/sync";
import { EASE_OUT, HIT, INK, MAX_WIDTH, YELLOW, radius, space, type as t, useColors } from "@/theme";
import { FirstMac } from "./FirstMac";
import { FirstPhotos } from "./FirstPhotos";
import { Icon } from "./Icon";
import { Press } from "./Press";
import { StoryWords } from "./StoryWords";
import { Yappy } from "./Yappy";

/** How far the mouth is open when nobody is talking. */
const REST = 0.8;
/** The happy moment after the last word. */
const CHEER = 1300;

export function First() {
  const c = useColors();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const run = useStore(firstRun);
  const item = useStore(library).find((i) => i.id === run.id);
  const own = useStore(computer);
  const chosen = useStore(settings);
  const ready = !!own && (agreedTo("own", chosen) || agreedTo("first", chosen));
  /** Reading is over and it went well: a moment to be happy before anything is asked. */
  const [cheering, setCheering] = useState(false);
  /** It is on its way, and the next screen is coming. */
  const [gone, setGone] = useState(false);

  const step = gone ? "gone" : cheering || !item || item.phase !== "draft" ? "read" : !run.asked ? "photos" : ready ? "gone" : "mac";

  // Sent off as soon as there is a Mac to send it to, and nothing else lies on top of this screen any more.
  const send = item && item.phase === "draft" && run.asked && ready && !cheering && !gone ? item.id : null;
  const here = useIsFocused();
  /** A sheet was open until a moment ago, and it has to be out of the way before the next screen can come. */
  const covered = useRef(false);
  useEffect(() => {
    if (!here) covered.current = true;
    if (!here || !send) return;
    const timer = setTimeout(() => {
      setGone(true);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      storyOver();
      makeFirst(send);
      router.push({ pathname: "/video/[id]", params: { id: send } });
      // Only when the other screen covers this one, or home would flash up in between.
      setTimeout(leaveStory, 800);
    }, covered.current ? 450 : 0);
    return () => clearTimeout(timer);
  }, [here, send, router]);

  const skip = () => {
    storyOver();
    leaveStory();
  };

  return (
    <View style={[styles.stage, { backgroundColor: c.stage, paddingTop: insets.top + space.s, paddingBottom: Math.max(insets.bottom, space.l), paddingLeft: Math.max(insets.left, space.xl), paddingRight: Math.max(insets.right, space.xl) }]}>
      {step === "read" ? (
        <Reading wide={width > height} onCheer={setCheering} onSkip={skip} />
      ) : step === "photos" || step === "mac" ? (
        <Animated.View key={step} entering={FadeIn.duration(260)} style={styles.fill}>
          <View style={styles.bar}>
            {step === "photos" ? <Quiet title="Read it again" onPress={() => readAgain()} /> : <Quiet title="Back" onPress={() => firstRun.set((r) => ({ ...r, asked: false }))} />}
            <Quiet title="Skip" onPress={skip} />
          </View>
          {step === "photos" ? <FirstPhotos item={item!} ready={ready} /> : <FirstMac />}
        </Animated.View>
      ) : null}
    </View>
  );
}

function Reading({ wide, onCheer, onSkip }: { wide: boolean; onCheer: (on: boolean) => void; onSkip: () => void }) {
  const c = useColors();
  const { width, height } = useWindowDimensions();
  const reduced = useReducedMotion();
  const ended = useRef<(r: Read) => void>(() => {});
  const { phase, now, level, start, stop } = useReadAloud(useCallback((r: Read) => ended.current(r), []));
  const [happy, setHappy] = useState(false);
  const leaving = useRef(false);
  const reading = phase === "reading";
  /** What was read before, until there is something better. Whoever leaves without that finds it with their videos. */
  const spare = useRef<Recording | null>(null);
  useEffect(() => () => keep(spare.current), []);

  const open = useSharedValue(REST);
  const live = useSharedValue(0);
  const press = useSharedValue(1);
  const hop = useSharedValue(1);
  // The mouth is wherever the voice puts it while somebody reads, and where `open` says the rest of the time.
  const mouth = useDerivedValue(() => (live.get() === 1 ? 0.06 + level.get() * 0.94 : open.get()));
  const body = useAnimatedStyle(() => ({ transform: [{ scale: press.get() * hop.get() }] }));

  const begin = async () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const r = await start();
    if (r === "ok") live.set(1);
    else if (r === "denied")
      Alert.alert("Yappy.mov can’t hear you", "Turn on the microphone for Yappy.mov in Settings, and then read the story.", [
        { text: "Not now", style: "cancel" },
        { text: "Open Settings", onPress: () => void Linking.openSettings() },
      ]);
    else Alert.alert("The microphone is busy", "Another app may be using it. Close it and try again.");
  };

  const cheer = async (r: Recording) => {
    onCheer(true);
    setHappy(true);
    open.set(withTiming(1, { duration: 120, easing: EASE_OUT }));
    if (!reduced) hop.set(withSequence(withTiming(0.94, { duration: 70 }), withTiming(1.1, { duration: 160, easing: EASE_OUT }), withSpring(1, { duration: 420, dampingRatio: 0.7 })));
    setTimeout(() => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success), reduced ? 0 : 70);
    AccessibilityInfo.announceForAccessibility("Got it!");
    try {
      const item = await addRecording(r.uri, r.seconds, r.levels);
      const before = storyRead(item.id);
      const old = before ? getItem(before) : undefined;
      if (old && (old.phase === "draft" || old.phase === "failed")) {
        await takePhotos(old, item.id);
        forgetInStudio(old);
        removeItem(old.id);
      }
    } catch {
      setHappy(false);
      onCheer(false);
      return Alert.alert("It wasn’t saved", "Your phone may be out of space.");
    }
    discard(spare.current);
    spare.current = null;
    setTimeout(() => {
      setHappy(false);
      onCheer(false);
    }, CHEER);
  };

  const finish = (r: Read) => {
    live.set(0);
    open.set(withTiming(REST, { duration: reduced ? 0 : 260, easing: EASE_OUT }));
    const rec = r.recording;
    if (leaving.current) {
      // Skipped in the middle. What was said isn't thrown away: it lies with their videos.
      keep(rec);
      return onSkip();
    }
    if (!rec || r.how === "dead") {
      discard(rec);
      return Alert.alert("The microphone is busy", "Another app may be using it. Close it and try again.");
    }
    const what = judge({ ...r, seconds: rec.seconds });
    if (what === "whole") return void cheer(rec);
    if (what === "nothing") {
      discard(rec);
      return Alert.alert("We didn’t hear you", "Tap Start and read the words out loud.");
    }
    // What somebody says in their own words is theirs, whatever comes next.
    if (what === "other") keep(rec);
    const { title, text, use, again = "Read it again" } = what === "part" && r.how === "cut" ? cut(rec) : SAY[what];
    Alert.alert(title, text, [
      use ? { text: use, onPress: () => void cheer(rec) } : { text: "Not now", style: "cancel", onPress: () => (what === "other" ? undefined : keep(rec)) },
      {
        text: again,
        isPreferred: true,
        onPress: () => {
          if (what === "other") return;
          discard(spare.current);
          spare.current = rec;
        },
      },
    ]);
  };
  useEffect(() => {
    ended.current = finish;
  });

  const skip = () => {
    if (!reading) return onSkip();
    leaving.current = true;
    stop();
  };

  // Android's back button ends the reading, like the button does.
  useEffect(() => {
    if (!reading) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      stop();
      return true;
    });
    return () => sub.remove();
  }, [reading, stop]);

  const face = wide ? Math.min(200, width * 0.24, height * 0.42) : Math.min(140, width * 0.34, height * 0.15);
  const fadeIn = reduced ? undefined : FadeIn.duration(180);
  return (
    <Animated.View exiting={reduced ? undefined : FadeOut.duration(160)} style={styles.fill}>
      {reading ? <StayAwake /> : null}
      <View style={[styles.bar, styles.top, wide && styles.long]}>
        <View style={styles.lead}>
          {/* The longest one keeps its place, or the story would change its size in the best moment. */}
          <Text style={[t.title, { color: c.onStage, opacity: reading || happy ? 0 : 1 }]} accessibilityRole="header" accessibilityElementsHidden={reading || happy} importantForAccessibility={reading || happy ? "no-hide-descendants" : "auto"} maxFontSizeMultiplier={1.35}>
            Tap Start and read this out loud. It becomes your first video.
          </Text>
          {happy ? (
            <Animated.Text key="happy" entering={fadeIn} style={[t.question, styles.over, { color: YELLOW }]} maxFontSizeMultiplier={1.35}>
              Got it!
            </Animated.Text>
          ) : reading ? (
            <Animated.Text key="reading" entering={fadeIn} style={[t.title, styles.over, { color: c.onStage }]} maxFontSizeMultiplier={1.35}>
              Yappy is listening. Read it out loud.
            </Animated.Text>
          ) : null}
        </View>
        <View style={{ opacity: happy ? 0 : 1 }} pointerEvents={happy ? "none" : "auto"}>
          <Quiet title="Skip" onPress={skip} />
        </View>
      </View>
      <View style={wide ? styles.sideBySide : styles.stacked}>
        <StoryWords reading={reading || happy} now={happy ? WORDS.length : now} />
        <View style={styles.button}>
          <Pressable
            onPress={() => (happy || phase === "starting" ? undefined : reading ? stop() : void begin())}
            onPressIn={() => press.set(withTiming(reduced ? 1 : 0.95, { duration: 100, easing: EASE_OUT }))}
            onPressOut={() => press.set(withDelay(20, withTiming(1, { duration: 180, easing: EASE_OUT })))}
            hitSlop={24}
            pressRetentionOffset={40}
            accessibilityRole="button"
            accessibilityLabel={reading ? "I’m done reading" : "Start"}
            accessibilityHint={reading ? undefined : "Records you while you read the story."}
            testID="read"
          >
            <Animated.View style={[body, styles.button]}>
              <Yappy width={face} open={mouth} mic={{ on: reading, level }} />
              <View style={[styles.start, { opacity: happy ? 0 : 1, backgroundColor: phase === "idle" ? "#FFFFFF" : "rgba(255,255,255,0.16)" }]}>
                {phase === "idle" ? <Icon name="mic" size={20} color={INK} /> : null}
                <Text style={[t.headline, { color: phase === "idle" ? INK : c.onStage }]} maxFontSizeMultiplier={1.6}>
                  {phase === "idle" ? "Start" : phase === "starting" ? "One moment" : "I’m done"}
                </Text>
              </View>
            </Animated.View>
          </Pressable>
        </View>
      </View>
    </Animated.View>
  );
}

interface Say {
  title: string;
  text: string;
  /** Only where the Mac can really make the film of it. */
  use?: string;
  again?: string;
}
const WHOLE = "Your first video follows the whole story. It takes about 16 seconds.";
const SAY: Record<Exclude<Outcome, "whole" | "nothing">, Say> = {
  most: { title: "A part is missing", text: WHOLE, use: "Use what I said" },
  part: { title: "That was only a part of it", text: WHOLE },
  other: { title: "That was something else", text: "It’s kept with your videos. Your first video is made for the words on the screen.", again: "Read the story" },
  ask: { title: "Did you read all of it?", text: WHOLE, use: "Yes, all of it" },
  soft: { title: "We could hardly hear you", text: "Hold your phone a little closer and read it once more." },
};
const cut = (r: Recording): Say => ({ title: "That was cut short", text: `${worthIt(r) ? "What you said is safe. " : ""}Want to read it once more?` });

/** More than a word or two. */
const worthIt = (r: Recording) => r.seconds >= 3;
/** Puts a recording with their videos. */
function keep(r: Recording | null): void {
  if (r && worthIt(r)) void addRecording(r.uri, r.seconds, r.levels).catch(() => {});
  else discard(r);
}

/** A way out that nobody has to look at. */
function Quiet({ title, onPress }: { title: string; onPress: () => void }) {
  const c = useColors();
  return (
    <Press label={title} onPress={onPress} hitSlop={6} style={styles.quiet} testID={title.toLowerCase().replace(/ /g, "-")}>
      <Text style={[t.body, { color: c.onStageSoft }]} maxFontSizeMultiplier={1.4}>
        {title}
      </Text>
    </Press>
  );
}

function StayAwake() {
  useKeepAwake();
  return null;
}

const styles = StyleSheet.create({
  stage: { flex: 1, alignItems: "center" },
  fill: { flex: 1, width: "100%", alignItems: "center" },
  bar: { width: "100%", maxWidth: MAX_WIDTH, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.l },
  long: { maxWidth: 1000 },
  top: { alignItems: "flex-start", marginBottom: space.m },
  lead: { flex: 1, paddingTop: space.s },
  over: { position: "absolute", left: 0, top: space.s },
  quiet: { minHeight: HIT, minWidth: HIT, justifyContent: "center" },
  stacked: { flex: 1, width: "100%", maxWidth: MAX_WIDTH, alignItems: "center", gap: space.l },
  sideBySide: { flex: 1, width: "100%", maxWidth: 1000, flexDirection: "row", alignItems: "center", gap: space.xl },
  button: { alignItems: "center" },
  /** The same width for every word in it. */
  start: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.s, minHeight: 50, minWidth: 168, borderRadius: radius.m, paddingHorizontal: space.xl, paddingVertical: space.s, marginTop: space.l },
});
