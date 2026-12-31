import { useRouter } from "expo-router";
import { Text, View } from "react-native";

import { HIT, space, type as t, useColors } from "@/theme";
import { Press } from "./Press";

/** The pages there are, and what they are called everywhere. */
export const LEGAL = { rules: "What isn’t allowed", privacy: "Privacy", terms: "Terms" } as const;
export type LegalPage = keyof typeof LEGAL;

export function LegalLinks() {
  const c = useColors();
  const router = useRouter();
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: space.xl }}>
      {(Object.keys(LEGAL) as LegalPage[]).map((page) => (
        <Press key={page} role="link" label={LEGAL[page]} onPress={() => router.push({ pathname: "/legal", params: { page } })} style={{ minHeight: HIT, justifyContent: "center" }}>
          <Text style={[t.small, { color: c.blue, fontWeight: "600" }]}>{LEGAL[page]}</Text>
        </Press>
      ))}
    </View>
  );
}
