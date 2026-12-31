import type { StyleChoice } from "./protocol";
import type { Route } from "./studio";

export interface StyleInfo {
  id: StyleChoice;
  name: string;
  /** For screen readers: what it looks like. */
  about: string;
  still: number;
  film: number;
}

/** The little films were made by the app itself. Every kind shows the real things that are talked about (pages, logos, faces, their own photos), each in
 *  its own look. That is why none of them is called "Real things" any more: it was the explainer under a second name. */
export const STYLES: StyleInfo[] = [
  { id: "auto", name: "Pick for me", about: "The kind that suits your voice", still: require("../../assets/styles/auto.jpg"), film: require("../../assets/styles/auto.mp4") },
  { id: "explainer", name: "Explainer", about: "Drawn people and things next to real pages and your own clips", still: require("../../assets/styles/real.jpg"), film: require("../../assets/styles/real.mp4") },
  { id: "clips", name: "Real clips", about: "Video clips over the whole picture, cut to your words", still: require("../../assets/styles/clips.jpg"), film: require("../../assets/styles/clips.mp4") },
  { id: "cartoon", name: "Cartoon", about: "A drawn character acts it out", still: require("../../assets/styles/cartoon.jpg"), film: require("../../assets/styles/cartoon.mp4") },
  { id: "sketch", name: "Pencil", about: "Pencil drawings that draw themselves", still: require("../../assets/styles/sketch.jpg"), film: require("../../assets/styles/sketch.mp4") },
  { id: "3d", name: "3D", about: "A small lit world with a moving camera", still: require("../../assets/styles/3d.jpg"), film: require("../../assets/styles/3d.mp4") },
];

/** Our studio only makes 3D when its server has a graphics card. */
const CLOUD_3D = process.env.EXPO_PUBLIC_CLOUD_3D === "1";

/** The kinds that whoever makes the video can make. */
export const stylesFor = (route: Route | null): StyleInfo[] => STYLES.filter((s) => s.id !== "3d" || route !== "cloud" || CLOUD_3D);

/** What was chosen for a recording, if whoever makes it can. Recordings from before may still say "real". */
export function chosenStyle(id: StyleChoice, route: Route | null): StyleChoice {
  const now = id === "real" ? "explainer" : id;
  return stylesFor(route).some((s) => s.id === now) ? now : "auto";
}
