// The time while recording. Every digit has its own fixed place, so nothing jumps as it counts.
import { Text, View, useWindowDimensions } from "react-native";

import { RedLight } from "./OnAir";

/** `on`: something is being recorded right now. */
export function Timer({ seconds, on }: { seconds: number; on: boolean }) {
  const { width, fontScale } = useWindowDimensions();
  const size = Math.min(72, width * 0.17) * Math.min(1.2, Math.max(1, fontScale));
  const text = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  const minutes = Math.floor(seconds / 60);
  return (
    <View style={{ flexDirection: "row", justifyContent: "center" }} accessible accessibilityRole="timer" accessibilityLabel={`${on ? "Recording" : "Paused"}, ${minutes ? `${minutes} minutes ` : ""}${seconds % 60} seconds`}>
      {on ? <RedLight size={size * 0.36} height={size * 1.2} /> : null}
      {[...text].map((ch, k) => (
        <Text key={k} allowFontScaling={false} style={{ fontWeight: "400", fontVariant: ["tabular-nums"], fontSize: size, lineHeight: size * 1.2, width: size * (ch === ":" ? 0.32 : 0.64), textAlign: "center", color: "#FFFFFF" }}>
          {ch}
        </Text>
      ))}
    </View>
  );
}
