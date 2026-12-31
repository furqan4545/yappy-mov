// Deleting a video for good, here and where it was made. Asked first, because nothing brings it back.
import { useRouter } from "expo-router";
import { Alert } from "react-native";

import { removeItem, type Item } from "@/lib/library";
import { forgetInStudio } from "@/lib/sync";

export function useDelete(): (item: Item) => void {
  const router = useRouter();
  return (item) =>
    Alert.alert("Delete this video?", `The recording and the video are removed from this phone and from ${item.route === "cloud" ? "our studio" : "your computer"}. This can’t be undone.`, [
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
}
