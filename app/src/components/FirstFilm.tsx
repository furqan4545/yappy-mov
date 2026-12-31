// Somebody's first film, over the whole screen and with nothing on it but a way out. When it is over it goes dark behind what they can do with
// it, and one line leads on: now something of their own.
import { useEvent, useEventListener } from "expo";
import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { VideoView, useVideoPlayer } from "expo-video";
import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useFilmOut } from "@/hooks/useFilmOut";
import { useStore } from "@/hooks/useStore";
import { computer } from "@/lib/connect";
import { gate, known, silence } from "@/lib/gate";
import { filmOf, patchItem, type Item } from "@/lib/library";
import { INK, MAX_WIDTH, YELLOW, radius, space, type as t } from "@/theme";
import { Icon } from "./Icon";
import { Button, Press, RoundButton } from "./Press";

export function FirstFilm({ item }: { item: Item }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, height, fontScale } = useWindowDimensions();
  const player = useVideoPlayer(filmOf(item.id).uri, (p) => {
    p.audioMixingMode = "doNotMix";
    p.timeUpdateEventInterval = 0.5;
    p.play();
  });
  const { isPlaying } = useEvent(player, "playingChange", { isPlaying: player.playing });
  const { saved, save, share } = useFilmOut(item, player);
  /** Before their own words can become a video, the setup on the Mac goes on. */
  const more = gate(useStore(computer), useStore(known), useStore(silence)) === "open" ? "Now say something of your own" : "Next: finish the setup on your Mac";
  /** Until it moves the screen stays black: buttons that flash up would be the first thing they see. */
  const [begun, setBegun] = useState(false);
  const [over, setOver] = useState(false);
  useEffect(() => {
    // Should it not begin by itself, there is a button for it.
    const timer = setTimeout(() => setBegun(true), 2500);
    return () => clearTimeout(timer);
  }, []);
  useEventListener(player, "playingChange", (e) => e.isPlaying && setBegun(true));
  useEventListener(player, "playToEnd", () => {
    setOver(true);
    AccessibilityInfo.announceForAccessibility("That was your first video.");
  });
  // Seen when they leave it, and not before it has really moved: tapped in a notification over an open sheet, this screen comes twice.
  const moved = useRef(false);
  useEventListener(player, "timeUpdate", (e) => {
    if (e.currentTime > 1) moved.current = true;
  });
  useEffect(
    () => () => {
      if (moved.current) patchItem(item.id, { seen: true });
    },
    [item.id],
  );

  const toggle = () => {
    setBegun(true);
    if (player.playing) return player.pause();
    if (over && player.currentTime >= player.duration - 0.15) player.replay();
    else player.play();
  };

  // Turned on its side the buttons go next to the film, where there is room. Otherwise they lie on the lower end of it.
  const beside = Math.min(320, (width - Math.min(width, (height * 9) / 16)) / 2 - Math.max(insets.right, space.l) - space.l);
  const next = beside >= 200;
  const stacked = next || fontScale > 1.6;
  const top = Math.max(insets.top, space.m);
  return (
    <View style={styles.screen}>
      <StatusBar style="light" hidden />
      <Pressable style={StyleSheet.absoluteFill} onPress={toggle} accessibilityRole="button" accessibilityLabel={isPlaying ? "Pause" : over ? "Watch it again" : "Play"} testID="first-film">
        <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls={false} />
      </Pressable>
      {begun && !isPlaying ? (
        <Animated.View entering={FadeIn.duration(220)} exiting={FadeOut.duration(140)} style={[StyleSheet.absoluteFill, styles.dark, { paddingTop: top, paddingBottom: Math.max(insets.bottom, space.l) }]} pointerEvents="box-none">
          <View style={[styles.middle, next && StyleSheet.absoluteFill]} pointerEvents="none">
            <View style={styles.play}>
              <Icon name="play" size={34} color="#FFFFFF" />
            </View>
          </View>
          <View style={next ? [styles.side, { right: Math.max(insets.right, space.l), width: beside }] : styles.under} pointerEvents="box-none">
            {item.remote?.skipped ? <Text style={[t.small, styles.text]}>{item.remote.skipped === 1 ? "One of your photos couldn’t be read, so it isn’t in here." : `${item.remote.skipped} of your photos couldn’t be read, so they aren’t in here.`}</Text> : null}
            {over ? (
              <Press label={more} onPress={() => router.dismissTo("/")} style={styles.line} testID="own-words">
                <Icon name={more.startsWith("Now") ? "mic" : "computer"} size={20} color={INK} />
                <Text style={[t.headline, { color: INK, flexShrink: 1 }]} maxFontSizeMultiplier={1.6}>
                  {more}
                </Text>
              </Press>
            ) : null}
            <View style={[styles.row, stacked && styles.column]}>
              <View style={!stacked && styles.half}>
                <Button title={saved === "yes" ? "Saved" : "Save"} icon={saved === "yes" ? "check" : "save"} kind="stageQuiet" busy={saved === "saving"} disabled={saved === "yes"} onPress={() => void save()} testID="save" />
              </View>
              <View style={!stacked && styles.half}>
                <Button title="Share" icon="share" kind="stageQuiet" onPress={() => void share()} testID="share" />
              </View>
            </View>
          </View>
        </Animated.View>
      ) : null}
      <View style={[styles.close, { top, left: Math.max(insets.left, space.l) }]}>
        <RoundButton icon="close" label="Close" on="film" onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#000000" },
  /** Dark enough that white words on the buttons keep 4.5:1, also over a white picture. */
  dark: { backgroundColor: "rgba(0,0,0,0.68)" },
  middle: { flex: 1, alignItems: "center", justifyContent: "center" },
  play: { width: 84, height: 84, borderRadius: 42, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.5)" },
  under: { width: "100%", maxWidth: MAX_WIDTH, alignSelf: "center", paddingHorizontal: space.l, gap: space.s },
  side: { position: "absolute", top: 0, bottom: 0, justifyContent: "center", gap: space.s },
  text: { color: "#FFFFFF", textAlign: "center", marginBottom: space.xs },
  line: { minHeight: 54, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.s, borderRadius: radius.m, paddingHorizontal: space.l, paddingVertical: space.m, backgroundColor: YELLOW },
  row: { flexDirection: "row", gap: space.s },
  column: { flexDirection: "column" },
  half: { flex: 1 },
  close: { position: "absolute" },
});
