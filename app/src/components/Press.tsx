// Everything you can press. It answers the moment the finger lands, not when it lifts.
import type { ReactNode } from "react";
import { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type AccessibilityState, type StyleProp, type ViewStyle } from "react-native";
import Animated, { useReducedMotion } from "react-native-reanimated";

import { EASE_OUT_CSS, HIT, INK, radius, space, type as t, useColors } from "@/theme";
import { Icon, type IconName } from "./Icon";

interface PressProps {
  children: ReactNode;
  onPress: () => void;
  label: string;
  hint?: string;
  role?: "button" | "link" | "radio" | "tab";
  state?: AccessibilityState;
  disabled?: boolean;
  scale?: number;
  /** Background while the finger is down. */
  pressedColor?: string;
  style?: StyleProp<ViewStyle>;
  hitSlop?: number;
  testID?: string;
}

export function Press({ children, onPress, label, hint, role = "button", state, disabled, scale = 0.97, pressedColor, style, hitSlop, testID }: PressProps) {
  const [down, setDown] = useState(false);
  const reduced = useReducedMotion();
  return (
    <Pressable
      onPress={onPress}
      onPressIn={() => setDown(true)}
      onPressOut={() => setDown(false)}
      disabled={disabled}
      hitSlop={hitSlop}
      pressRetentionOffset={20}
      accessibilityRole={role}
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled, ...state }}
      testID={testID}
    >
      <Animated.View style={[style, pressStyle(down, reduced, scale), pressedColor ? { backgroundColor: down ? pressedColor : "transparent" } : null]}>{children}</Animated.View>
    </Pressable>
  );
}

/** A CSS transition: it starts from wherever the last one had got to, so quick taps never jump. */
const pressStyle = (down: boolean, reduced: boolean, scale: number) =>
  ({
    ...(reduced ? { opacity: down ? 0.7 : 1, transitionProperty: "opacity" } : { transform: [{ scale: down ? scale : 1 }], transitionProperty: "transform" }),
    transitionDuration: "120ms",
    transitionTimingFunction: EASE_OUT_CSS,
  }) as unknown as ViewStyle;

type Kind = "main" | "quiet" | "stage" | "stageQuiet" | "danger";

/** One main button on a screen; everything else is quiet. */
export function Button({ title, onPress, kind = "main", icon, busy, disabled, hint, testID }: { title: string; onPress: () => void; kind?: Kind; icon?: IconName; busy?: boolean; disabled?: boolean; hint?: string; testID?: string }) {
  const c = useColors();
  const look = {
    main: { bg: c.blue, fg: c.onBlue },
    quiet: { bg: c.cell, fg: c.ink },
    stage: { bg: "#FFFFFF", fg: INK },
    stageQuiet: { bg: "rgba(255,255,255,0.16)", fg: "#FFFFFF" },
    danger: { bg: c.cell, fg: c.red },
  }[kind];
  return (
    <Press onPress={onPress} label={title} hint={hint} disabled={disabled || busy} state={{ busy }} testID={testID} style={[styles.button, { backgroundColor: look.bg, opacity: disabled ? 0.45 : 1 }]}>
      {/* The words stay in place while it is busy, so the button doesn't change size. */}
      <View style={[styles.buttonRow, busy && { opacity: 0 }]}>
        {icon ? <Icon name={icon} size={20} color={look.fg} /> : null}
        <Text style={[t.headline, { color: look.fg, textAlign: "center", flexShrink: 1 }]}>{title}</Text>
      </View>
      {busy ? <ActivityIndicator color={look.fg} style={StyleSheet.absoluteFill} /> : null}
    </Press>
  );
}

export function RoundButton({ icon, onPress, label, on = "sheet", size = HIT }: { icon: IconName; onPress: () => void; label: string; on?: "sheet" | "cell" | "stage" | "film"; size?: number }) {
  const c = useColors();
  const bg = on === "sheet" ? c.cell : on === "cell" ? c.blue : on === "stage" ? "rgba(255,255,255,0.16)" : "rgba(0,0,0,0.5)";
  return (
    <Press onPress={onPress} label={label} hitSlop={6} scale={0.92} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: "center", justifyContent: "center" }}>
      <Icon name={icon} size={19} color={on === "sheet" ? c.ink : on === "cell" ? c.onBlue : "#FFFFFF"} />
    </Press>
  );
}

const styles = StyleSheet.create({
  button: { minHeight: 54, borderRadius: radius.m, paddingHorizontal: space.xl, paddingVertical: space.m, alignItems: "center", justifyContent: "center" },
  buttonRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.s },
});
