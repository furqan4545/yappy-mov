// Privacy and terms, readable without the internet. The words come from docs/privacy.md and docs/terms.md.
import { useLocalSearchParams } from "expo-router";
import { Text, View } from "react-native";

import { Sheet } from "@/components/Sheet";
import pages from "@/lib/legal.json";
import { space, type as t, useColors } from "@/theme";

export default function Legal() {
  const c = useColors();
  const { page } = useLocalSearchParams<{ page?: string }>();
  const terms = page === "terms";
  return (
    <Sheet title={terms ? "Terms" : "Privacy"}>
      {pages[terms ? "terms" : "privacy"].map((b, i) =>
        b.kind === "title" ? null : (
          <View key={i} style={{ flexDirection: "row", gap: space.s, marginTop: i === 1 ? 0 : b.kind === "head" ? space.xl : space.m }}>
            {b.kind === "item" ? <Text style={[t.body, { color: c.blue }]} accessible={false}>•</Text> : null}
            <Text style={[b.kind === "head" ? t.headline : t.body, { color: c.ink, flex: 1 }]} accessibilityRole={b.kind === "head" ? "header" : undefined} selectable>
              {b.parts.map((p, n) => (n % 2 ? <Text key={n} style={{ fontWeight: "600" }}>{p}</Text> : p))}
            </Text>
          </View>
        ),
      )}
    </Sheet>
  );
}
