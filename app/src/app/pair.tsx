// Connecting your own computer: scan the code it shows. A link from the camera app asks first, because anyone can make one.
import { CameraView, useCameraPermissions } from "expo-camera";
import * as Haptics from "expo-haptics";
import { useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Linking, Platform, Share, StyleSheet, Text, TextInput, View } from "react-native";

import { Consent } from "@/components/Consent";
import { LegalLinks } from "@/components/LegalLinks";
import { Button } from "@/components/Press";
import { Sheet } from "@/components/Sheet";
import { connectComputer } from "@/lib/connect";
import { firstRun, goOnWithStory, story } from "@/lib/first";
import { MAC_PAGE } from "@/lib/mac-page";
import { parsePairingCode } from "@/lib/pairing";
import type { PairingPayload } from "@/lib/protocol";
import { agree, chooseRoute } from "@/lib/settings";
import { refreshVoice } from "@/lib/voice";
import { radius, space, type as t, useColors } from "@/theme";

/** A link can arrive while this is already open: then it starts over with that link. */
export default function PairScreen() {
  const { d, first, paste } = useLocalSearchParams<{ d?: string; first?: string; paste?: string }>();
  // The code can also be scanned with the phone's own camera while the story they read waits for a Mac.
  const [onStory] = useState(() => story.get() && !!firstRun.get().id);
  return <Pair key={d ?? "scan"} d={d} first={!!first || onStory} paste={!!paste} />;
}

/** `first`: it is for somebody's first video. The Mac makes that one by itself, so this only asks whether it is really theirs. */
function Pair({ d, first, paste }: { d?: string; first: boolean; paste: boolean }) {
  const c = useColors();
  const router = useRouter();
  const navigation = useNavigation();
  const [camera, askCamera] = useCameraPermissions();
  const [scanning, setScanning] = useState(false);
  const [typing, setTyping] = useState(paste);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [offer, setOffer] = useState<PairingPayload | null>(() => (d ? parsePairingCode(`yapperboard://pair?d=${d}`) : null));
  const lock = useRef(false);

  const fail = (message: string) => {
    setProblem(message);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    AccessibilityInfo.announceForAccessibility(message);
  };

  const connect = useCallback(
    async (p: PairingPayload) => {
      setBusy(true);
      setProblem(null);
      setScanning(false);
      try {
        await connectComputer(p);
        agree(first ? "first" : "own");
        chooseRoute("own");
        // So the switch for the studio voice is already there when the first video is made.
        void refreshVoice();
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        // They read the story some time ago and had no Mac then: now it goes on, on the first screen. Nobody is taken away from another recording
        // that they are about to send. Otherwise back to wherever this was asked from.
        const other = navigation.getState()?.routes.some((r) => r.name === "make/[id]" && (r.params as { id?: string } | undefined)?.id !== firstRun.get().id);
        if (!first && !other && goOnWithStory()) router.dismissTo("/");
        else if (router.canDismiss()) router.dismiss(router.canGoBack() ? 1 : undefined);
        else router.replace("/");
      } catch (e) {
        fail((e as Error).message);
      } finally {
        setBusy(false);
        lock.current = false;
      }
    },
    [router, navigation, first],
  );

  const read = (code: string) => {
    if (lock.current) return;
    lock.current = true;
    const p = parsePairingCode(code);
    // Always shows where the voice goes before anything is connected.
    if (p) {
      setScanning(false);
      setProblem(null);
      return setOffer(p);
    }
    fail("That isn’t a Yappy.mov code. Scan the one on your computer’s screen.");
    setTimeout(() => {
      lock.current = false;
    }, 1500);
  };

  useEffect(() => {
    if (camera?.granted && !typing && !offer) setScanning(true);
  }, [camera?.granted, typing, offer]);

  if (offer)
    return (
      <Sheet
        title={first ? "Is this your Mac?" : "Connect this Mac?"}
        footer={
          <View style={{ gap: space.s }}>
            <Button title={first ? "Yes, make my video" : "Connect"} busy={busy} onPress={() => void connect(offer)} testID="connect" />
            <Button title={first ? "No" : "Don’t connect"} kind="quiet" onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} />
          </View>
        }
      >
        {first ? (
          <FirstConsent name={offer.name} />
        ) : (
          <>
            <Text style={[t.body, { color: c.ink }]}>
              <Text style={{ fontWeight: "600" }}>{offer.name}</Text> will get your recordings and make videos from them. Only connect a Mac that is yours.
            </Text>
            <Consent route="own" action="connecting" />
          </>
        )}
        {problem ? <Problem text={problem} /> : null}
      </Sheet>
    );

  return (
    <Sheet
      title="Connect your Mac"
      footer={
        typing ? (
          <Button title="Connect" busy={busy} disabled={!text.trim()} onPress={() => read(text)} testID="connect" />
        ) : camera?.granted ? null : (
          <Button
            title="Scan the code"
            icon="scan"
            busy={busy}
            onPress={() => {
              if (camera && !camera.canAskAgain) return void Linking.openSettings();
              void askCamera();
            }}
          />
        )
      }
    >
      <View style={{ marginBottom: space.xl, gap: space.m }}>
        <Text style={[t.body, { color: c.ink }]}>First, put Yappy on your Mac. Send yourself the page and open it there.</Text>
        <Button title="Send the page to my Mac" icon="share" kind="quiet" onPress={() => void Share.share(Platform.OS === "ios" ? { url: MAC_PAGE } : { message: MAC_PAGE })} />
      </View>
      <Text style={[t.body, { color: c.ink }]}>Open Yappy on your Mac. It shows a square code. Point your phone at it. No code there? Open Settings in Yappy, then Phone.</Text>

      {typing ? (
        <View style={{ marginTop: space.l }}>
          <Text style={[t.headline, { color: c.ink, marginBottom: space.s }]}>Paste the link from your Mac</Text>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder="Link"
            placeholderTextColor={c.inkSoft}
            autoCapitalize="none"
            autoCorrect={false}
            multiline
            accessibilityLabel="Link from your Mac"
            style={[t.body, styles.input, { color: c.ink, backgroundColor: c.cell }]}
            testID="link"
          />
        </View>
      ) : scanning ? (
        <View style={styles.camera}>
          <CameraView style={StyleSheet.absoluteFill} facing="back" barcodeScannerSettings={{ barcodeTypes: ["qr"] }} onBarcodeScanned={busy ? undefined : (r) => read(r.data)} />
          <View style={styles.aim} pointerEvents="none" />
        </View>
      ) : null}
      {busy ? <Text style={[t.body, { color: c.inkSoft, marginTop: space.m, textAlign: "center" }]}>Connecting…</Text> : null}
      {problem ? <Problem text={problem} /> : null}
      <View style={{ marginTop: space.l }}>
        <Button
          title={typing ? "Scan instead" : "Paste a link instead"}
          kind="quiet"
          onPress={() => {
            setTyping(!typing);
            setScanning(false);
            setProblem(null);
          }}
          testID="paste"
        />
      </View>
    </Sheet>
  );
}

