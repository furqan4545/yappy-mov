// Telling us about a video that should not have been made. Works for videos from your own computer too, without an account.
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Alert, Text } from "react-native";

import { Row, Section } from "@/components/Rows";
import { Sheet } from "@/components/Sheet";
import { useStore } from "@/hooks/useStore";
import { report } from "@/lib/cloud";
import { jobOf, library } from "@/lib/library";
import { space, type as t, useColors } from "@/theme";

const REASONS = ["Hurtful or hateful", "Sexual", "Violent or dangerous", "Shows a real person falsely", "Something else"];

export default function Report() {
  const c = useColors();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const item = useStore(library).find((i) => i.id === id);
  const [sending, setSending] = useState<string | null>(null);
  if (!item) return <Redirect href="/" />;

  const send = async (reason: string) => {
    if (sending) return;
    setSending(reason);
    try {
      await report({ id: jobOf(item), reason, style: item.style, route: item.route ?? "own", title: item.remote?.title ?? "" });
      router.back();
      Alert.alert("Thank you", "We look at every report. You can also delete the video.");
    } catch (e) {
      Alert.alert("It wasn’t sent", (e as Error).message);
    } finally {
      setSending(null);
    }
  };

  return (
    <Sheet title="What’s wrong with it?">
      <Text style={[t.body, { color: c.ink, marginBottom: space.l }]}>We get your answer, the title and the kind of video. The video itself stays with you.</Text>
      <Section top>
        {REASONS.map((r, k) => (
          <Row key={r} first={!k} title={r} detail={sending === r ? "Sending" : undefined} end="forward" onPress={() => void send(r)} />
        ))}
      </Section>
    </Sheet>
  );
}
