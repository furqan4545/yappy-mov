// Words that fill with colour as something moves forward, like lyrics on a karaoke screen.
// The fill moves with transforms only, line by line.
// It fades in by itself, once it is measured. Never put it inside something with its own `entering`: Android keeps that at the
// height it had before the measuring, zero, and then a screen reader can't find the words.
import { useMemo, useState } from "react";
import { StyleSheet, Text, View, type TextStyle } from "react-native";
import Animated, { FadeIn, FadeOut, useAnimatedReaction, useAnimatedStyle, useReducedMotion, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { type as typeScale } from "@/theme";

interface Line {
  text: string;
  width: number;
  from: number;
  to: number;
}

interface Props {
  text: string;
  /** 0 to 1. */
  progress: SharedValue<number>;
  color: string;
  base?: string;
  style?: TextStyle;
  /** How many lines are on screen at once. The page turns when the fill reaches the end of the last one. */
  lines?: number;
  align?: "left" | "center";
  accessibilityLabel?: string;
}

const MAX_SCALE = 1.35;

export function Lyrics({ text, progress, color, base = "#FFFFFF", style, lines: perPage = 4, align = "center", accessibilityLabel }: Props) {
  const font = { ...typeScale.display, ...style };
  const [measured, setMeasured] = useState<{ text: string; lines: Line[] }>({ text: "", lines: [] });
  const [page, setPage] = useState(0);
  const reduced = useReducedMotion();
  const lines = measured.text === text ? measured.lines : [];
  const pages = useMemo(() => {
    const out: Line[][] = [];
    for (let k = 0; k < lines.length; k += perPage) out.push(lines.slice(k, k + perPage));
    return out;
  }, [lines, perPage]);
  const ends = pages.map((p) => p[p.length - 1]!.to);

  useAnimatedReaction(
    () => {
      const at = progress.get();
      let k = 0;
      while (k < ends.length - 1 && at >= ends[k]!) k++;
      return k;
    },
    (now, before) => {
      if (now !== before) scheduleOnRN(setPage, now);
    },
  );

  return (
    <View style={styles.wrap} accessible accessibilityRole="text" accessibilityLabel={accessibilityLabel ?? text}>
      {/* Never seen: finds out where the lines break at this width and text size. */}
      <Text
        style={[font, styles.measure, { textAlign: align }]}
        maxFontSizeMultiplier={MAX_SCALE}
        aria-hidden
        onTextLayout={(e) => {
          const raw = e.nativeEvent.lines.map((l) => ({ text: l.text.trim(), width: Math.ceil(l.width) + 2 })).filter((l) => l.text);
          const total = raw.reduce((t, l) => t + l.text.length, 0) || 1;
          let at = 0;
          const next = raw.map((l) => {
            const from = at / total;
            at += l.text.length;
            return { ...l, from, to: at / total };
          });
          setMeasured((old) => (old.text === text && old.lines.length === next.length && old.lines.every((l, k) => l.text === next[k]!.text && l.width === next[k]!.width) ? old : { text, lines: next }));
        }}
      >
        {text}
      </Text>
      {pages[Math.min(page, pages.length - 1)] ? (
        <Animated.View
          key={`${text.length}-${page}`}
          entering={reduced ? undefined : FadeIn.duration(220)}
          exiting={reduced ? undefined : FadeOut.duration(140)}
          style={{ alignItems: align === "center" ? "center" : "flex-start" }}
        >
          {pages[Math.min(page, pages.length - 1)]!.map((l, k) => (
            <LyricLine key={k} line={l} progress={progress} color={color} base={base} font={font} />
          ))}
        </Animated.View>
      ) : null}
    </View>
  );
}

function LyricLine({ line, progress, color, base, font }: { line: Line; progress: SharedValue<number>; color: string; base: string; font: TextStyle }) {
  const { from, to, width } = line;
  // The window slides in from the left while the words inside slide the other way, so they stand still.
  const window = useAnimatedStyle(() => ({ transform: [{ translateX: -(1 - share(progress.get(), from, to)) * width }] }));
  const words = useAnimatedStyle(() => ({ transform: [{ translateX: (1 - share(progress.get(), from, to)) * width }] }));
  return (
    <View style={{ width, overflow: "hidden" }}>
      <Text style={[font, { color: base }]} numberOfLines={1} maxFontSizeMultiplier={MAX_SCALE}>
        {line.text}
      </Text>
      <Animated.View style={[StyleSheet.absoluteFill, { overflow: "hidden" }, window]}>
        <Animated.View style={words}>
          <Text style={[font, { color, width }]} numberOfLines={1} maxFontSizeMultiplier={MAX_SCALE}>
            {line.text}
          </Text>
        </Animated.View>
      </Animated.View>
    </View>
  );
}

function share(at: number, from: number, to: number): number {
  "worklet";
  return Math.min(1, Math.max(0, (at - from) / Math.max(0.0001, to - from)));
}

const styles = StyleSheet.create({
  wrap: { width: "100%" },
  measure: { position: "absolute", left: 0, right: 0, opacity: 0 },
});
