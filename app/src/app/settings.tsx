import Constants from "expo-constants";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Alert, Linking, Text, Platform } from "react-native";

import { BrollRows } from "@/components/BrollRows";
import { LEGAL } from "@/components/LegalLinks";
import { Row, Section } from "@/components/Rows";
import { Sheet } from "@/components/Sheet";
import { VoiceRows } from "@/components/VoiceRows";
import { useStore } from "@/hooks/useStore";
import { useStudioVoice } from "@/hooks/useStudioVoice";
import { CONTACT, cloudAvailable, deleteAccount, refreshCredits, session, signOut } from "@/lib/cloud";
import { computer } from "@/lib/connect";
import { gate, known, silence } from "@/lib/gate";
import { leaveComputer } from "@/lib/studio";
import type { StudioVoice } from "@/lib/protocol";
import { chooseRoute, currentRoute, settings } from "@/lib/settings";
import { cantSpeak, deleteStudioVoice, usesFish, voicePlan, whyNot } from "@/lib/voice";
import { space, type as t, useColors } from "@/theme";

export default function SettingsScreen() {
  const c = useColors();
  const router = useRouter();
  const own = useStore(computer);
  const account = useStore(session);
  const chosen = useStore(settings);
  const route = currentRoute(chosen, !!own, !!account);
  const signedIn = !!account;
  const { voice } = useStudioVoice();
  const quiet = useStore(silence);
  const mac = gate(own, useStore(known), quiet);
  const [deleting, setDeleting] = useState(false);
  /** Whose voice is heard is asked first: it is what changes every video. */
  const voices = own && voice && voicePlan("own", voice, chosen) !== "hidden" ? voice : null;
  useEffect(() => {
    if (signedIn) refreshCredits().catch(() => {});
  }, [signedIn]);

  const forget = () =>
    Alert.alert(`Disconnect ${own?.name}?`, "Videos already on this phone stay. To use this computer again, scan its code.", [
      { text: "Cancel", style: "cancel" },
      { text: "Disconnect", style: "destructive", onPress: leaveComputer },
    ]);
  const dropVoice = () =>
    Alert.alert("Delete your cloned voice?", `The copy of your voice${voice && usesFish(voice) ? ` at Fish Audio and on ${own?.name}` : ` on ${own?.name}`} will be gone for good. Your recordings and finished videos stay.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete voice",
        style: "destructive",
        onPress: () => {
          setDeleting(true);
          deleteStudioVoice()
            .catch((e: Error) => Alert.alert("It wasn’t deleted", e.message))
            .finally(() => setDeleting(false));
        },
      },
    ]);
  const remove = () =>
    Alert.alert("Delete your account?", `Your account, everything on our server${account?.credits ? ` and the ${account.credits === 1 ? "1 video" : `${account.credits} videos`} you still have` : ""} will be gone for good. Videos on this phone stay.${account?.monthly && account.monthly.state !== "off" ? ` Your monthly plan goes on until you cancel it in the ${Platform.OS === "ios" ? "App Store" : "Play Store"}.` : ""}`, [
      { text: "Cancel", style: "cancel" },
      { text: "Delete account", style: "destructive", onPress: () => void deleteAccount().catch((e: Error) => Alert.alert("It wasn’t deleted", e.message)) },
    ]);

  const n = account?.credits;
  return (
    <Sheet title="Settings">
      {voices ? (
        <Section top title="Which voice?" note="For your next videos. You can also change it for each one, right after you talk.">
          <VoiceRows voice={voices} />
        </Section>
      ) : null}
      <Section top={!voices} title="Who makes your videos">
        <Row first icon="computer" title={own ? own.name : "My own computer"} detail={mac === "setup" ? "Its setup isn’t finished yet" : mac === "code" ? "It has a new code. Scan it again" : own && quiet ? "No connection right now" : own ? "Free, with your own AI plan" : "Free. Not connected yet"} end={route === "own" ? "check" : own ? null : "forward"} onPress={() => (own ? chooseRoute("own") : router.push("/pair"))} />
        {/* Only offered once it is open. */}
        {cloudAvailable || account ? <Row icon="cloud" title="Our studio" detail={account ? (n === null || n === undefined ? "Signed in" : n === 1 ? "1 video left" : `${n} videos left`) : "No Mac needed"} end={route === "cloud" ? "check" : account ? null : "forward"} onPress={() => (account ? chooseRoute("cloud") : router.push({ pathname: "/connect", params: { pick: "cloud" } }))} /> : null}
      </Section>
      {own ? (
        <Section>
          <Row first icon="scan" title="Scan the code again" onPress={() => router.push("/pair")} />
          <Row icon="unlink" title="Disconnect this computer" danger onPress={forget} />
        </Section>
      ) : null}
      {own && voice ? (
        <Section>
          <Row first icon="mic" title="Cloned voice" detail={aboutVoice(voice, own.name)} />
          {voice.name || voice.state === "ready" || voice.state === "making" ? <Row icon="trash" title="Delete cloned voice" detail={deleting ? "Deleting" : undefined} danger onPress={deleting ? undefined : dropVoice} /> : null}
        </Section>
      ) : null}
      {own ? <BrollRows apart /> : null}
      {account ? (
        <Section title="Account">
          <Row first icon="add" title={account?.monthly ? "Your monthly plan" : "Get more videos"} end="forward" onPress={() => router.push("/buy")} />
          <Row icon="signOut" title="Sign out" onPress={() => void signOut()} />
          <Row icon="trash" title="Delete account" danger onPress={remove} />
        </Section>
      ) : null}
      <Section>
        <Row first icon="rules" title={LEGAL.rules} end="forward" onPress={() => router.push({ pathname: "/legal", params: { page: "rules" } })} />
        <Row icon="lock" title={LEGAL.privacy} end="forward" onPress={() => router.push({ pathname: "/legal", params: { page: "privacy" } })} />
        <Row icon="page" title={LEGAL.terms} end="forward" onPress={() => router.push({ pathname: "/legal", params: { page: "terms" } })} />
        <Row icon="mail" title="Write to us" detail={CONTACT} end="forward" onPress={() => void Linking.openURL(`mailto:${CONTACT}`).catch(() => Alert.alert("Write to us", CONTACT))} />
      </Section>
      <Text style={[t.small, { color: c.inkSoft, marginTop: space.xl }]}>Yappy.mov {Constants.expoConfig?.version}. Videos are made with AI: Claude, or the model you chose on your Mac. AI can get things wrong: watch a video before you share it.</Text>
    </Sheet>
  );
}

function aboutVoice(v: StudioVoice, computer: string): string {
  if (cantSpeak(v)) return whyNot(v);
  if (v.state === "making") return "Being made from your recording";
  if (v.state !== "ready") return v.state === "none" ? "Made with your next video" : "None yet. You’re asked before one is made.";
  const day = v.made ? new Date(v.made) : null;
  const made = day && !Number.isNaN(day.getTime()) ? `made on ${day.toLocaleDateString(undefined, { day: "numeric", month: "long" })}` : "ready";
  return `${v.name ? `${v.name}, ${made}` : `${made[0]!.toUpperCase()}${made.slice(1)}`}. ${usesFish(v) ? "Kept private at Fish Audio" : `Kept on ${computer}`}`;
}
