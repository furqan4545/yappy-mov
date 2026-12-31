// Two ways to pay, nothing else: 20 videos every month, or 40 once. The money goes through Apple or Google, and so do the prices.
import * as Haptics from "expo-haptics";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, AppState, Linking, Platform, StyleSheet, Text, View } from "react-native";

import { Icon } from "@/components/Icon";
import { LegalLinks } from "@/components/LegalLinks";
import { Button, Press } from "@/components/Press";
import { Row, Section } from "@/components/Rows";
import { Sheet } from "@/components/Sheet";
import { useStore } from "@/hooks/useStore";
import { askForNews, buy, checkPayment, loadPacks, managePlan, restore, session, tooLongForCloud, type Monthly, type Pack, type Session } from "@/lib/cloud";
import { library, patchItem } from "@/lib/library";
import { HIT, radius, space, type as t, useColors } from "@/theme";

const STORE = Platform.OS === "ios" ? "App Store" : "Play Store";
const PAID_WITH = Platform.OS === "ios" ? "You pay with your Apple Account." : "You pay with your Google account.";
const CANCEL =
  Platform.OS === "ios"
    ? "Cancel any time, on this page or in your iPhone’s Settings (your name, then Subscriptions), at least a day before the next payment."
    : "Cancel any time before the next payment, on this page or in the Play Store (your picture, then Payments & subscriptions).";

const videos = (n: number) => (n === 1 ? "1 video" : `${n} videos`);
const day = (ms: number) => new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "long" });

