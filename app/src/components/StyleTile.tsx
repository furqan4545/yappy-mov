// One kind of video, shown as a real one. The chosen tile plays; the others hold still.
import { Image } from "expo-image";
import { VideoView, useVideoPlayer } from "expo-video";
import { StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { useReducedMotion } from "react-native-reanimated";

import type { StyleInfo } from "@/lib/styles";
import { radius, space, type as t, useColors } from "@/theme";
import { Icon } from "./Icon";
import { Press } from "./Press";

export function StyleTile({ info, chosen, width, onPress }: { info: StyleInfo; chosen: boolean; width: number; onPress: () => void }) {
  const c = useColors();
  const reduced = useReducedMotion();
  const big = useWindowDimensions().fontScale > 1.6;
  return (
    <Press onPress={onPress} label={`${info.name}. ${info.about}`} role="radio" state={{ checked: chosen }} style={{ width }} testID={`style-${info.id}`}>
      <View style={{ height: width * 1.5 }}>
        {/* Outside the picture, so every picture lines up with the text and the button. */}
        {chosen ? <View style={[styles.ring, { borderColor: c.blue }]} /> : null}
        <View style={[styles.picture, { backgroundColor: c.skeleton }]}>
          <Image source={info.still} style={StyleSheet.absoluteFill} contentFit="cover" />
          {chosen && !reduced ? <Loop film={info.film} /> : null}
        </View>
        {chosen ? (
          <View style={[styles.badge, { backgroundColor: c.blue }]}>
            <Icon name="check" size={13} color={c.onBlue} />
          </View>
        ) : null}
      </View>
      <Text style={[t.small, { color: c.ink, fontWeight: chosen ? "600" : "400", textAlign: "center", marginTop: space.xs }]} numberOfLines={big ? undefined : 2}>
        {info.name}
      </Text>
    </Press>
  );
}

function Loop({ film }: { film: number }) {
  const player = useVideoPlayer(film, (p) => {
    p.loop = true;
    p.muted = true;
    // Never stops somebody's music.
    p.audioMixingMode = "mixWithOthers";
    p.play();
  });
  return <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} pointerEvents="none" />;
}

const styles = StyleSheet.create({
  ring: { position: "absolute", top: -5, left: -5, right: -5, bottom: -5, borderWidth: 3, borderRadius: radius.m + 5 },
  picture: { flex: 1, borderRadius: radius.m, overflow: "hidden" },
  badge: { position: "absolute", right: 10, top: 10, width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center" },
});
