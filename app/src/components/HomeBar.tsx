// The two ways on from the first screen, and what is being made right now. There whether somebody can record or not.
import { useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";

import { space } from "@/theme";
import { MakingPill } from "./MakingPill";
import { RoundButton } from "./Press";

export function HomeBar() {
  const router = useRouter();
  return (
    <View style={styles.bar}>
      <RoundButton icon="videos" label="Your videos" on="stage" size={52} onPress={() => router.push("/videos")} />
      <MakingPill />
      <RoundButton icon="settings" label="Settings" on="stage" size={52} onPress={() => router.push("/settings")} />
    </View>
  );
}

const styles = StyleSheet.create({ bar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.m } });
