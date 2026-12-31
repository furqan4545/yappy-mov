// The story in the largest letters that fit, lit word by word as it is read. What was said is yellow, the word that is being
// said is a little larger and all white, and the rest waits. With very large letters it scrolls along by itself.
import { memo, useEffect, useRef, useState, type ComponentRef } from "react";
import { ScrollView, StyleSheet, View, useWindowDimensions, type TextStyle } from "react-native";
import Animated, { useReducedMotion } from "react-native-reanimated";

import { GAP, LINE, STORY, WORDS, fitWords } from "@/lib/story";
import { EASE_OUT_CSS, YELLOW } from "@/theme";

/** 4.6:1 on the stage, so that it can be read ahead. */
const WAITING = "rgba(255,255,255,0.68)";
/** Whoever scrolls by hand is left alone for a moment. */
const HANDS_OFF = 2500;

interface Props {
  /** Nobody has begun: all of it is white. */
  reading: boolean;
  /** The word that is being said. As many as there are when all of them are. */
  now: number;
}

export function StoryWords({ reading, now }: Props) {
  const { fontScale } = useWindowDimensions();
  const reduced = useReducedMotion();
  const [room, setRoom] = useState<{ width: number; height: number } | null>(null);
  const [tall, setTall] = useState(0);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const tops = useRef<number[]>([]);
  const touched = useRef(0);
  // The phone's own text size sets how small they may get, and past that the story scrolls.
  const size = room ? fitWords(WORDS, room.width, room.height, Math.round(24 * Math.min(2.4, Math.max(1, fontScale))), 72) : 0;
  const line = Math.round(size * LINE);
  const scrolls = !!room && tall > room.height + 1;

  useEffect(() => {
    if (!scrolls || Date.now() - touched.current < HANDS_OFF) return;
    // The line that is being read is the second one from the top.
    const top = reading ? (tops.current[Math.min(now, WORDS.length - 1)] ?? 0) - line : 0;
    scroll.current?.scrollTo({ y: Math.max(0, top), animated: !reduced });
  }, [now, reading, scrolls, line, reduced]);

  return (
    <ScrollView
      ref={scroll}
      style={styles.room}
      contentContainerStyle={styles.middle}
      scrollEnabled={scrolls}
      showsVerticalScrollIndicator={false}
      onLayout={(e) => setRoom({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
      onContentSizeChange={(_, height) => setTall(height)}
      onScrollBeginDrag={() => (touched.current = Date.now())}
    >
      {/* One piece of text for a screen reader, not 41. */}
      <View style={styles.words} accessible accessibilityRole="text" accessibilityLabel={STORY}>
        {size
          ? WORDS.map((word, k) => (
              <Word
                key={k}
                word={word}
                size={size}
                look={!reading ? "still" : k < now ? "said" : k === now ? "now" : "next"}
                reduced={reduced}
                onTop={(y) => (tops.current[k] = y)}
              />
            ))
          : null}
      </View>
    </ScrollView>
  );
}

type Look = "still" | "said" | "now" | "next";
const colors: Record<Look, string> = { still: "#FFFFFF", said: YELLOW, now: "#FFFFFF", next: WAITING };

const Word = memo(
  function Word({ word, size, look, reduced, onTop }: { word: string; size: number; look: Look; reduced: boolean; onTop: (y: number) => void }) {
    return (
      <Animated.Text
        allowFontScaling={false}
        onLayout={(e) => onTop(e.nativeEvent.layout.y)}
        style={[
          { fontSize: size, lineHeight: Math.round(size * LINE), marginRight: Math.round(size * GAP), fontWeight: "500", letterSpacing: -0.012 * size, includeFontPadding: false },
          { color: colors[look], transform: [{ scale: look === "now" && !reduced ? 1.1 : 1 }] },
          turns,
        ]}
      >
        {word}
      </Animated.Text>
    );
  },
  (a, b) => a.look === b.look && a.size === b.size && a.reduced === b.reduced,
);
/** A CSS transition: fast readers never wait for the word before. */
const turns = { transitionProperty: ["color", "transform"], transitionDuration: "140ms", transitionTimingFunction: EASE_OUT_CSS } as unknown as TextStyle;

const styles = StyleSheet.create({
  room: { flex: 1, width: "100%" },
  middle: { flexGrow: 1, justifyContent: "center" },
  words: { flexDirection: "row", flexWrap: "wrap" },
});