/**
 * What happens with their first video, and nothing about the ones after it: before the next one the whole page is shown (components/Consent.tsx).
 * The last sentence is for a Mac that already makes videos with an AI: it takes over when something else than the story was said.
 */
function FirstConsent({ name }: { name: string }) {
  const c = useColors();
  return (
    <View style={{ gap: space.l }}>
      <Text style={[t.body, { color: c.ink }]}>
        Your voice and the photos you picked go to <Text style={{ fontWeight: "600" }}>{name}</Text>, and it makes your first video by itself. Only say yes if this Mac is yours.
      </Text>
      <Text style={[t.body, { color: c.ink }]}>Away from your Wi-Fi they travel through a company called Cloudflare. If you said something else than the story, the AI you use on this Mac gets the words and photos too.</Text>
      <View>
        <Text style={[t.small, { color: c.inkSoft }]}>By saying yes, you agree to this.</Text>
        <LegalLinks />
      </View>
    </View>
  );
}

function Problem({ text }: { text: string }) {
  const c = useColors();
  return (
    <Text style={[t.body, { color: c.red, marginTop: space.l }]} accessibilityRole="alert">
      {text}
    </Text>
  );
}

const styles = StyleSheet.create({
  camera: { height: 300, borderRadius: radius.l, overflow: "hidden", marginTop: space.l, backgroundColor: "#000000", alignItems: "center", justifyContent: "center" },
  aim: { width: 190, height: 190, borderRadius: 28, borderWidth: 4, borderColor: "rgba(255,255,255,0.9)" },
  input: { minHeight: 96, borderRadius: radius.m, padding: space.l, textAlignVertical: "top" },
});
