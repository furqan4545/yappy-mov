// What people do with a finished film: save it to their photos, or share it.
import * as Haptics from "expo-haptics";
import { Asset, requestPermissionsAsync } from "expo-media-library";
import * as Sharing from "expo-sharing";
import type { VideoPlayer } from "expo-video";
import { useState } from "react";
import { AccessibilityInfo, Alert, Linking } from "react-native";

import { filmOf, titleOf, type Item } from "@/lib/library";

export function useFilmOut(item: Item, player: VideoPlayer) {
  const uri = filmOf(item.id).uri;
  const [saved, setSaved] = useState<"no" | "saving" | "yes">("no");
  const save = async () => {
    const p = await requestPermissionsAsync(true);
    if (!p.granted) {
      Alert.alert("Can’t save yet", "Let Yappy.mov add to your photos in Settings.", [
        { text: "Not now", style: "cancel" },
        { text: "Open Settings", onPress: () => void Linking.openSettings() },
      ]);
      return;
    }
    setSaved("saving");
    try {
      await Asset.create(uri);
      setSaved("yes");
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      AccessibilityInfo.announceForAccessibility("Saved to your photos");
    } catch {
      setSaved("no");
      Alert.alert("It wasn’t saved", "Your phone may be out of space.");
    }
  };
  const share = async () => {
    player.pause();
    await Sharing.shareAsync(uri, { mimeType: "video/mp4", UTI: "public.mpeg-4", dialogTitle: titleOf(item) }).catch(() => {});
  };
  return { saved, save, share };
}
