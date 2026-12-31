// Telling us that a video should not have been made. It goes to our own server, without a name and without an account, and we get a mail about it right away. Works for every video, also for
// those from somebody's own computer.
import Constants from "expo-constants";

import { jobOf, type Item } from "./library";

const REPORTS = "https://orders.yappy.mov/v1/reports";
/** Word for word as in cloudflare/orders/src/reports.ts. */
export const REASONS = ["Hurtful or hateful", "Sexual", "Violent or dangerous", "Shows a real person falsely", "Something else"];

export async function report(i: Item, reason: string): Promise<void> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 20_000);
  let res: Response;
  try {
    const { version = "", ios } = Constants.expoConfig ?? {};
    const body = { id: jobOf(i), reason, title: i.remote?.title ?? "", style: i.remote?.style ?? i.style, app: `${version} (${ios?.buildNumber ?? ""})` };
    res = await fetch(REPORTS, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: stop.signal });
  } catch {
    throw new Error("It wasn’t sent. Check your connection and try again.");
  } finally {
    clearTimeout(timer);
  }
  if (res.ok) return;
  const { error } = (await res.json().catch(() => ({}))) as { error?: string };
  throw new Error(error ?? "It wasn’t sent. Please try again.");
}
