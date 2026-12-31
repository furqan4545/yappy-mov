// Who makes the video: Claude on your own computer (free), or our studio (paid). Asked once, when it is first needed.
import * as Haptics from "expo-haptics";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Alert, Text, View } from "react-native";

import { Consent } from "@/components/Consent";
import { Button } from "@/components/Press";
import { Row, Section } from "@/components/Rows";
import { Sheet } from "@/components/Sheet";
import { AppleButton, GoogleButton } from "@/components/SignInButtons";
import { useStore } from "@/hooks/useStore";
import { canUseApple, canUseGoogle, canUseTestAccount, cloudAvailable, session, signInForTesting, signInWithApple, signInWithGoogle } from "@/lib/cloud";
import { computer } from "@/lib/connect";
import { agree, chooseRoute, currentRoute, settings } from "@/lib/settings";
import type { Route } from "@/lib/studio";
import { space, type as t, useColors } from "@/theme";

export default function Connect() {
  const c = useColors();
  const router = useRouter();
  const { then, pick } = useLocalSearchParams<{ then?: string; pick?: Route }>();
  const own = useStore(computer);
  const account = useStore(session);
  useStore(settings);
  const now = currentRoute();
  const [picked, setPicked] = useState<Route>(pick ?? now ?? "own");
  const [busy, setBusy] = useState<"apple" | "google" | "test" | null>(null);

  const done = (route: Route) => {
    agree(route);
    chooseRoute(route);
    router.back();
  };

  const signIn = async (how: "apple" | "google" | "test") => {
    setBusy(how);
    try {
      const ok = await { apple: signInWithApple, google: signInWithGoogle, test: signInForTesting }[how]();
      if (!ok) return;
      agree("cloud");
      chooseRoute("cloud");
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if ((session.get()?.credits ?? 0) > 0) router.back();
      else router.replace({ pathname: "/buy", params: then ? { then } : {} });
    } catch (e) {
      Alert.alert("Couldn’t sign in", (e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const footer =
    picked === "own" ? (
      own ? (
        <View style={{ gap: space.s }}>
          <Button title={`Use ${own.name}`} onPress={() => done("own")} />
          <Button title="Connect another computer" kind="quiet" onPress={() => router.push("/pair")} />
        </View>
      ) : (
        <Button title="Connect my computer" icon="scan" onPress={() => router.push("/pair")} />
      )
    ) : account ? (
      <Button title="Use our studio" onPress={() => done("cloud")} />
    ) : !cloudAvailable ? (
      <Text style={[t.body, { color: c.inkSoft, textAlign: "center", paddingVertical: space.m }]}>Our studio isn’t open yet. Your own computer works today.</Text>
    ) : (
      <View style={{ gap: space.s }}>
        {canUseApple ? <AppleButton busy={!!busy} onPress={() => void signIn("apple")} /> : null}
        {canUseGoogle ? <GoogleButton busy={!!busy} onPress={() => void signIn("google")} /> : null}
        {canUseTestAccount ? <Button title="Test account (development only)" kind="quiet" busy={busy === "test"} disabled={!!busy} onPress={() => void signIn("test")} testID="test-account" /> : null}
      </View>
    );

  return (
    <Sheet title="Who makes it?" footer={footer}>
      <Section top>
        <Row first role="radio" icon="computer" title="My own computer" detail="Free. Your Mac makes it, with your own Claude plan." onPress={() => setPicked("own")} end={picked === "own" ? "check" : null} />
        {cloudAvailable ? <Row role="radio" icon="cloud" title="Our studio does it" detail="No Mac needed. 20 videos a month, or 40 once." onPress={() => setPicked("cloud")} end={picked === "cloud" ? "check" : null} /> : null}
      </Section>

      <Text style={[t.headline, { color: c.ink, marginTop: space.xl }]} accessibilityRole="header">
        {picked === "own" ? "What you need" : "How it works"}
      </Text>
      <Text style={[t.body, { color: c.ink, marginTop: space.xs }]}>
        {picked === "own" ? "A Mac with an Apple chip, our free Mac program Yappy, and your own paid Claude plan. On the Mac you can choose ChatGPT or DeepSeek instead. Leave the Mac on, and you can record from anywhere." : "You sign in, choose 20 videos a month or 40 once, and we make them on our computers. Each can be up to 2 minutes long."}
      </Text>

      <Consent route={picked} action={picked === "own" ? "connecting" : "signing in"} />
    </Sheet>
  );
}
