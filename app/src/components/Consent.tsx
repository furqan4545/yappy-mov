// Says plainly where a recording goes, before anything is sent. Used everywhere somebody chooses who makes the video.
import { Text, View } from "react-native";

import { LegalLinks } from "./LegalLinks";

import type { Route } from "@/lib/studio";
import { space, type as t, useColors } from "@/theme";

export function Consent({ route, action }: { route: Route; action: string }) {
  const c = useColors();
  return (
    <View style={{ marginTop: space.xl }}>
      <Text style={[t.headline, { color: c.ink }]} accessibilityRole="header">
        Where your voice goes
      </Text>
      <Text style={[t.body, { color: c.ink, marginTop: space.xs }]}>
        {route === "own"
          ? "The recording goes to your computer. Away from your Wi-Fi it travels through a company called Cloudflare. The words you said, pictures of the scenes and photos you add go to Claude, made by Anthropic, under your own Claude account. If you chose another model on your computer, they go there instead: to ChatGPT, made by OpenAI, or to DeepSeek, a company in China. To show real things, your computer looks up the names and pages you mention on the web."
          : "The recording and any photos go to our server. The words you said, pictures of the scenes and photos you add go through a company called OpenRouter to the AI that makes the video, without your name. To show real things, our server looks up the names and pages you mention on the web. We delete the recording as soon as the video is finished, or after 7 days if it isn’t, and the video after 7 days."}
      </Text>
      <Text style={[t.body, { color: c.ink, marginTop: space.m }]}>Nothing sexual, hateful or cruel. What you say and every photo you add is checked before a video is made.</Text>
      <Text style={[t.small, { color: c.inkSoft, marginTop: space.m }]}>By {action}, you agree to this.</Text>
      <LegalLinks />
    </View>
  );
}
