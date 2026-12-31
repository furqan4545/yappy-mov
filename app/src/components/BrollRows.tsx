// The switch that lets Claude pick from your own folder of pictures and clips, and the folder itself. The same on the screen
// where a video is made and in Settings.
import { useRouter } from "expo-router";
import { View } from "react-native";

import { useBroll } from "@/hooks/useBroll";
import { useStore } from "@/hooks/useStore";
import { aboutFolder, brollPlan } from "@/lib/broll";
import { computer } from "@/lib/connect";
import { settings } from "@/lib/settings";
import { space } from "@/theme";
import { Row, Section, SwitchRow } from "./Rows";

/** `apart`: a section of its own, as in Settings. Otherwise it belongs to what is right above it. */
export function BrollRows({ apart }: { apart?: boolean }) {
  const router = useRouter();
  const own = useStore(computer);
  const chosen = useStore(settings);
  const folder = useBroll(chosen.broll);
  const plan = brollPlan("own", folder, chosen, own);
  if (plan === "hidden" || !own || !folder) return null;
  const open = () => router.push("/broll");
  const change = (broll: boolean) => {
    // The first time, the person sees which folder it is before anything is used from it.
    if (plan === "new") return open();
    settings.set((s) => ({ ...s, broll }));
  };
  return (
    <View style={{ marginTop: apart ? 0 : space.m }}>
      <Section top={!apart}>
        <SwitchRow first title="Use my B-roll" detail={`Claude may pick from your own pictures and videos on ${own.name}.`} value={plan === "on"} onChange={change} testID="broll" />
        {plan === "on" ? <Row icon="folder" title={folder.place} detail={aboutFolder(folder, own.name)} end="forward" onPress={open} /> : null}
      </Section>
    </View>
  );
}
