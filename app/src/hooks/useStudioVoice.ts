import { useEffect } from "react";

import { useStore } from "@/hooks/useStore";
import { computer } from "@/lib/connect";
import type { StudioVoice } from "@/lib/protocol";
import { known, oldStudio, refreshVoice, theVoice } from "@/lib/voice";

/** The voice on the connected computer. Asked again when a screen opens, and every few seconds while a copy is being made. */
export function useStudioVoice(): { voice: StudioVoice | null; old: boolean } {
  const k = useStore(known);
  const c = useStore(computer);
  const token = c?.token;
  const voice = theVoice(c, k);
  const making = voice?.state === "making";
  useEffect(() => {
    if (!token) return;
    void refreshVoice();
    if (!making) return;
    const again = setInterval(() => void refreshVoice(), 5000);
    return () => clearInterval(again);
  }, [token, making]);
  return { voice, old: oldStudio(c, k) };
}
