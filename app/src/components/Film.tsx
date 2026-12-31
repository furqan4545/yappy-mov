// The finished video, full screen. Tap to pause. Save it, share it, or make another one from the same words.
import { useEvent, useEventListener } from "expo";
import { useRouter } from "expo-router";
import { VideoView, useVideoPlayer } from "expo-video";
import { useEffect, useState } from "react";
import { Alert, Linking, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { FadeIn, FadeOut, useAnimatedStyle, useSharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";

import { useFilmOut } from "@/hooks/useFilmOut";
import { CONTACT, cloudAvailable } from "@/lib/cloud";
import { copyItem, filmOf, patchItem, removeItem, titleOf, type Item } from "@/lib/library";
import { forgetInStudio } from "@/lib/sync";
import { HIT, radius, space, type as t } from "@/theme";
import { Icon } from "./Icon";
import { Button, Press, RoundButton } from "./Press";

export function Film({ item }: { item: Item }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const uri = filmOf(item.id).uri;
  const player = useVideoPlayer(uri, (p) => {
    p.timeUpdateEventInterval = 0.1;
    p.audioMixingMode = "doNotMix";
    p.play();
  });
  const { isPlaying } = useEvent(player, "playingChange", { isPlaying: player.playing });
  const { saved, save, share } = useFilmOut(item, player);
  const at = useSharedValue(0);
  const [bar, setBar] = useState(1);
  const { width, height } = useWindowDimensions();
  /** Height of the buttons, which grows with the text size. */
  const [controls, setControls] = useState(142);

  /** Where the film is, in steps of 5 percent: only screen readers need it. */
  const [step, setStep] = useState(0);
  useEventListener(player, "timeUpdate", ({ currentTime }) => {
    const share = player.duration > 0 ? currentTime / player.duration : 0;
    at.set(share);
    setStep(Math.round(share * 20) * 5);
  });
  useEffect(() => {
    if (!item.seen) patchItem(item.id, { seen: true });
  }, [item.id, item.seen]);

  const toggle = () => {
    if (player.playing) return player.pause();
    if (player.duration > 0 && player.currentTime >= player.duration - 0.15) player.replay();
    else player.play();
  };
  const seek = (share: number) => {
    player.currentTime = Math.max(0, Math.min(0.995, share)) * player.duration;
  };
  const drag = Gesture.Pan()
    .hitSlop({ top: 16, bottom: 16 })
    .onUpdate((e) => {
      at.set(Math.max(0, Math.min(1, e.x / bar)));
      scheduleOnRN(seek, e.x / bar);
    });
  const tap = Gesture.Tap()
    .hitSlop({ top: 16, bottom: 16 })
    .onEnd((e) => scheduleOnRN(seek, e.x / bar));
  const played = useAnimatedStyle(() => ({ transform: [{ translateX: -(1 - at.get()) * bar }] }));

  const another = async () => {
    player.pause();
    const next = await copyItem(item);
    router.dismissTo("/");
    router.push({ pathname: "/make/[id]", params: { id: next.id } });
  };
  const remove = () =>
    Alert.alert("Delete this video?", `The recording and the video are removed from this phone and from ${item.route === "cloud" ? "our studio" : "your computer"}. This can’t be undone.`, [
      { text: "Keep it", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => {
          router.dismissTo("/");
          forgetInStudio(item);
          removeItem(item.id);
        },
      },
    ]);

  // The film gets all the room above the buttons, and nothing ever lies on top of it but the two round ones.
  const top = insets.top + space.s;
  const bottom = Math.max(insets.bottom, space.m);
  // Turned on its side, unfolded or on a tablet: buttons go next to the film, not under it.
  const wide = width > height;
  const side = 340;
  const room = wide ? height - top - bottom : height - top - bottom - controls - space.m;
  const filmWidth = Math.min(wide ? width - side - 3 * space.xl : width - 2 * space.m, (room * 9) / 16);

  return (
    <View style={[styles.screen, wide && styles.wide, { paddingTop: top, paddingBottom: bottom }]}>
      <View style={[styles.film, { width: filmWidth, height: (filmWidth * 16) / 9 }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={toggle} accessibilityRole="button" accessibilityLabel={isPlaying ? "Pause" : "Play"}>
          <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} />
        </Pressable>
        {isPlaying ? null : (
          <Animated.View entering={FadeIn.duration(120)} exiting={FadeOut.duration(120)} style={styles.play} pointerEvents="none">
            <Icon name="play" size={34} color="#FFFFFF" />
          </Animated.View>
        )}
        <View style={styles.head} pointerEvents="box-none">
          <RoundButton icon="close" label="Close" on="film" onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} />
          <RoundButton icon="trash" label="Delete this video" on="film" onPress={remove} />
        </View>
      </View>
      <View style={[styles.controls, { width: wide ? side : Math.max(filmWidth, Math.min(width - 2 * space.l, 320)) }]} onLayout={(e) => setControls(e.nativeEvent.layout.height)}>
        <GestureDetector gesture={Gesture.Exclusive(drag, tap)}>
          <View style={styles.bar} onLayout={(e) => setBar(e.nativeEvent.layout.width)} accessible accessibilityRole="adjustable" accessibilityLabel="Position in the video" accessibilityValue={{ min: 0, max: 100, now: step, text: `${step} percent` }} accessibilityActions={[{ name: "increment" }, { name: "decrement" }]} onAccessibilityAction={(e) => player.seekBy(e.nativeEvent.actionName === "increment" ? 5 : -5)}>
            <View style={styles.track}>
              <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: "#FFFFFF" }, played]} />
            </View>
          </View>
        </GestureDetector>
        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <Button title={saved === "yes" ? "Saved" : "Save"} icon={saved === "yes" ? "check" : "save"} kind="stage" busy={saved === "saving"} disabled={saved === "yes"} onPress={() => void save()} testID="save" />
          </View>
          <View style={{ flex: 1 }}>
            <Button title="Share" icon="share" kind="stageQuiet" onPress={() => void share()} testID="share" />
          </View>
        </View>
        {item.remote?.skipped ? <Text style={[t.small, { color: "rgba(255,255,255,0.72)", marginTop: space.s }]}>{item.remote.skipped === 1 ? "One of your own files couldn’t be read, so it isn’t in here." : `${item.remote.skipped} of your own files couldn’t be read, so they aren’t in here.`}</Text> : null}
        {item.remote?.brollUsed === undefined && !item.remote?.brollProblem ? null : (
          <Text style={[t.small, { color: "rgba(255,255,255,0.72)", marginTop: space.s }]}>
            {item.remote.brollProblem ? "Your B-roll folder couldn’t be opened, so nothing from it is in here." : item.remote.brollUsed === 0 ? "Nothing from your B-roll fit this one." : item.remote.brollUsed === 1 ? "1 picture or clip is from your B-roll." : `${item.remote.brollUsed} pictures and clips are from your B-roll.`}
          </Text>
        )}
        <View style={styles.links}>
          {/* Another kind of their very first one would need an AI, and most people haven't set that up yet. They make the next one from their own words. */}
          {item.first ? null : (
            <Press label="Make another kind from this recording" onPress={() => void another()} style={styles.link}>
              <Text style={[t.small, { color: "#FFFFFF", fontWeight: "600" }]}>Make another kind</Text>
            </Press>
          )}
          <Press
            label="Report this video"
            onPress={() => {
              player.pause();
              // Our studio takes a report by itself. Until it is open, it is an email.
              if (cloudAvailable) return router.push({ pathname: "/report", params: { id: item.id } });
              void Linking.openURL(`mailto:${CONTACT}?subject=${encodeURIComponent(`Report a video: ${titleOf(item)}`)}`).catch(() => Alert.alert("Write to us", CONTACT));
            }}
            style={styles.link}
          >
            <Text style={[t.small, { color: "rgba(255,255,255,0.72)" }]}>Report</Text>
          </Press>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#000000", alignItems: "center", justifyContent: "space-between" },
  wide: { flexDirection: "row", justifyContent: "center", gap: space.xl },
  film: { borderRadius: radius.l, overflow: "hidden", backgroundColor: "#111318" },
  play: { position: "absolute", alignSelf: "center", top: "44%", width: 84, height: 84, borderRadius: 42, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.5)" },
  head: { position: "absolute", top: space.m, left: space.m, right: space.m, flexDirection: "row", justifyContent: "space-between" },
  controls: { paddingTop: space.xs },
  bar: { height: 28, justifyContent: "center" },
  track: { height: 4, borderRadius: 2, overflow: "hidden", backgroundColor: "rgba(255,255,255,0.3)" },
  row: { flexDirection: "row", gap: space.s, marginTop: space.xs },
  links: { flexDirection: "row", justifyContent: "space-between", marginTop: space.xs },
  link: { minHeight: HIT, justifyContent: "center" },
});
