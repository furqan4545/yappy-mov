// The app doesn't work yet, because nothing could make a video: no Mac is connected, or the setup on it isn't finished. It stands in the place of
// the first screen, says what is missing, and goes away by itself.
import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import Animated, { FadeIn, FadeOut, useReducedMotion, useSharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useStore } from "@/hooks/useStore";
import { computer } from "@/lib/connect";
import { macWaits, readAgain } from "@/lib/first";
import { known, linesOf, loading, silence, titleOf, type Gate, type Line } from "@/lib/gate";
import { tryNow } from "@/lib/watch";
import { INK, MAX_WIDTH, YELLOW, radius, space, type as t, useColors } from "@/theme";
import { ConnectMac } from "./ConnectMac";
import { HomeBar } from "./HomeBar";
import { Icon } from "./Icon";
import { Button } from "./Press";
import { StagePage } from "./StagePage";
import { Yappy } from "./Yappy";

export function Closed({ why }: { why: Exclude<Gate, "open"> }) {
  const c = useColors();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const own = useStore(computer);
  const quiet = useStore(silence);
  const k = useStore(known);
  /** The Mac's setup is at the story. It was skipped or stopped here, and both would send people to the other one. */
  const story = useStore(macWaits) && !quiet;
  const { height, fontScale } = useWindowDimensions();
  const name = own?.name ?? "your Mac";
  const mouth = useSharedValue(0);
  // What is missing has to be on the screen before the toy.
  const toy = height >= 700 && fontScale <= 1.2 ? <Yappy width={112} open={mouth} /> : null;
  // Broken by hand, or "Mac" stands alone on the second line.
  const title = titleOf(why, k).replace("setup on", "setup\non");
  const [trying, setTrying] = useState(false);
  const again = async () => {
    setTrying(true);
    await tryNow().catch(() => {});
    setTrying(false);
    if (silence.get()) AccessibilityInfo.announceForAccessibility("Your Mac still doesn’t answer.");
  };
  // Mostly the Mac answers at once. Words that come and go again in half a second would only flicker.
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (why !== "asking") return;
    const timer = setTimeout(() => setSlow(true), 900);
    return () => (clearTimeout(timer), setSlow(false));
  }, [why]);

  return (
    <View style={[styles.stage, { backgroundColor: c.stage, paddingTop: insets.top + space.s, paddingBottom: Math.max(insets.bottom, space.l), paddingLeft: Math.max(insets.left, space.xl), paddingRight: Math.max(insets.right, space.xl) }]} testID={`closed-${why}`}>
      <Animated.View key={why} entering={reduced ? undefined : FadeIn.duration(200)} exiting={reduced ? undefined : FadeOut.duration(140)} style={styles.fill}>
        {why === "connect" ? (
          <ConnectMac />
        ) : why === "setup" ? (
          <StagePage
            art={toy}
            title={title}
            text={quiet ? quiet.message : story ? "Read the short story here, or press Skip in Yappy on your Mac to go on." : loading(k) ? "It downloads its tools by itself. When it’s done, you can record here." : `Open Yappy on ${name}. When everything is ready, you can record here.`}
            footer={quiet ? <Button title="Try again" kind="stage" busy={trying} onPress={() => void again()} testID="try-again" /> : story ? <Button title="Read the story" kind="stage" onPress={() => readAgain()} testID="story" /> : undefined}
          >
            <Lines />
          </StagePage>
        ) : why === "code" ? (
          <StagePage art={toy} title={title} text={`${name} has a new code, so this phone isn’t connected any more.`} footer={<Button title="Scan the code" icon="scan" kind="stage" onPress={() => router.push("/pair")} testID="scan" />} />
        ) : why === "away" ? (
          <StagePage art={toy} title={title} text={quiet?.message} footer={<Button title="Try again" kind="stage" busy={trying} onPress={() => void again()} testID="try-again" />} />
        ) : slow ? (
          <StagePage art={toy} title={title} text={`Asking ${name} whether it’s ready.`} />
        ) : null}
      </Animated.View>
      <View style={styles.bottom}>
        <HomeBar />
      </View>
    </View>
  );
}

function Lines() {
  const lines = linesOf(useStore(computer), useStore(known), useStore(silence));
  // A new thing that is missing is said aloud, but not every percent of a download.
  const next = lines.find((l) => !l.done);
  const said = next ? `${next.title}. ${next.text.replace(/\d+%/, "").trim()}` : "";
  const before = useRef(said);
  useEffect(() => {
    if (said && said !== before.current) AccessibilityInfo.announceForAccessibility(said);
    before.current = said;
  }, [said]);
  return (
    <View style={styles.lines}>
      {lines.map((l, k) => (
        <One key={l.id} line={l} first={!k} />
      ))}
    </View>
  );
}

function One({ line, first }: { line: Line; first: boolean }) {
  const c = useColors();
  return (
    <View style={[styles.line, !first && styles.between]} accessible accessibilityLabel={`${line.title}. ${line.done ? "Done." : "Not done yet."} ${line.text}`} testID={`line-${line.id}`}>
      <View style={[styles.mark, line.done ? styles.done : styles.open]}>{line.done ? <Icon name="check" size={13} color={INK} /> : null}</View>
      <View style={styles.words}>
        <Text style={[t.headline, { color: c.onStage }]}>{line.title}</Text>
        <Text style={[t.small, styles.numbers, { color: c.onStageSoft }]}>{line.text}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { flex: 1, alignItems: "center" },
  fill: { flex: 1, width: "100%", alignItems: "center" },
  bottom: { width: "100%", maxWidth: MAX_WIDTH, minHeight: 64, justifyContent: "flex-end", marginTop: space.l },
  lines: { borderRadius: radius.l, backgroundColor: "rgba(255,255,255,0.12)", paddingHorizontal: space.l },
  line: { flexDirection: "row", alignItems: "center", gap: space.m, minHeight: 64, paddingVertical: space.m },
  between: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: "rgba(255,255,255,0.28)" },
  mark: { width: 26, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  done: { backgroundColor: YELLOW },
  open: { borderWidth: 2, borderColor: "rgba(255,255,255,0.7)" },
  words: { flex: 1, gap: 2 },
  numbers: { fontVariant: ["tabular-nums"] },
});
