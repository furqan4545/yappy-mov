// Asked once, just before the first video with the studio voice: may the computer make a copy of your voice?
import { Redirect, useLocalSearchParams } from "expo-router";
import { Text, View } from "react-native";

import { LegalLinks } from "@/components/LegalLinks";
import { Button } from "@/components/Press";
import { Row, Section } from "@/components/Rows";
import { Sheet } from "@/components/Sheet";
import { useSend } from "@/hooks/useSend";
import { useStore } from "@/hooks/useStore";
import { useStudioVoice } from "@/hooks/useStudioVoice";
import { computer } from "@/lib/connect";
import { library } from "@/lib/library";
import { answerVoice, usesFish } from "@/lib/voice";
import { space, type as t, useColors } from "@/theme";

export default function Voice() {
  const c = useColors();
  const { then } = useLocalSearchParams<{ then: string }>();
  const item = useStore(library).find((i) => i.id === then);
  const own = useStore(computer);
  const { voice } = useStudioVoice();
  const send = useSend();
  if (!item || !own || !voice) return <Redirect href="/" />;
  const fish = usesFish(voice);

  const answer = (yes: boolean) => {
    answerVoice(yes);
    send(item, "own");
  };

  return (
    <Sheet
      title="Your cloned voice"
      footer={
        <View style={{ gap: space.s }}>
          <Button title="Use my cloned voice" onPress={() => answer(true)} testID="voice-yes" />
          <Button title="Keep my original voice" kind="quiet" onPress={() => answer(false)} testID="voice-no" />
        </View>
      }
    >
      <Text style={[t.body, { color: c.ink }]}>Your words are spoken again in your own voice, clean like in a studio. For that, Yappy.mov makes a copy of your voice from this recording.</Text>
      <Section>
        {fish ? (
          <Row first icon="cloud" title="Sent to Fish Audio" detail="A company that makes the voice. This recording and the words of your videos go there. The copy is kept private, only for your own videos." />
        ) : (
          <Row first icon="computer" title={`Kept on ${own.name}`} detail="Used only for your own videos" />
        )}
        <Row icon="trash" title="Delete it any time" detail="In Settings, under Cloned voice" />
        <Row icon="mic" title="Only record your own voice" detail="Never make a copy of somebody else’s" />
      </Section>
      <LegalLinks />
    </Sheet>
  );
}
