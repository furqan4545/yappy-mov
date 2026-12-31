// After talking: hear it back, pick a kind of video, add your own photos if you like, and send it off.
import * as Haptics from "expo-haptics";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { File } from "expo-file-system";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Alert, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";

import { Icon } from "@/components/Icon";
import { Button, Press } from "@/components/Press";
import { BrollRows } from "@/components/BrollRows";
import { LengthRows } from "@/components/LengthRows";
import { Section } from "@/components/Rows";
import { Sheet } from "@/components/Sheet";
import { StyleTile } from "@/components/StyleTile";
import { VoiceBar } from "@/components/VoiceBar";
import { VoiceRows } from "@/components/VoiceRows";
import { useMacReady } from "@/hooks/useMacReady";
import { useSend } from "@/hooks/useSend";
import { useStore } from "@/hooks/useStore";
import { useStudioVoice } from "@/hooks/useStudioVoice";
import { brollPlan, knownBroll, theFolder } from "@/lib/broll";
import { refreshCredits, session, tooLongForCloud } from "@/lib/cloud";
import { computer } from "@/lib/connect";
import { VOICE, fileOf, library, patchItem, removeItem, type OwnFile } from "@/lib/library";
import { agreedTo, currentRoute, settings } from "@/lib/settings";
import { chosenStyle, stylesFor } from "@/lib/styles";
import { forgetInStudio } from "@/lib/sync";
import { voicePlan } from "@/lib/voice";
import { HIT, MAX_WIDTH, radius, space, type as t, useColors } from "@/theme";

const MAX_FILES = 12;

