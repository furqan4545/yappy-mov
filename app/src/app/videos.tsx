import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { useState } from "react";
import { FlatList, StyleSheet, Text, View } from "react-native";

import { Icon } from "@/components/Icon";
import { Press } from "@/components/Press";
import { Sheet } from "@/components/Sheet";
import { useStore } from "@/hooks/useStore";
import { library, notAllowed, posterOf, type Item } from "@/lib/library";
import { clock, shownPercent } from "@/lib/progress";
import { INK, YELLOW, radius, space, type as t, useColors } from "@/theme";

const day = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" });

export default function Videos() {
  const c = useColors();
  const router = useRouter();
  const items = useStore(library);
  /** The room the list really has: a sheet on an iPad is narrower than the screen, and a phone on its side has edges. */
  const [w, setW] = useState(0);
  const columns = w > 660 ? 4 : w > 460 ? 3 : 2;
  const tile = Math.floor((w - space.m * (columns - 1)) / columns);

  const open = (i: Item) => {
    router.back();
    router.push(i.phase === "draft" ? { pathname: "/make/[id]", params: { id: i.id } } : { pathname: "/video/[id]", params: { id: i.id } });
  };

  return (
    <Sheet title="Your videos" scroll={false}>
      <View style={{ flex: 1 }} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {w ? <FlatList
        key={columns}
        data={items}
        numColumns={columns}
        keyExtractor={(i) => i.id}
        columnWrapperStyle={{ gap: space.m }}
        contentContainerStyle={{ gap: space.l, paddingBottom: space.xxl, flexGrow: 1 }}
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text style={[t.headline, { color: c.ink, textAlign: "center" }]}>Nothing here yet</Text>
            <Text style={[t.body, { color: c.inkSoft, textAlign: "center" }]}>Tap the big mouth and say something. Your videos show up here.</Text>
          </View>
        }
        renderItem={({ item: i }) => <Tile i={i} width={tile} onPress={() => open(i)} />}
      /> : null}
      </View>
    </Sheet>
  );
}

function Tile({ i, width, onPress }: { i: Item; width: number; onPress: () => void }) {
  const c = useColors();
  const ready = i.phase === "ready";
  const status = i.phase === "draft" ? "Not made yet" : i.phase === "failed" ? (notAllowed(i) ? "Not allowed" : "Needs another try") : ready ? clock(i.remote?.result?.seconds ?? i.seconds) : i.problem ? "Waiting for your Mac" : `${shownPercent(i)}%`;
  const title = i.remote?.title ?? (i.phase === "draft" || notAllowed(i) ? "Recording" : "Being made");
  return (
    <Press onPress={onPress} label={`${title}. ${status}. ${day.format(i.createdAt)}`} style={{ width }}>
      <View style={[styles.poster, { height: width * 1.5, backgroundColor: ready ? c.skeleton : c.stage }]}>
        {ready ? (
          <Image source={{ uri: posterOf(i.id).uri }} style={StyleSheet.absoluteFill} contentFit="cover" />
        ) : (
          <View style={styles.wave}>
            {i.levels.filter((_, k) => k % 3 === 0).map((v, k, all) => (
              <View key={k} style={{ flex: 1, height: `${Math.max(6, v * 100)}%`, borderRadius: 3, backgroundColor: (i.phase === "making" || i.phase === "sending") && k / all.length < shownPercent(i) / 100 ? YELLOW : "rgba(255,255,255,0.5)" }} />
            ))}
          </View>
        )}
        {i.phase === "failed" ? (
          <View style={styles.badge}>
            <Icon name="warning" size={15} color="#FFFFFF" />
          </View>
        ) : null}
        {ready && !i.seen ? (
          <View style={[styles.fresh, { backgroundColor: YELLOW }]}>
            <Text style={[t.tiny, { color: INK, fontWeight: "700" }]}>New</Text>
          </View>
        ) : null}
      </View>
      <Text style={[t.small, { color: c.ink, fontWeight: "600", marginTop: space.s }]} numberOfLines={1}>
        {title}
      </Text>
      <Text style={[t.small, { color: c.inkSoft, fontVariant: ["tabular-nums"] }]} numberOfLines={1}>
        {status} · {day.format(i.createdAt)}
      </Text>
    </Press>
  );
}

const styles = StyleSheet.create({
  poster: { borderRadius: radius.l, overflow: "hidden", justifyContent: "center" },
  wave: { height: "26%", flexDirection: "row", alignItems: "center", gap: 3, paddingHorizontal: space.l },
  badge: { position: "absolute", right: space.s, top: space.s },
  fresh: { position: "absolute", left: space.s, top: space.s, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2 },
  empty: { flex: 1, justifyContent: "center", gap: space.s, paddingHorizontal: space.xl, paddingBottom: 80 },
});
