// There is no Mac yet: says why one is needed and where to get Yappy for it, and looks for the code it shows. What happens with the recordings
// there is on the next page (pair.tsx).
import { CameraView, useCameraPermissions } from "expo-camera";
import * as Haptics from "expo-haptics";
import { useIsFocused, useRouter } from "expo-router";
import { useRef, useState } from "react";
import { AccessibilityInfo, Linking, Platform, Share, StyleSheet, Text, View, useWindowDimensions } from "react-native";

import { MAC_ADDRESS, MAC_PAGE } from "@/lib/mac-page";
import { parsePairingCode } from "@/lib/pairing";
import { radius, space, type as t, useColors } from "@/theme";
import { Button } from "./Press";
import { StagePage } from "./StagePage";

export function ConnectMac() {
  const c = useColors();
  const router = useRouter();
  const here = useIsFocused();
  const { width, height } = useWindowDimensions();
  const [camera, askCamera] = useCameraPermissions();
  /** On after the button. Off once a code was found: whoever says no to that Mac still points the phone at it, and would be asked the same again and again. */
  const [looking, setLooking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const wrong = useRef("");

  const read = (code: string) => {
    if (!here || !looking || wrong.current === code) return;
    const d = parsePairingCode(code) && /[?&]d=([^&#]+)/.exec(code)?.[1];
    if (d) {
      setProblem(null);
      setLooking(false);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      return router.push({ pathname: "/pair", params: { d } });
    }
    wrong.current = code;
    const message = "That is another code. Scan the one in Yappy on your Mac.";
    setProblem(message);
    AccessibilityInfo.announceForAccessibility(message);
  };

  const never = !!camera && !camera.granted && !camera.canAskAgain;
  const scan = () => {
    wrong.current = "";
    setLooking(true);
    if (never) void Linking.openSettings();
    else if (!camera?.granted) void askCamera();
  };
  const on = !!camera?.granted && looking;
  const side = Math.min(280, width - 2 * space.xl, Math.max(150, height * 0.32));
  return (
    <StagePage
      title="Connect your Mac"
      footer={
        on ? null : (
          <View style={{ gap: space.s }}>
            <Button title={never ? "Turn on the camera in Settings" : "Scan the code"} icon="scan" kind="stage" onPress={scan} testID="scan" />
            {never ? <Button title="Paste a link instead" kind="stageQuiet" onPress={() => router.push({ pathname: "/pair", params: { paste: "1" } })} /> : null}
          </View>
        )
      }
    >
      <Text style={[t.body, styles.text, { color: c.onStage }]}>
        Your Mac makes the videos. Get Yappy for it, for free, at <Text style={styles.address}>{MAC_ADDRESS}</Text>
      </Text>
      {on ? null : (
        <View style={styles.send}>
          <Button title="Send the page to my Mac" icon="share" kind="stageQuiet" onPress={() => void Share.share(Platform.OS === "ios" ? { url: MAC_PAGE } : { message: MAC_PAGE })} testID="mac-page" />
        </View>
      )}
      <Text style={[t.body, styles.text, { color: c.onStage }, on && { marginTop: space.m }]}>Then point your phone at the code it shows.</Text>
      {on ? (
        <View style={[styles.camera, { width: side, height: side }]} accessible accessibilityLabel="Camera. Point it at the code on your Mac.">
          {here ? <CameraView style={StyleSheet.absoluteFill} facing="back" barcodeScannerSettings={{ barcodeTypes: ["qr"] }} onBarcodeScanned={(r) => read(r.data)} /> : null}
          <View style={styles.aim} pointerEvents="none" />
        </View>
      ) : null}
      {problem ? (
        <Text style={[t.headline, styles.text, { color: c.onStage, marginTop: space.m }]} accessibilityRole="alert">
          {problem}
        </Text>
      ) : null}
      <Text style={[t.small, styles.text, { color: c.onStageSoft, marginTop: space.m }]}>No code there? In Yappy on your Mac, open Settings, then Phone.</Text>
    </StagePage>
  );
}

const styles = StyleSheet.create({
  text: { textAlign: "center" },
  address: { fontWeight: "600" },
  send: { marginTop: space.m, marginBottom: space.xl },
  camera: { alignSelf: "center", marginTop: space.l, borderRadius: radius.l, overflow: "hidden", backgroundColor: "#000000", alignItems: "center", justifyContent: "center" },
  aim: { width: "64%", height: "64%", borderRadius: 28, borderWidth: 4, borderColor: "rgba(255,255,255,0.9)" },
});