export default function Make() {
  const c = useColors();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { width: screen, fontScale } = useWindowDimensions();
  const item = useStore(library).find((i) => i.id === id);
  const own = useStore(computer);
  const account = useStore(session);
  const chosen = useStore(settings);
  const { voice } = useStudioVoice();
  const broll = useStore(knownBroll);
  const send = useSend();
  const macReady = useMacReady();
  const [asking, setAsking] = useState(false);
  const [adding, setAdding] = useState(false);
  const [sent, setSent] = useState(false);
  if (!item) return <Redirect href="/" />;
  // Its film turned up after all while this was open.
  if (!sent && (item.phase === "making" || item.phase === "ready")) return <Redirect href={{ pathname: "/video/[id]", params: { id: item.id } }} />;

  const route = currentRoute(chosen, !!own, !!account);
  const kinds = stylesFor(route);
  const style = chosenStyle(item.style, route);
  const plan = voicePlan(route, voice, chosen);
  /** Claude may also pick from the folder on the computer. */
  const picks = brollPlan(route, theFolder(own, broll), chosen, own) === "on";
  const width = Math.min(MAX_WIDTH, screen - 2 * (space.l + space.xs));
  // Very large text needs room for whole words.
  const columns = fontScale > 1.6 ? 2 : width > 460 ? 6 : 3;
  const tile = Math.floor((width - space.m * (columns - 1)) / columns);

  const addFiles = async () => {
    setAdding(true);
    try {
      await pickFiles();
    } finally {
      setAdding(false);
    }
  };
  const pickFiles = async () => {
    try {
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images", "videos"], allowsMultipleSelection: true, selectionLimit: MAX_FILES - item.own.length, orderedSelection: true, quality: 0.9, videoMaxDuration: 120 });
      if (r.canceled) return;
      const taken = new Set(item.own.map((o) => o.name));
      const next: OwnFile[] = [];
      let n = 1;
      for (const a of r.assets.slice(0, MAX_FILES - item.own.length)) {
        const kind = a.type === "video" ? "video" : "image";
        const ext = (/\.([a-z0-9]{2,4})$/i.exec(a.fileName ?? a.uri)?.[1] ?? (kind === "video" ? "mp4" : "jpg")).toLowerCase();
        const good = kind === "video" ? (["mp4", "mov", "m4v"].includes(ext) ? ext : "mp4") : ["jpg", "jpeg", "png", "webp", "heic"].includes(ext) ? ext : "jpg";
        while ([...taken].some((x) => x.startsWith(`own-${n}.`))) n++;
        const name = `own-${n}.${good}`;
        taken.add(name);
        await new File(a.uri).copy(fileOf(item.id, name), { overwrite: true });
        next.push({ name, kind });
      }
      patchItem(item.id, (i) => ({ own: [...i.own, ...next] }));
    } catch {
      Alert.alert("That couldn’t be added", "One of them may still be in the cloud. Check your connection, or pick another one.");
    }
  };

  // Nothing leaves the phone before the person has seen where it goes.
  const agreed = !!route && agreedTo(route, chosen);
  const go = async () => {
    if (!route || !agreed) return router.push({ pathname: "/connect", params: { then: item.id, ...(route ? { pick: route } : {}) } });
    if (route === "own") {
      setAsking(true);
      const can = await macReady();
      setAsking(false);
      if (!can) return;
    }
    // Said before anything is paid or sent.
    const long = route === "cloud" ? tooLongForCloud(item.seconds) : null;
    if (long) return Alert.alert("That is too long", long);
    if (route === "cloud" && account?.credits === 0) {
      // The number on the phone may be old: a payment can take a while.
      setAdding(true);
      const n = await refreshCredits().catch(() => 0);
      setAdding(false);
      if (!n) return router.push({ pathname: "/buy", params: { then: item.id } });
    }
    // Asked once: the sheet sends the video off itself, with either answer.
    if (plan === "ask") return router.push({ pathname: "/voice", params: { then: item.id } });
    setSent(true);
    send(item, route);
  };

  const remove = () =>
    Alert.alert("Delete this recording?", "It can’t be undone.", [
      { text: "Keep it", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => {
          router.dismissTo("/");
          forgetInStudio(item);
          removeItem(item.id);
        },
      },
    ]);

  const where = route === "own" ? `Made on ${own?.name ?? "your computer"}` : route === "cloud" ? `Made in our studio. ${left(account?.credits)}` : null;

  return (
    <Sheet
      title="Make a video"
      footer={
        <>
          <Button title={agreed && plan !== "ask" ? "Make my video" : "Next"} busy={adding || asking} onPress={() => void go()} testID="make" />
          {where ? (
            <Press label={`${where}. Change`} onPress={() => router.push("/connect")} style={styles.where}>
              <Text style={[t.small, { color: c.inkSoft, textAlign: "center", flexShrink: 1 }]}>{where}</Text>
              <Icon name="forward" size={12} color={c.inkSoft} />
            </Press>
          ) : null}
        </>
      }
    >
      {item.problem ? <Text style={[t.small, { color: c.red, marginBottom: space.m }]}>{item.problem === "no_credits" ? "You have no videos left. Get more to make this one." : item.problem}</Text> : null}
      <VoiceBar uri={fileOf(item.id, VOICE).uri} seconds={item.seconds} levels={item.levels} />
      {/* Right under the recording, because it is about how that sounds in the video. */}
      {plan !== "hidden" && voice ? (
        <Section title="Which voice?">
          <VoiceRows voice={voice} />
        </Section>
      ) : null}

      {route === "own" ? (
        <Section title="How long?">
          <LengthRows seconds={item.seconds} />
        </Section>
      ) : null}

      <Text style={[t.headline, styles.heading, { color: c.ink }]} accessibilityRole="header">
        What kind of video?
      </Text>
      <View style={styles.grid} accessibilityRole="radiogroup">
        {kinds.map((s) => (
          <StyleTile
            key={s.id}
            info={s}
            width={tile}
            chosen={style === s.id}
            onPress={() => {
              if (style !== s.id) void Haptics.selectionAsync();
              patchItem(item.id, { style: s.id });
            }}
          />
        ))}
      </View>

      <Text style={[t.headline, styles.heading, { color: c.ink }]} accessibilityRole="header">
        Your own photos and videos
      </Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.s, paddingBottom: space.xs }} style={{ marginHorizontal: -space.l, paddingHorizontal: space.l }}>
        {item.own.map((o) => (
          <Press key={o.name} label={`Remove this ${o.kind === "image" ? "photo" : "video"}`} onPress={() => patchItem(item.id, (i) => ({ own: i.own.filter((x) => x.name !== o.name) }))}>
            <View style={[styles.thumb, { backgroundColor: c.skeleton }]}>
              {o.kind === "image" ? <Image source={{ uri: fileOf(item.id, o.name).uri }} style={StyleSheet.absoluteFill} contentFit="cover" /> : <Icon name="play" size={24} color={c.inkSoft} />}
              <View style={styles.remove}>
                <Icon name="close" size={11} color="#FFFFFF" />
              </View>
            </View>
          </Press>
        ))}
        {item.own.length < MAX_FILES ? (
          <Press label="Add photos or videos" onPress={() => void addFiles()} disabled={adding} style={[styles.thumb, { backgroundColor: c.cell, width: item.own.length ? 84 : 132 }]}>
            <Icon name="add" size={22} color={c.blue} />
            {item.own.length ? null : <Text style={[t.small, { color: c.ink, marginTop: space.xs }]}>{adding ? "Adding" : "Add"}</Text>}
          </Press>
        ) : null}
      </ScrollView>
      <Text style={[t.small, { color: c.inkSoft, marginTop: space.s }]}>{item.own.length ? "Claude shows these where they fit your words." : picks ? "Optional. Add something just for this video." : "Optional. Without them, Claude finds or draws everything."}</Text>
      {route === "own" ? <BrollRows /> : null}
      <Press role="link" label="Nothing sexual, hateful or cruel. See what isn’t allowed" onPress={() => router.push({ pathname: "/legal", params: { page: "rules" } })} style={styles.rules} testID="rules">
        <Text style={[t.small, { color: c.inkSoft }]}>
          Nothing sexual, hateful or cruel. <Text style={{ color: c.blue, fontWeight: "600" }}>See what isn’t allowed</Text>
        </Text>
      </Press>
      <Press label="Delete this recording" onPress={remove} style={styles.remove1} testID="delete">
        <Text style={[t.small, { color: c.red, fontWeight: "600" }]}>Delete this recording</Text>
      </Press>
    </Sheet>
  );
}

const left = (n: number | null | undefined) => (n === null || n === undefined ? "" : n === 1 ? "1 video left" : `${n} videos left`);

const styles = StyleSheet.create({
  heading: { marginTop: space.xl, marginBottom: space.m },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: space.m, rowGap: space.l },
  thumb: { width: 84, height: 84, borderRadius: radius.m, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  remove: { position: "absolute", right: 5, top: 5, width: 22, height: 22, borderRadius: 11, backgroundColor: "rgba(0,0,0,0.6)", alignItems: "center", justifyContent: "center" },
  remove1: { minHeight: HIT, justifyContent: "center", alignSelf: "flex-start" },
  rules: { minHeight: HIT, justifyContent: "center", marginTop: space.l },
  where: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.xs, minHeight: HIT, paddingTop: space.xs },
});
