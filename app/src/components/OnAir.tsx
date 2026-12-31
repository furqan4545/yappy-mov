// Shows that the microphone is on, and is only there while it really is: a red ring around Yappy's button, and a red light next to the time. The ring grows
// with the voice, so people see that they are heard. Nothing of it moves by itself.
import { useEffect } from "react";
import { View } from "react-native";
import Animated, { useAnimatedStyle, useDerivedValue, useReducedMotion, useSharedValue, withSpring, withTiming, type SharedValue } from "react-native-reanimated";

import { EASE_OUT, RED } from "@/theme";

/** How wide the ring is while nobody says anything, and how much the loudest voice adds, as parts of the button. */
const QUIET = 0.045;
const LOUD = 0.1;

export interface Mic {
  on: boolean;
  /** 0 to 1, follows the voice. */
  level: SharedValue<number>;
}

/** Lies behind the round button, which is `size` wide in the middle of a box that is `width` wide, and comes out from under it. */
export function RedRing({ width, size, on, level }: Mic & { width: number; size: number }) {
  const reduced = useReducedMotion();
  const quiet = Math.max(7, size * QUIET);
  const full = size + 2 * quiet;
  /** 0: all of it is under the button. */
  const out = useSharedValue(0);
  useEffect(() => {
    // Off as fast as the mouth shuts.
    out.set(withTiming(on ? 1 : 0, { duration: on ? 240 : 90, easing: EASE_OUT }));
  }, [on, out]);
  // Softer than the mouth: it swells with each word and sinks back. With less motion it stands still. The voice gives it a new aim with every picture, so the
  // spring has a fixed strength and not a fixed time.
  const voice = useDerivedValue(() => (reduced ? 0 : withSpring(level.get(), { stiffness: 400, damping: 40, mass: 1 })));
  const look = useAnimatedStyle(() => ({ transform: [{ scale: (size - 2 + out.get() * (2 + 2 * quiet + 2 * LOUD * size * voice.get())) / full }] }));
  return <Animated.View style={[{ position: "absolute", left: (width - full) / 2, top: -quiet, width: full, height: full, borderRadius: full / 2, backgroundColor: RED }, look]} />;
}

/** Stands to the left of what it is put into, and takes no room there. The white rim keeps the red apart from the blue. */
export function RedLight({ size, height }: { size: number; height: number }) {
  return <View style={{ position: "absolute", right: "100%", marginRight: size * 0.6, top: (height - size) / 2, width: size, height: size, borderRadius: size / 2, borderWidth: Math.max(2, size * 0.1), borderColor: "#FFFFFF", backgroundColor: RED }} />;
}
