// Which folder Claude may pick your own pictures and clips from. Shown before it is used for the first time, and from then on to change it.
import { Redirect, useRouter } from "expo-router";
import { useState } from "react";
import { Alert, Text, View } from "react-native";

import { Button } from "@/components/Press";
import { Row, Section } from "@/components/Rows";
import { Sheet } from "@/components/Sheet";
import { useBroll } from "@/hooks/useBroll";
import { useStore } from "@/hooks/useStore";
import { aboutFolder, brollPlan, chooseOnComputer, useFolder as sayYes } from "@/lib/broll";
import { computer } from "@/lib/connect";
import { settings } from "@/lib/settings";
import { space, type as t, useColors } from "@/theme";

export default function Broll() {
  const c = useColors();
  const router = useRouter();
  const own = useStore(computer);
  const chosen = useStore(settings);
  const folder = useBroll(true);
  const [asking, setAsking] = useState(false);
  if (!own || !folder) return <Redirect href="/" />;
  const on = brollPlan("own", folder, chosen, own) === "on";

  const close = () => (router.canGoBack() ? router.back() : router.replace("/"));
  const choose = () => {
    setAsking(true);
    chooseOnComputer()
      .catch((e: Error) => Alert.alert("The folder can’t be changed right now", e.message))
      .finally(() => setAsking(false));
  };

  return (
    <Sheet
      title="Your B-roll"
      footer={
        <Button
          title={on ? "Done" : "Use this folder"}
          onPress={() => {
            if (!on) void sayYes();
            close();
          }}
          testID="broll-yes"
        />
      }
    >
      <Text style={[t.body, { color: c.ink }]}>Claude may use your own pictures and videos when they fit what you say. When nothing fits, it makes everything itself.</Text>
      <Section title={`Folder on ${own.name}`}>
        <Row first icon="folder" title={folder.place} detail={aboutFolder(folder, own.name)} />
        <Row icon="computer" title="Choose another folder" detail={asking ? `Asking ${own.name}` : folder.choosing ? `Now pick it on ${own.name}` : undefined} end="forward" onPress={asking ? undefined : choose} />
      </Section>
      <View style={{ marginTop: space.s }}>
        <Text style={[t.small, { color: c.inkSoft }]}>Any picture or video format works. Your files stay on your computer. Claude gets small still pictures of them, to know what they show.</Text>
      </View>
    </Sheet>
  );
}
