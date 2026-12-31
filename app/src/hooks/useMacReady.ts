import { useRouter } from "expo-router";
import { Alert } from "react-native";

import { computer } from "@/lib/connect";
import { gate, missing, silence, titleOf } from "@/lib/gate";
import { askMac } from "@/lib/studio";

/** For a button that makes a video: whether the Mac can. When it can't, it says what is missing, and the button does nothing. */
export function useMacReady(): () => Promise<boolean> {
  const router = useRouter();
  return async () => {
    if (gate() === "open") return true;
    // What it said last may be some minutes old, and they may have finished the setup meanwhile.
    await Promise.race([askMac(), new Promise((done) => setTimeout(done, 6000))]);
    const why = gate();
    if (why === "open") return true;
    const name = computer.get()?.name ?? "Your Mac";
    if (why === "setup")
      Alert.alert(titleOf(why), `${missing()} Your recording is safe on this phone.`.trim(), [
        { text: "Not now", style: "cancel" },
        { text: "Show what’s missing", onPress: () => router.dismissTo("/") },
      ]);
    else if (why === "code" || why === "connect")
      Alert.alert(titleOf(why), why === "code" ? `${name} has a new code. Your recording is safe on this phone.` : "It makes the video. Your recording is safe on this phone.", [
        { text: "Not now", style: "cancel" },
        { text: "Scan the code", onPress: () => router.push("/pair") },
      ]);
    else Alert.alert(titleOf("away"), `${silence.get()?.message ?? `Is ${name} on, with Yappy running?`} Your recording is safe on this phone.`);
    return false;
  };
}
