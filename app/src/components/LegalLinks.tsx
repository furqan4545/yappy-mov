import { useRouter } from "expo-router";
import { Text, View } from "react-native";

import { HIT, space, type as t, useColors } from "@/theme";
import { Press } from "./Press";

export function LegalLinks() {
  const c = useColors();
  const router = useRouter();
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: space.xl }}>
      {(["privacy", "terms"] as const).map((page) => (
        <Press key={page} role="link" label={page === "privacy" ? "Privacy" : "Terms"} onPress={() => router.push({ pathname: "/legal", params: { page } })} style={{ minHeight: HIT, justifyContent: "center" }}>
          <Text style={[t.small, { color: c.blue, fontWeight: "600" }]}>{page === "privacy" ? "Privacy" : "Terms"}</Text>
        </Press>
      ))}
    </View>
  );
}
