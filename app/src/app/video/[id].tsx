// One video, from being sent to being watched. The same screen the whole way, so it is easy to come back to.
import { Redirect, useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";

import { Film } from "@/components/Film";
import { FirstFilm } from "@/components/FirstFilm";
import { Making } from "@/components/Making";
import { useStore } from "@/hooks/useStore";
import { inFront, showing, type Showing } from "@/lib/front";
import { library } from "@/lib/library";
import { watching } from "@/lib/notify";

const SHEETS = new Set(["make/[id]", "videos", "connect", "voice", "broll", "pair", "buy", "settings", "legal", "report"]);

export default function VideoScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const navigation = useNavigation();
  useEffect(() => {
    // "Your video is ready" can be tapped while a sheet is open. A film inside a sheet has its buttons cut off, so the sheets go first.
    if (!navigation.getState()?.routes.some((r) => SHEETS.has(r.name))) return;
    router.dismissTo("/");
    router.push({ pathname: "/video/[id]", params: { id } });
  }, [id, navigation, router]);
  // Whoever is looking at it needs no notification about it.
  useFocusEffect(useCallback(() => watching(id), [id]));
  const item = useStore(library).find((i) => i.id === id);
  // Done while the phone was put away: the film waits until somebody is there to see it.
  const [film, setFilm] = useState<Showing | null>(null);
  const now = showing(film, item, useStore(inFront));
  if (now !== film) setFilm(now);
  if (!item) return <Redirect href="/" />;
  // The first one, the first time, gets the whole screen.
  if (now) return item.first && now.fresh ? <FirstFilm key={now.job} item={item} /> : <Film key={now.job} item={item} />;
  if (item.phase === "draft") return <Redirect href={{ pathname: "/make/[id]", params: { id: item.id } }} />;
  return <Making item={item} />;
}
