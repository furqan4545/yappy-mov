// One question on the blue stage: big words, a line under them, something in the middle and one button at the bottom.
import type { ReactNode } from "react";
import { ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";

import { MAX_WIDTH, space, type as t, useColors } from "@/theme";

export function StagePage({ art, title, text, children, footer }: { art?: ReactNode; title: string; text?: string; children?: ReactNode; footer?: ReactNode }) {
  const c = useColors();
  const { width, height, fontScale } = useWindowDimensions();
  const wide = width > height;
  /** With very large text or on a very low screen, a button that stays put would cover everything else. */
  const footInside = fontScale > 1.6 || height < 480;
  return (
    <View style={styles.page}>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.middle} showsVerticalScrollIndicator={false} alwaysBounceVertical={false}>
        {art && !footInside ? <View style={styles.art}>{art}</View> : null}
        <Text style={[wide || height < 620 ? t.display : t.question, styles.text, { color: c.onStage }]} accessibilityRole="header" maxFontSizeMultiplier={1.35}>
          {title}
        </Text>
        {text ? <Text style={[t.body, styles.text, { color: c.onStageSoft }]}>{text}</Text> : null}
        {children ? <View style={styles.child}>{children}</View> : null}
        {footer && footInside ? <View style={styles.foot}>{footer}</View> : null}
      </ScrollView>
      {footer && !footInside ? <View style={styles.foot}>{footer}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, width: "100%", alignItems: "center" },
  scroll: { flex: 1, width: "100%", maxWidth: MAX_WIDTH },
  middle: { flexGrow: 1, justifyContent: "center", gap: space.m },
  text: { textAlign: "center" },
  art: { alignItems: "center", marginBottom: space.s },
  child: { marginTop: space.m },
  foot: { width: "100%", maxWidth: MAX_WIDTH, marginTop: space.l },
});
