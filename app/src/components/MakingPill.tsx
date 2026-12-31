// On the home screen: how the newest video is doing. Tap it to see more.
import { useRouter } from "expo-router";
import { Text, View } from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";

import { useStore } from "@/hooks/useStore";
import { library, notAllowed } from "@/lib/library";
import { shownPercent } from "@/lib/progress";
import { INK, YELLOW, radius, space, type as t } from "@/theme";
import { Press } from "./Press";

export function MakingPill() {
  const router = useRouter();
  const items = useStore(library);
  const i = items.find((x) => x.phase === "sending" || x.phase === "making") ?? items.find((x) => (x.phase === "ready" || x.phase === "failed") && !x.seen);
  if (!i) return <View style={{ flex: 1 }} />;
  const ready = i.phase === "ready";
  const text = ready ? "Ready to watch" : i.phase === "failed" ? (notAllowed(i) ? "Not allowed" : "Needs another try") : i.problem ? "Waiting for your Mac" : `Making your video, ${shownPercent(i)}%`;
  return (
    <Animated.View entering={FadeIn.duration(200)} exiting={FadeOut.duration(140)} style={{ flex: 1 }}>
      <Press
        label={text}
        onPress={() => router.push({ pathname: "/video/[id]", params: { id: i.id } })}
        style={{ minHeight: 52, borderRadius: radius.l * 1.3, paddingHorizontal: space.l, alignItems: "center", justifyContent: "center", backgroundColor: ready ? YELLOW : "rgba(255,255,255,0.16)" }}
      >
        <Text style={[t.small, { fontWeight: "600", textAlign: "center", color: ready ? INK : "#FFFFFF", fontVariant: ["tabular-nums"] }]} numberOfLines={2}>
          {text}
        </Text>
      </Press>
    </Animated.View>
  );
}
