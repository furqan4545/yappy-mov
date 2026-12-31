// Privacy, terms and what isn't allowed, readable without the internet. The words come from docs/privacy.md, docs/terms.md and docs/rules.md.
import { useLocalSearchParams } from "expo-router";
import { Text, View } from "react-native";

import { LEGAL } from "@/components/LegalLinks";
import { Sheet } from "@/components/Sheet";
import pages from "@/lib/legal.json";
import { space, type as t, useColors } from "@/theme";

export default function Legal() {
  const c = useColors();
  const { page } = useLocalSearchParams<{ page?: string }>();
  const which = page === "terms" || page === "rules" ? page : "privacy";
  return (
    <Sheet title={LEGAL[which]}>
      {pages[which].map((b, i) =>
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
