import type { Item } from "./library";

/** One number for the whole trip: sending the voice is the first few percent, the studio's own count is the rest. */
export function shownPercent(i: Item): number {
  if (i.phase === "ready") return 100;
  if (i.phase === "sending") return Math.round(i.sent * 4);
  return Math.max(4, Math.min(99, Math.round(i.remote?.percent ?? 4)));
}

export function timeLeft(seconds: number | undefined): string | null {
  if (!seconds || seconds < 20) return null;
  const minutes = Math.round(seconds / 60);
  return minutes <= 1 ? "About a minute left" : `About ${minutes} minutes left`;
}

export const clock = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
