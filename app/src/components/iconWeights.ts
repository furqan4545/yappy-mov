// iOS: SF Symbols take the weight natively, so no Material Symbols fonts are bundled.
// Android loads the fonts in iconWeights.android.ts.
import type regular from "expo-symbols/androidWeights/regular";

type AndroidSymbolWeight = typeof regular;

export const androidRegular: AndroidSymbolWeight | undefined = undefined;
export const androidMedium: AndroidSymbolWeight | undefined = undefined;
