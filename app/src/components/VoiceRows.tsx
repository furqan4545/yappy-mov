// Whose voice is heard in the video: the cloned one, or the person's own recording. The same two switches wherever they are shown.
import { SwitchRow } from "@/components/Rows";
import { useStore } from "@/hooks/useStore";
import type { StudioVoice } from "@/lib/protocol";
import { settings } from "@/lib/settings";
import { voicePlan, whyNot } from "@/lib/voice";

/** One of the two is always on: turning one on turns the other one off. Kept for every video after this one. */
export function VoiceRows({ voice }: { voice: StudioVoice }) {
  const plan = voicePlan("own", voice, useStore(settings));
  const cant = plan === "cant";
  const use = (aiVoice: boolean) => settings.set((s) => ({ ...s, aiVoice }));
  return (
    <>
      <SwitchRow
        first
        title="Keep my original voice"
        detail="Your real recording, cleaned up. Mistakes, repeats and everything unimportant are cut out, so only your key points stay."
        value={plan === "off" || cant}
        disabled={cant}
        onChange={(original) => use(!original)}
        testID="original-voice"
      />
      <SwitchRow
        title="Use my cloned voice"
        detail={cant ? whyNot(voice) : "AI says your words again in your own voice, clean like in a studio."}
        value={plan === "on" || plan === "ask"}
        disabled={cant}
        onChange={use}
        testID="cloned-voice"
      />
    </>
  );
}
