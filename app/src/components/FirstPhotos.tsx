// After the story: up to three pictures or clips of their own, for the sentence "They turn into pictures". Clearly not needed.
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { File } from "expo-file-system";
import { useState } from "react";
import { ActivityIndicator, Alert, StyleSheet, View, useWindowDimensions } from "react-native";

import { fileOf, patchItem, type Item, type OwnFile } from "@/lib/library";
import { photosAsked } from "@/lib/first";
import { radius, space } from "@/theme";
import { Icon } from "./Icon";
import { Button, Press } from "./Press";
import { StagePage } from "./StagePage";

const MOST = 3;

/** `ready`: a Mac is connected, so the next tap really makes the video. */
export function FirstPhotos({ item, ready }: { item: Item; ready: boolean }) {
  const low = useWindowDimensions().height < 480;
  const [adding, setAdding] = useState(false);

  const add = async () => {
    setAdding(true);
    try {
      const r = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images", "videos"],
        allowsMultipleSelection: true,
        selectionLimit: MOST - item.own.length,
        orderedSelection: true,
        quality: 0.9,
        // Small enough to be on the Mac in a moment: nobody should wait for a long clip before their first film.
        videoExportPreset: ImagePicker.VideoExportPreset.H264_1280x720,
      });
      if (!r.canceled) await keep(item, r.assets.slice(0, MOST - item.own.length));
    } catch {
      Alert.alert("That couldn’t be added", "One of them may still be in the cloud. Check your connection, or pick another one.");
    } finally {
      setAdding(false);
    }
  };

  return (
    <StagePage
      title="Add your own photos"
      text="Up to 3, if you like. They appear in your video."
      footer={<Button title={ready ? "Make my video" : "Next"} kind="stage" busy={adding} onPress={photosAsked} testID="go-on" />}
    >
      <View style={styles.row}>
        {Array.from({ length: MOST }, (_, k) => {
          const own = item.own[k];
          const label = own ? `Remove this ${own.kind === "image" ? "photo" : "video"}` : "Add photos";
          return (
            <Press key={own?.name ?? k} label={label} disabled={adding} onPress={() => (own ? remove(item, own) : void add())} style={[styles.slot, low && styles.small]} testID={`photo-${k}`}>
              {own?.kind === "image" ? <Image source={{ uri: fileOf(item.id, own.name).uri }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
              {own ? (
                <>
                  {own.kind === "video" ? <Icon name="play" size={26} color="#FFFFFF" /> : null}
                  <View style={styles.remove}>
                    <Icon name="close" size={12} color="#FFFFFF" />
                  </View>
                </>
              ) : adding && k === item.own.length ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Icon name="add" size={26} color="#FFFFFF" />
              )}
            </Press>
          );
        })}
      </View>
    </StagePage>
  );
}

const remove = (item: Item, own: OwnFile) => patchItem(item.id, (i) => ({ own: i.own.filter((o) => o.name !== own.name) }));

async function keep(item: Item, assets: ImagePicker.ImagePickerAsset[]): Promise<void> {
  const taken = new Set(item.own.map((o) => o.name));
  const next: OwnFile[] = [];
  let n = 1;
  for (const a of assets) {
    const kind = a.type === "video" ? "video" : "image";
    const ext = (/\.([a-z0-9]{2,4})$/i.exec(a.uri)?.[1] ?? "").toLowerCase();
    const good = kind === "video" ? (["mp4", "mov", "m4v"].includes(ext) ? ext : "mp4") : ["jpg", "jpeg", "png", "webp", "heic"].includes(ext) ? ext : "jpg";
    while ([...taken].some((x) => x.startsWith(`own-${n}.`))) n++;
    const name = `own-${n}.${good}`;
    taken.add(name);
    await new File(a.uri).copy(fileOf(item.id, name), { overwrite: true });
    next.push({ name, kind });
  }
  patchItem(item.id, (i) => ({ own: [...i.own, ...next] }));
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", justifyContent: "center", gap: space.m },
  slot: { width: 96, height: 144, borderRadius: radius.m, overflow: "hidden", alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.16)" },
  small: { width: 72, height: 96 },
  remove: { position: "absolute", right: 6, top: 6, width: 24, height: 24, borderRadius: 12, backgroundColor: "rgba(0,0,0,0.6)", alignItems: "center", justifyContent: "center" },
});
