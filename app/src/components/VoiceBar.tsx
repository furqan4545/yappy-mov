// The recording as a row of bars. Play it, or drag to any point.
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import * as Haptics from "expo-haptics";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { scheduleOnRN } from "react-native-worklets";

import { clock } from "@/lib/progress";
import { radius, space, type as t, useColors } from "@/theme";
import { RoundButton } from "./Press";

export function VoiceBar({ uri, seconds, levels }: { uri: string; seconds: number; levels: number[] }) {
  const c = useColors();
  const player = useAudioPlayer(uri, { updateInterval: 60 });
  const status = useAudioPlayerStatus(player);
  const [width, setWidth] = useState(1);
  const length = status.duration || seconds;
  const share = Math.min(1, status.currentTime / Math.max(0.1, length));

  const toggle = async () => {
    if (status.playing) return player.pause();
    await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
    if (status.didJustFinish || share > 0.985) await player.seekTo(0);
    player.play();
  };
  const seek = (x: number) => void player.seekTo(Math.min(0.99, Math.max(0, x / width)) * length);
  const tick = () => void Haptics.selectionAsync();
  const drag = Gesture.Pan()
    .activeOffsetX([-6, 6])
    .failOffsetY([-14, 14])
    .onStart(() => scheduleOnRN(tick))
    .onUpdate((e) => scheduleOnRN(seek, e.x));
  const tap = Gesture.Tap().onEnd((e) => scheduleOnRN(seek, e.x));

  return (
    <View style={[styles.box, { backgroundColor: c.cell }]}>
      <RoundButton on="cell" icon={status.playing ? "pause" : "play"} label={status.playing ? "Pause your recording" : "Play your recording"} onPress={() => void toggle()} />
      <GestureDetector gesture={Gesture.Exclusive(drag, tap)}>
        <View
          style={styles.bars}
          onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel="Your recording"
          accessibilityValue={{ text: `${clock(status.currentTime)} of ${clock(length)}` }}
          accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
          onAccessibilityAction={(e) => void player.seekTo(Math.max(0, Math.min(length, status.currentTime + (e.nativeEvent.actionName === "increment" ? 5 : -5))))}
        >
          {levels.map((v, k) => (
            <View key={k} style={{ flex: 1, height: `${Math.round(v * 100)}%`, minHeight: 3, borderRadius: 2, backgroundColor: k / levels.length < share ? c.blue : c.inkSoft, opacity: k / levels.length < share ? 1 : 0.45 }} />
          ))}
        </View>
      </GestureDetector>
      <Text style={[t.small, { color: c.inkSoft, fontVariant: ["tabular-nums"], minWidth: 40, textAlign: "right" }]}>{clock(status.playing || share > 0 ? status.currentTime : length)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flexDirection: "row", alignItems: "center", gap: space.m, padding: space.m, borderRadius: radius.l },
  bars: { flex: 1, height: 44, flexDirection: "row", alignItems: "center", gap: 2 },
});
