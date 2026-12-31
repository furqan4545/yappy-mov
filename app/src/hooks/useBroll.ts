import { useEffect } from "react";

import { useStore } from "@/hooks/useStore";
import { knownBroll, refreshBroll, theFolder } from "@/lib/broll";
import { computer } from "@/lib/connect";
import type { BrollFolder } from "@/lib/protocol";

/**
 * The B-roll folder on the connected computer. `live`: asked every few seconds, so files that are put in show up while somebody looks.
 * Less often while the computer can't be reached: every try looks for it everywhere.
 */
export function useBroll(live = false): BrollFolder | null {
  const k = useStore(knownBroll);
  const c = useStore(computer);
  const token = c?.token;
  useEffect(() => {
    if (!token) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let left = false;
    const ask = async () => {
      const there = await refreshBroll();
      if (live && !left) timer = setTimeout(() => void ask(), there ? 4000 : 20_000);
    };
    void ask();
    return () => {
      left = true;
      clearTimeout(timer);
    };
  }, [token, live]);
  return theFolder(c, k);
}
