// While Claude edits: your own words fill with colour, like lyrics, as the video gets made.
// The colour is the mood Claude heard in your voice. Scenes appear underneath as they are drawn.
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { AccessibilityInfo, Alert, Linking, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import Animated, { FadeIn, ZoomIn, useReducedMotion, useSharedValue, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useStore } from "@/hooks/useStore";
import { readAgain } from "@/lib/first";
import { notAllowed, patchItem, type Item } from "@/lib/library";
import { askToNotify, mayTell } from "@/lib/notify";
import { shownPercent, timeLeft } from "@/lib/progress";
import { STORY } from "@/lib/story";
import { pictureSource } from "@/lib/studio";
import { makeFirst, stopMaking, tryAgain } from "@/lib/sync";
import { EASE_IN_OUT, EASE_OUT, HIT, MAX_WIDTH, moodColor, radius, space, type as t, useColors } from "@/theme";
import { Lyrics } from "./Lyrics";
import { Button, Press, RoundButton } from "./Press";
import { Yappy } from "./Yappy";

export function Making({ item }: { item: Item }) {
  const c = useColors();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, height, fontScale } = useWindowDimensions();
  const wide = width > height;
  /** Room for the words. They show as many lines as really fit, whatever the phone or the text size. */
  const [room, setRoom] = useState(260);
  const reduced = useReducedMotion();
  const v = item.remote;
  /** Only then is "we’ll tell you" a promise we can keep. */
  const may = useStore(mayTell);
  /** Our short story, read aloud: their very first video. */
  const first = !!item.first;
  const percent = shownPercent(item);
  const failed = item.phase === "failed";
  const stuck = !failed && !!item.problem;
  /** It isn't allowed (docs/rules.md): which rule it is about, and the photo or video of theirs, if it was one. */
  const rule = notAllowed(item);
  const theirs = rule ? v?.error?.file : undefined;
  const color = moodColor[v?.mood ?? "none"];

  const fill = useSharedValue(percent / 100);
  useEffect(() => {
    fill.set(withTiming(percent / 100, { duration: reduced ? 0 : 1200, easing: EASE_IN_OUT }));
  }, [percent, fill, reduced]);

  // It stands still. The number and the words show how far it is.
  const mouth = useSharedValue(failed ? 0 : 0.8);
  useEffect(() => {
    mouth.set(withTiming(failed ? 0 : 0.8, { duration: reduced ? 0 : 240 }));
  }, [failed, reduced, mouth]);

  const message = rule === "harm" ? "Please talk to somebody" : rule ? "Not allowed" : failed ? "It didn’t work" : stuck ? "Waiting" : item.phase === "sending" ? "Sending your voice" : (v?.message ?? "Starting");
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(failed || stuck ? `${message}. ${item.problem ?? ""}` : message);
  }, [message, failed, stuck, item.problem]);

  const cancel = () =>
    Alert.alert("Stop making this video?", "Your recording stays on this phone, so you can make it later.", [
      { text: "Keep going", style: "cancel" },
      {
        text: "Stop",
        style: "destructive",
        onPress: () => {
          router.dismissTo("/");
          stopMaking(item.id);
        },
      },
    ]);

  const once = () => {
    if (first) readAgain(item.id);
    router.dismissTo("/");
  };
  /** Back to the page with the photos, which says once more which one it is. */
  const change = () => {
    const problem = item.problem;
    stopMaking(item.id);
    patchItem(item.id, { problem });
    router.replace({ pathname: "/make/[id]", params: { id: item.id } });
  };
  /** Their first video has no such page. It is made again right away, without the one that can't be in it. */
  const without = () => {
    patchItem(item.id, (i) => ({ own: i.own.filter((o) => o.name !== theirs) }));
    makeFirst(item.id);
  };
  const leave = () => {
    patchItem(item.id, { seen: true });
    router.dismissTo("/");
  };
  const [asking, setAsking] = useState(false);
  const ask = async () => {
    setAsking(true);
    await askToNotify(item.route ?? "own").catch(() => {});
    setAsking(false);
  };

  /** Nothing was said in it, so making it again can't help: only a new recording does. */
  const silent = failed && !rule && v?.error?.canRetry === false;
  const no = rule === "harm" ? "You’re not alone with this" : theirs ? (/\.(mp4|mov|m4v|webm)$/i.test(theirs) ? "Choose another clip" : "Choose another photo") : rule ? "This can’t be a video" : null;
  const words = no ?? v?.words ?? (silent ? (first ? "Read it once more?" : "Say it once more?") : failed ? "Your recording is safe" : first ? STORY : item.phase === "sending" ? "Your voice is on its way" : "Listening to every word");
  // The film of the story is prepared, so the Mac only fits it to the voice. As soon as the Mac knows better, it says so itself.
  const left = timeLeft(v?.secondsLeft) ?? (first && v?.secondsLeft === undefined && percent < 30 ? "It takes about a minute" : null);
  const where = item.phase === "sending" ? "It’s on its way to your Mac." : "Your Mac is making it.";
  const scenes = v?.scenes ?? [];
  const small = height < 700;
  const line = (small ? 32 : 36) * Math.min(1.35, Math.max(1, fontScale));
  const why = v?.moodWhy && !failed && room > line * 2 + 90 ? v.moodWhy : null;
  const lines = Math.max(1, Math.min(4, Math.floor((room - (why ? 48 * Math.min(1.4, fontScale) + space.l : 0)) / line)));

  return (
    <View style={[styles.stage, { backgroundColor: c.stage, paddingTop: insets.top + space.s, paddingBottom: Math.max(insets.bottom, space.l), paddingLeft: Math.max(insets.left, space.l + space.xs), paddingRight: Math.max(insets.right, space.l + space.xs) }]}>
      <View style={styles.head}>
        <View style={styles.side}>
          <RoundButton icon="back" label="Back" on="stage" onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} />
        </View>
        <Text style={[t.headline, { color: c.onStage, flex: 1, textAlign: "center" }]} numberOfLines={1} maxFontSizeMultiplier={1.4}>
          {v?.title ?? (first ? "Your first video" : "")}
        </Text>
        {/* A word, not an X: everywhere else in the app the X only closes. */}
        <View style={[styles.side, { alignItems: "flex-end" }]}>
          {failed ? null : (
            <Press label="Stop making this video" onPress={cancel} hitSlop={6} style={styles.stop}>
              <Text style={[t.headline, { color: "#FFFFFF" }]} maxFontSizeMultiplier={1.4}>
                Stop
              </Text>
            </Press>
          )}
        </View>
      </View>

      <View style={styles.words} onLayout={(e) => setRoom(e.nativeEvent.layout.height)}>
        <Lyrics text={words} progress={fill} color={color} lines={lines} style={small ? { fontSize: 25, lineHeight: 32 } : undefined} accessibilityLabel={failed ? words : `${percent} percent done. ${words}`} />
        {why ? (
          <Animated.Text entering={FadeIn.duration(260)} style={[t.body, { color: c.onStageSoft, textAlign: "center", marginTop: space.l }]} maxFontSizeMultiplier={1.4}>
            {why}
          </Animated.Text>
        ) : null}
      </View>

      {scenes.length && !failed && !(wide && height < 500) ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.strip} contentContainerStyle={styles.stripIn} accessibilityLabel={`${scenes.filter((s) => s.ready).length} of ${scenes.length} scenes made`}>
          {scenes.map((s) => (
            <Still key={s.id} item={item} path={s.still} ready={s.ready} />
          ))}
        </ScrollView>
      ) : null}

      <View style={styles.foot}>
        <Yappy width={small ? 84 : 104} open={mouth} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[t.title, { color: c.onStage, fontVariant: ["tabular-nums"] }]} maxFontSizeMultiplier={1.3}>
            {failed ? message : `${percent}%`}
          </Text>
          {/* What the studio says can be any text, with a page address in it too. A problem is always shown whole. */}
          <Text style={[t.body, { color: c.onStageSoft }]} maxFontSizeMultiplier={1.5} numberOfLines={failed || stuck ? undefined : 3}>
            {failed || stuck ? item.problem : message}
          </Text>
          {!failed && !stuck && left ? <Text style={[t.small, { color: c.onStageSoft }]}>{left}</Text> : null}
        </View>
      </View>

      {rule ? (
        // Says what to do now. The recording stays on this phone, and nothing is on the Mac any more.
        <View style={styles.actions}>
          {rule === "harm" ? <Button title="Find help" kind="stage" onPress={() => void Linking.openURL("https://findahelpline.com").catch(() => {})} testID="find-help" /> : null}
          {theirs ? <Button title={first ? "Make it without this one" : "Change my photos"} kind="stage" onPress={first ? without : change} testID="change-photos" /> : <Button title="Record something else" kind={rule === "harm" ? "stageQuiet" : "stage"} onPress={leave} testID="record-else" />}
          {rule === "harm" ? null : <Button title="See what isn’t allowed" kind="stageQuiet" onPress={() => router.push({ pathname: "/legal", params: { page: "rules" } })} testID="rules" />}
        </View>
      ) : failed ? (
        <View style={styles.actions}>
          {silent ? <Button title={first ? "Read it again" : "Record it again"} kind="stage" onPress={once} /> : <Button title="Try again" kind="stage" onPress={() => tryAgain(item.id)} />}
          {first ? (
            silent ? null : <Button title="Read it again" kind="stageQuiet" onPress={once} />
          ) : (
            <Button title={silent ? "Hear it back" : "Pick another kind"} kind="stageQuiet" onPress={() => {
              stopMaking(item.id);
              router.replace({ pathname: "/make/[id]", params: { id: item.id } });
            }} />
          )}
        </View>
      ) : stuck ? (
        <View style={styles.actions}>
          <Button title="Try now" kind="stage" onPress={() => tryAgain(item.id)} />
        </View>
      ) : first && may === "ask" ? (
        // Says what for, before the phone asks its own question. Whoever puts the phone away without an answer would wait for news that never comes,
        // so that comes after it.
        <View style={styles.actions}>
          <Text style={[t.small, styles.text, { color: c.onStageSoft }]}>{where}</Text>
          <Text style={[t.headline, styles.text, { color: c.onStage }]}>Shall we tell you the moment it’s ready?</Text>
          <Button title="Yes, tell me" kind="stage" busy={asking} onPress={() => void ask()} testID="tell-me" />
        </View>
      ) : wide && height < 500 ? null : (
        <Text style={[t.small, styles.note, { color: c.onStageSoft }]}>
          {first ? `${where} ` : ""}
          {may === "yes" ? (first ? "You can put your phone away. We’ll tell you the moment it’s ready." : "You can put your phone away. We’ll tell you when it’s ready.") : "You can put your phone away. It keeps going."}
        </Text>
      )}
    </View>
  );
}