export default function Buy() {
  const c = useColors();
  const router = useRouter();
  const { then } = useLocalSearchParams<{ then?: string }>();
  const account = useStore(session);
  const waitingItem = useStore(library).find((i) => i.id === then);
  const [packs, setPacks] = useState<Pack[] | null>(null);
  const [picked, setPicked] = useState<Pack["id"]>("monthly");
  const [busy, setBusy] = useState<"buy" | "restore" | "manage" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const load = useCallback(() => {
    setProblem(null);
    setPacks(null);
    loadPacks().then(
      (p) => (p.length ? setPacks(p) : setProblem("There is nothing to buy right now. Try again later.")),
      (e: Error) => setProblem(e.message),
    );
  }, []);
  const signedIn = !!account;
  useEffect(() => {
    if (!signedIn) return;
    load();
    const ask = () => void askForNews().catch(() => {});
    ask();
    // Back from the store's page: maybe the plan was cancelled there, or the payment was put right.
    const back = AppState.addEventListener("change", (s) => s === "active" && ask());
    return () => back.remove();
  }, [load, signedIn]);

  /** A payment that is still being checked, and the account before it. */
  const [waiting, setWaiting] = useState<{ what: Pack["id"]; before: Session } | null>(null);
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => {
      checkPayment(waiting.what, waiting.before).then(
        (here) => {
          if (!here) return;
          setWaiting(null);
          if (then) patchItem(then, { problem: undefined });
          Alert.alert("It went through", `You have ${videos(session.get()?.credits ?? 0)} now.`);
        },
        () => {},
      );
    }, 5000);
    return () => clearInterval(timer);
  }, [waiting, then]);

  // Signed out (or the sign-in ran out): the way to buy starts with signing in.
  if (!account) return <Redirect href={{ pathname: "/connect", params: { pick: "cloud", ...(then ? { then } : {}) } }} />;

  const plan = account.monthly;
  // Who has the monthly plan already isn't offered it once more.
  const offered = packs?.filter((p) => !plan || p.id === "once");
  const chosen = offered?.find((p) => p.id === picked) ?? offered?.[0];
  /** The recording they want to make a video of. Better said before paying than after. */
  const tooLong = waitingItem ? tooLongForCloud(waitingItem.seconds) : null;

  const pay = async () => {
    if (!chosen) return;
    setBusy("buy");
    try {
      const r = await buy(chosen);
      if (r === "cancelled") return;
      if (r === "pending") {
        setWaiting({ what: chosen.id, before: account });
        return Alert.alert("Almost there", "The payment is still being checked. Your videos appear here as soon as it goes through.");
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (then) patchItem(then, { problem: undefined });
      router.back();
    } catch (e) {
      Alert.alert("That didn’t work", (e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const again = async () => {
    setBusy("restore");
    try {
      const { credits, monthly } = await restore();
      if (monthly) Alert.alert("Your monthly plan is here", `You have ${videos(credits ?? 0)} left.`);
      else Alert.alert(credits ? `You have ${videos(credits)} left` : "Nothing to restore", credits ? undefined : "This account has no videos left and no monthly plan.");
    } catch (e) {
      Alert.alert("That didn’t work", (e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const manage = async () => {
    setBusy("manage");
    try {
      const page = await managePlan();
      if (page) await Linking.openURL(page);
      else await askForNews();
    } catch {
      Alert.alert("That page didn’t open", `Open the ${STORE} and look for your subscriptions there.`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Sheet
      title="Get videos"
      footer={
        problem || (packs && !chosen) ? undefined : (
          <Button title={!chosen ? "Subscribe" : chosen.id === "monthly" ? `Subscribe for ${chosen.price} a month` : `Buy ${videos(chosen.videos)} for ${chosen.price}`} busy={busy === "buy"} disabled={!chosen || !!busy} onPress={() => void pay()} testID="pay" />
        )
      }
    >
      {tooLong ? (
        <Text style={[t.body, { color: c.red, marginBottom: space.l }]} accessibilityRole="alert">
          {tooLong}
        </Text>
      ) : null}
      {plan ? (
        <Plan plan={plan} bought={account.bought ?? 0} busy={busy === "manage"} onManage={() => void manage()} />
      ) : (
        <Text style={[t.body, { color: c.ink }]}>
          {account.credits ? `You have ${videos(account.credits)} left. ` : ""}Each recording becomes one finished video, up to 2 minutes long. If one fails, you get it back.
        </Text>
      )}
      {account.owed ? (
        <Text style={[t.body, { color: c.ink, marginTop: space.m }]}>
          You got your money back for {videos(account.owed)} that {account.owed === 1 ? "was" : "were"} already made. What you buy now pays for {account.owed === 1 ? "it" : "them"} first.
        </Text>
      ) : null}

      {plan && offered?.length ? (
        <Text style={[t.headline, { color: c.ink, marginTop: space.xl }]} accessibilityRole="header">
          Need more this month?
        </Text>
      ) : null}
      <View style={{ gap: space.m, marginTop: plan ? space.m : space.xl }} accessibilityRole={plan ? undefined : "radiogroup"}>
        {offered ? (
          offered.map((p) => (
            <PackCard
              key={p.id}
              pack={p}
              // With one thing to buy there is nothing to choose.
              chosen={offered.length > 1 ? chosen?.id === p.id : null}
              onPress={() => {
                if (picked !== p.id) void Haptics.selectionAsync();
                setPicked(p.id);
              }}
            />
          ))
        ) : problem ? (
          <View style={{ gap: space.m }}>
            <Text style={[t.body, { color: c.red }]} accessibilityRole="alert">
              {problem}
            </Text>
            <Button title="Try again" kind="quiet" onPress={load} />
          </View>
        ) : (
          <ActivityIndicator color={c.blue} style={{ paddingVertical: 90 }} accessibilityLabel="Loading prices" />
        )}
      </View>

      {chosen ? (
        <View style={{ gap: space.s, marginTop: space.l }}>
          {(chosen.id === "monthly"
            ? [
                `Monthly plan: ${videos(chosen.videos)} every month for ${chosen.price} a month. It renews by itself until you cancel. ${PAID_WITH}`,
                `Videos left at the end of a month are gone when the next ${chosen.videos} come.`,
                `${CANCEL} You keep what is left until the month you paid for is over.`,
              ]
            : [`One payment of ${chosen.price}. Nothing renews, and these videos never expire. ${plan ? "This month’s videos are used first. " : ""}${PAID_WITH}`]
          ).map((line) => (
            <Text key={line} style={[t.small, { color: c.inkSoft }]}>
              {line}
            </Text>
          ))}
          <Text style={[t.small, { color: c.inkSoft }]}>You don’t need this if your own Mac makes your videos.</Text>
        </View>
      ) : null}
      <Press label="Restore purchases" onPress={() => void again()} disabled={!!busy} style={{ minHeight: HIT, justifyContent: "center", marginTop: space.s }} testID="restore">
        <Text style={[t.small, { color: c.blue, fontWeight: "600" }]}>{busy === "restore" ? "Looking…" : "Restore purchases"}</Text>
      </Press>
      <LegalLinks />
    </Sheet>
  );
}

/** One way to pay. What the store takes stands out, what one video comes to is only there to compare. `chosen` is null when it is the only one. */
function PackCard({ pack: p, chosen, onPress }: { pack: Pack; chosen: boolean | null; onPress: () => void }) {
  const c = useColors();
  const what = p.id === "monthly" ? `${videos(p.videos)} every month` : videos(p.videos);
  const price = p.id === "monthly" ? `${p.price} a month` : `${p.price} once`;
  const more = `${p.each ? `About ${p.each} a video. ` : ""}${p.id === "monthly" ? "Cancel any time." : "They never expire."}`;
  const inside = (
    <>
      <View style={styles.words}>
        <Text style={[t.title, { color: c.ink }]}>{what}</Text>
        <Text style={[t.headline, { color: c.ink }]}>{price}</Text>
        <Text style={[t.small, { color: c.inkSoft }]}>{more}</Text>
      </View>
      {chosen === null ? null : <View style={[styles.dot, { borderColor: chosen ? c.blue : c.inkSoft, backgroundColor: chosen ? c.blue : "transparent" }]}>{chosen ? <Icon name="check" size={12} color={c.onBlue} /> : null}</View>}
    </>
  );
  const box = [styles.pack, { backgroundColor: c.cell, borderColor: chosen ? c.blue : c.cell }];
  if (chosen === null)
    return (
      <View accessible style={box}>
        {inside}
      </View>
    );
  return (
    <Press role="radio" state={{ checked: chosen }} label={`${what}. ${price}. ${more}`} onPress={onPress} style={box} testID={`pack-${p.id}`}>
      {inside}
    </Press>
  );
}

/** What somebody with the monthly plan has, when the next videos come, and the way to cancel. */
function Plan({ plan, bought, busy, onManage }: { plan: Monthly; bought: number; busy: boolean; onManage: () => void }) {
  const when = {
    on: plan.ends > Date.now() ? `The next ${plan.of} come on ${day(plan.ends)}. What is left then is gone.` : `The next ${plan.of} are on their way.`,
    off: `It doesn’t renew any more. It ends on ${day(plan.ends)}, and you can use these until then.`,
    trouble: `Your last payment didn’t go through. The next ${plan.of} come as soon as it does.`,
  }[plan.state];
  const act = { on: "Manage or cancel", off: "Manage or turn on again", trouble: "Check how you pay" }[plan.state];
  return (
    <Section top title="Your monthly plan">
      <Row first icon={plan.state === "trouble" ? "warning" : "again"} title={`${plan.left} of ${plan.of} videos left this month`} detail={when} />
      {bought ? <Row icon="videos" title={`${videos(bought)} that never ${bought === 1 ? "expires" : "expire"}`} detail="Used after this month’s videos" /> : null}
      <Row icon="settings" title={act} detail={busy ? "Opening" : `In the ${STORE}`} end="forward" onPress={busy ? undefined : onManage} />
    </Section>
  );
}

const styles = StyleSheet.create({
  pack: { flexDirection: "row", alignItems: "center", gap: space.m, borderRadius: radius.l, borderWidth: 3, paddingHorizontal: space.l, paddingVertical: space.m },
  words: { flex: 1, gap: space.xs },
  dot: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, alignItems: "center", justifyContent: "center" },
});
