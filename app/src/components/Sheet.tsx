// The frame every sheet shares: a title, a way out at the same place, room to scroll, and one button at the bottom.
import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useState, type ReactNode } from "react";
import { Platform, ScrollView, StyleSheet, Text, View, useColorScheme, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { MAX_WIDTH, space, type as t, useColors } from "@/theme";
import { RoundButton } from "./Press";

export function Sheet({ title, children, footer, onClose, scroll = true }: { title: string; children: ReactNode; footer?: ReactNode; onClose?: () => void; scroll?: boolean }) {
  const c = useColors();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const scheme = useColorScheme();
  const { height, fontScale } = useWindowDimensions();
  /** With very large text or on a very low screen, buttons that stay put would cover everything else. */
  const footInside = fontScale > 1.6 || height < 480;
  const close = onClose ?? (() => (router.canGoBack() ? router.back() : router.replace("/")));
  // A thin line under the title only while something is scrolled beneath it.
  const [under, setUnder] = useState(false);
  // An iPhone sheet starts below the status bar by itself; on Android it fills the screen.
  const top = Platform.OS === "ios" ? space.l : insets.top + space.s;
  return (
    <View style={{ flex: 1, backgroundColor: c.sheet, paddingLeft: insets.left, paddingRight: insets.right }}>
      <StatusBar style={Platform.OS === "ios" ? "light" : scheme === "dark" ? "light" : "dark"} />
      <View style={[styles.head, { paddingTop: top, borderBottomColor: under ? c.line : "transparent" }]}>
        <View style={[scroll && styles.column, styles.headRow]}>
          <Text style={[t.title, { color: c.ink, flex: 1 }]} accessibilityRole="header" maxFontSizeMultiplier={1.35}>
            {title}
          </Text>
          <RoundButton icon="close" label="Close" onPress={close} />
        </View>
      </View>
      {scroll ? (
        <ScrollView
          onScroll={(e) => setUnder(e.nativeEvent.contentOffset.y > 4)}
          scrollEventThrottle={32}
          contentContainerStyle={[styles.body, { paddingBottom: footer && !footInside ? space.l : insets.bottom + space.xl }]}
          keyboardShouldPersistTaps="handled"
          // What is being typed is never behind the keyboard.
          automaticallyAdjustKeyboardInsets
        >
          <View style={styles.column}>
            {children}
            {footer && footInside ? <View style={{ marginTop: space.xl }}>{footer}</View> : null}
          </View>
        </ScrollView>
      ) : (
        <View style={[styles.body, { flex: 1 }]}>{children}</View>
      )}
      {footer && !(scroll && footInside) ? <View style={[styles.foot, { paddingBottom: Math.max(insets.bottom, space.l), borderTopColor: c.line }]}><View style={styles.column}>{footer}</View></View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  headRow: { flexDirection: "row", alignItems: "center", gap: space.m },
  head: { paddingHorizontal: space.l + space.xs, paddingBottom: space.m, borderBottomWidth: StyleSheet.hairlineWidth },
  body: { paddingHorizontal: space.l + space.xs, paddingTop: space.s },
  column: { width: "100%", maxWidth: MAX_WIDTH, alignSelf: "center" },
  foot: { paddingHorizontal: space.l + space.xs, paddingTop: space.m, borderTopWidth: StyleSheet.hairlineWidth },
});
