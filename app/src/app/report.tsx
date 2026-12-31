// Telling us about a video that should not have been made. Choosing a reason sends it, and the same page then says that it has arrived.
import * as Haptics from "expo-haptics";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { AccessibilityInfo, Text, View } from "react-native";

import { Icon } from "@/components/Icon";
import { Button } from "@/components/Press";
import { Row, Section } from "@/components/Rows";
import { Sheet } from "@/components/Sheet";
import { useDelete } from "@/hooks/useDelete";
import { useStore } from "@/hooks/useStore";
import { library } from "@/lib/library";
import { REASONS, report } from "@/lib/report";
import { space, type as t, useColors } from "@/theme";

export default function Report() {
  const c = useColors();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const item = useStore(library).find((i) => i.id === id);
  const [sending, setSending] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const askToDelete = useDelete();
  if (!item) return <Redirect href="/" />;

  const send = async (reason: string) => {
    if (sending) return;
    setSending(reason);
    setProblem(null);
    try {
      await report(item, reason);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      AccessibilityInfo.announceForAccessibility("Your report was sent.");
      setSent(true);
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setSending(null);
    }
  };

  if (sent)
    return (
      <Sheet
        title="Your report was sent"
        footer={
          <View style={{ gap: space.s }}>
            <Button title="Done" onPress={() => router.back()} testID="report-done" />
            <Button title="Delete this video" kind="danger" onPress={() => askToDelete(item)} />
          </View>
        }
      >
        <Icon name="check" size={40} color={c.blue} style={{ marginBottom: space.l }} />
        <Text style={[t.body, { color: c.ink }]}>Thank you. A person looks at every report within 24 hours. If our filter should have stopped this video, we fix the filter.</Text>
        <Text style={[t.body, { color: c.ink, marginTop: space.m }]}>Nobody else can see this video. It is only on this phone{item.route === "own" ? " and on your computer" : ""}.</Text>
      </Sheet>
    );

  return (
    <Sheet title="What’s wrong with this video?">
      <Section top note="We get the reason, the title and the kind of video. The video stays with you, and we don’t learn who you are.">
        {REASONS.map((r, k) => (
          <Row key={r} first={!k} title={r} detail={sending === r ? "Sending" : undefined} end="forward" onPress={() => void send(r)} />
        ))}
      </Section>
      {problem ? <Text style={[t.small, { color: c.red, marginTop: space.m }]}>{problem}</Text> : null}
    </Sheet>
  );
}
