// One place for colour, type, space and motion.
//
// The stage (home, recording, being made) is one deep karaoke-screen blue, in light and dark.
// Everything around it (sheets, lists, settings) is quiet and follows the system.
import { Platform, useColorScheme, type TextStyle } from "react-native";
import { cubicBezier, Easing } from "react-native-reanimated";

export type Mood = "sad" | "calm" | "hopeful" | "happy" | "excited" | "romantic" | "tense" | "angry" | "funny";

/** The colour the words fill with. Every one is at least 4.5:1 on both stage blues. */
export const moodColor: Record<Mood | "none", string> = {
  none: "#FFE14A",
  sad: "#BFE3FF",
  calm: "#9CF5C6",
  hopeful: "#FFD9A0",
  happy: "#FFE14A",
  excited: "#FFF07A",
  romantic: "#FFC9DD",
  tense: "#E3E8FF",
  angry: "#FFC4B3",
  funny: "#D8FF7A",
};

const light = {
  stage: "#1530E0",
  onStage: "#FFFFFF",
  /** 5.6:1 on the stage. */
  onStageSoft: "rgba(255,255,255,0.80)",
  sheet: "#FFFFFF",
  cell: "#EFF1FB",
  cellPressed: "#E2E6F8",
  ink: "#0B1033",
  /** 7.3:1 on the sheet, 6.4:1 on a cell. */
  inkSoft: "#4A5178",
  line: "#D9DDF0",
  blue: "#1530E0",
  onBlue: "#FFFFFF",
  red: "#C4162A",
  skeleton: "#E4E7F6",
};
export type Palette = typeof light;

const dark: Palette = {
  stage: "#0F1E8C",
  onStage: "#FFFFFF",
  onStageSoft: "rgba(255,255,255,0.80)",
  sheet: "#0B1033",
  cell: "#171D4A",
  cellPressed: "#222A60",
  ink: "#FFFFFF",
  /** 9.7:1 on the sheet, 8.2:1 on a cell. */
  inkSoft: "#B7BEE3",
  line: "#262E63",
  blue: "#8FA0FF",
  onBlue: "#0B1033",
  red: "#FF8A8F",
  skeleton: "#1D2454",
};

export const useColors = (): Palette => (useColorScheme() === "dark" ? dark : light);

export const INK = "#0B1033";
export const YELLOW = "#FFE14A";
/** On the stage red says one thing: the microphone is on. */
export const RED = "#FF3B30";

/** The phone's own letters everywhere: San Francisco on iPhone, Roboto on Android. Big words are medium, never heavy.
 * Sizes are Apple's (large title, title 1, title 2) and follow the phone's text size setting. Big ones stop growing at 1.35x so they stay on screen. */
export const type = {
  question: { fontSize: 34, lineHeight: 41, fontWeight: "500", letterSpacing: -0.4, includeFontPadding: false } satisfies TextStyle,
  display: { fontSize: 28, lineHeight: 36, fontWeight: "500", letterSpacing: -0.3, includeFontPadding: false } satisfies TextStyle,
  title: { fontSize: 22, lineHeight: 28, fontWeight: "500", letterSpacing: -0.2 } satisfies TextStyle,
  headline: { fontSize: 17, lineHeight: 22, fontWeight: "600" } satisfies TextStyle,
  body: { fontSize: 17, lineHeight: 24 } satisfies TextStyle,
  small: { fontSize: 15, lineHeight: 20 } satisfies TextStyle,
  tiny: { fontSize: 13, lineHeight: 18 } satisfies TextStyle,
} as const;

export const space = { xs: 4, s: 8, m: 12, l: 16, xl: 24, xxl: 36 } as const;
export const radius = { s: 10, m: 14, l: 20 } as const;
/** The smallest thing a finger should have to hit: 44 on iPhone, 48 on Android. */
export const HIT = Platform.OS === "android" ? 48 : 44;
/** Nothing gets wider than this on tablets and unfolded phones. */
export const MAX_WIDTH = 560;

export const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
export const EASE_IN_OUT = Easing.bezier(0.77, 0, 0.175, 1);
export const EASE_OUT_CSS = cubicBezier(0.23, 1, 0.32, 1);
