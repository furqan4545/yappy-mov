import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";

import { brollPlan } from "@/lib/broll";
import type { Item } from "@/lib/library";
import { askToNotify } from "@/lib/notify";
import { settings } from "@/lib/settings";
import { chosenStyle } from "@/lib/styles";
import type { Route } from "@/lib/studio";
import { makeIt } from "@/lib/sync";
import { voicePlan } from "@/lib/voice";

/** Sends a recording off to be made, and goes to the screen that shows how it is doing. */
export function useSend(): (item: Item, route: Route) => void {
  const router = useRouter();
  return (item, route) => {
    const plan = voicePlan(route);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    makeIt(item.id, chosenStyle(item.style, route), route, plan === "hidden" ? undefined : plan === "on", brollPlan(route) === "on", undefined, route === "own" && settings.get().short ? settings.get().most : undefined);
    void askToNotify(route);
    router.dismissTo("/");
    router.push({ pathname: "/video/[id]", params: { id: item.id } });
  };
}