/** A place for one scene. It shows the page or picture that was found for it, when the studio sends one, and then the finished scene. */
function Still({ item, path, ready }: { item: Item; path?: string; ready: boolean }) {
  const [source, setSource] = useState<{ uri: string; headers: Record<string, string> } | null>(null);
  const reduced = useReducedMotion();
  useEffect(() => {
    if (!path || !item.route) return;
    let on = true;
    pictureSource(item.route, path).then(
      (s) => on && setSource(s),
      () => {},
    );
    return () => {
      on = false;
    };
  }, [path, ready, item.route]);
  return (
    <View style={styles.still}>
      {source ? (
        <Animated.View entering={reduced ? FadeIn.duration(200) : ZoomIn.duration(260).easing(EASE_OUT).withInitialValues({ transform: [{ scale: 0.92 }] })} style={StyleSheet.absoluteFill}>
          <Image source={{ ...source, cacheKey: `${item.id}${path}${ready ? "" : "-found"}` }} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition="top left" transition={reduced ? 0 : 200} />
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { flex: 1 },
  head: { flexDirection: "row", alignItems: "center", gap: space.m },
  side: { minWidth: 76, alignItems: "flex-start" },
  stop: { minHeight: HIT, paddingHorizontal: space.l, borderRadius: HIT / 2, backgroundColor: "rgba(255,255,255,0.16)", alignItems: "center", justifyContent: "center" },
  words: { flex: 1, justifyContent: "center", width: "100%", maxWidth: MAX_WIDTH, alignSelf: "center", overflow: "hidden" },
  strip: { flexGrow: 0, marginHorizontal: -(space.l + space.xs), marginBottom: space.xl },
  stripIn: { gap: space.s, paddingHorizontal: space.l + space.xs, flexGrow: 1, justifyContent: "center" },
  still: { width: 54, height: 96, borderRadius: radius.s, overflow: "hidden", backgroundColor: "rgba(255,255,255,0.16)" },
  foot: { flexDirection: "row", alignItems: "center", gap: space.l, width: "100%", maxWidth: MAX_WIDTH, alignSelf: "center" },
  actions: { gap: space.s, marginTop: space.xl, width: "100%", maxWidth: MAX_WIDTH, alignSelf: "center" },
  note: { textAlign: "center", marginTop: space.l },
  text: { textAlign: "center" },
});
