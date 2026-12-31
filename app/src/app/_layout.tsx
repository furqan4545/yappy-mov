import { Stack, useRouter } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { findLostRecordings } from "@/hooks/useRecorder";
import { addRecording } from "@/lib/library";
import { onNotificationTap, setUpNotifications } from "@/lib/notify";
import { startSync } from "@/lib/sync";
import { watchMac } from "@/lib/watch";
import { useColors } from "@/theme";

// Opening a link or a notification still leaves the recorder underneath.
export const unstable_settings = { anchor: "index" };

void SplashScreen.preventAutoHideAsync();
SplashScreen.setOptions({ fade: true, duration: 220 });

export default function Layout() {
  const c = useColors();
  const router = useRouter();

  useEffect(() => watchMac(), []);
  useEffect(() => {
    void SplashScreen.hideAsync();
    void setUpNotifications();
    startSync();
    void findLostRecordings((r) => addRecording(r.uri, r.seconds, r.levels));
    return onNotificationTap((id) => router.navigate({ pathname: "/video/[id]", params: { id } }));
  }, [router]);

  const sheet = { presentation: "modal", contentStyle: { backgroundColor: c.sheet } } as const;
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: c.stage }}>
      <SafeAreaProvider>
        <StatusBar style="light" />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.stage } }}>
          <Stack.Screen name="index" />
          <Stack.Screen name="video/[id]" options={{ animation: "fade_from_bottom" }} />
          <Stack.Screen name="make/[id]" options={sheet} />
          <Stack.Screen name="videos" options={sheet} />
          <Stack.Screen name="connect" options={sheet} />
          <Stack.Screen name="voice" options={sheet} />
          <Stack.Screen name="broll" options={sheet} />
          <Stack.Screen name="pair" options={sheet} />
          <Stack.Screen name="buy" options={sheet} />
          <Stack.Screen name="settings" options={sheet} />
          <Stack.Screen name="legal" options={sheet} />
          <Stack.Screen name="report" options={sheet} />
        </Stack>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
