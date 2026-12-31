// The open line to the person's own Mac (cloudflare/link). While the app is in front, every new step of a video comes over it the moment the Mac says it, wherever
// the phone is, and it says at once whether the Mac is there. When the line is down the Mac is asked directly, as before.
import { computer, linkBase, linkKey, unseal } from "./connect";
import { inFront } from "./front";
import { online, macGone, way } from "./online";
import type { RemoteVideo } from "./protocol";
import { createStore } from "./store";

/** here: the line is open and the Mac is at the other end. gone: the line is open and the Mac isn't there. null: there is no line, or this Mac doesn't know it. */
export const macOnLine = createStore<"here" | "gone" | null>(null);

/** The newest step of each video that came over the line. */
const newest = new Map<string, RemoteVideo>();
const listeners = new Set<(v: RemoteVideo) => void>();
export const newestOf = (job: string): RemoteVideo | undefined => newest.get(job);
export function onStep(heard: (v: RemoteVideo) => void): () => void {
  listeners.add(heard);
  return () => void listeners.delete(heard);
}

const PING_MS = 20_000;
/** Nothing at all for this long, although something was asked: the line is dead without knowing it. */
const SILENT_MS = 30_000;
const LONGEST_MS = 20_000;

let line: { ws: WebSocket; token: string; heard: number; asked: number } | null = null;
let wait = 1000;
let again: ReturnType<typeof setTimeout> | undefined;

type News = { t: "mac"; here: boolean; since: number } | { t: "video"; id: string; rev: number; box: string };

function close(): void {
  clearTimeout(again);
  again = undefined;
  const old = line;
  line = null;
  if (old) {
    old.ws.onopen = old.ws.onmessage = old.ws.onclose = old.ws.onerror = null;
    try {
      old.ws.close();
    } catch {}
  }
  macOnLine.set(null);
  macGone.set(null);
}

function open(): void {
  const c = computer.get();
  if (!c || !inFront.get() || !online.get()) return close();
  if (line?.token === c.token) return;
  close();
  // React Native's own WebSocket sends headers along. The types are those of a browser, which can't.
  const ws = new (WebSocket as unknown as new (url: string, protocols: undefined, o: { headers: Record<string, string> }) => WebSocket)(`${linkBase(c.token).replace(/^http/, "ws")}/live`, undefined, { headers: { "x-yappy-link": linkKey(c.token) } });
  const me = { ws, token: c.token, heard: Date.now(), asked: 0 };
  line = me;
  ws.onopen = () => {
    me.heard = Date.now();
    wait = 1000;
  };
  ws.onmessage = (e: { data?: unknown }) => {
    me.heard = Date.now();
    if (typeof e.data !== "string" || e.data === "pong") return;
    void got(me.token, JSON.parse(e.data) as News).catch(() => {});
  };
  const lost = () => {
    if (line !== me) return;
    close();
    again = setTimeout(open, wait);
    wait = Math.min(wait * 2, LONGEST_MS);
  };
  ws.onclose = lost;
  ws.onerror = lost;
}

async function got(token: string, m: News): Promise<void> {
  if (m.t === "mac") {
    macGone.set(m.here ? null : m.since);
    macOnLine.set(m.here ? "here" : "gone");
    return;
  }
  if (m.t !== "video" || (newest.get(m.id)?.rev ?? -1) >= m.rev) return;
  const v = JSON.parse(await unseal(token, m.box)) as RemoteVideo;
  // Opening them takes a moment, and they can overtake each other.
  if (v.id !== m.id || (newest.get(m.id)?.rev ?? -1) >= v.rev || computer.get()?.token !== token) return;
  newest.set(v.id, v);
  for (const heard of [...listeners]) heard(v);
}

let started = false;
export function startLink(): void {
  if (started) return;
  started = true;
  open();
  // In another network the old line is dead, and it can take minutes until anybody notices.
  const anew = () => {
    wait = 1000;
    close();
    open();
  };
  way.subscribe(anew);
  online.subscribe(anew);
  // iOS cuts it when the app is left.
  inFront.subscribe(anew);
  let of = computer.get()?.token;
  computer.subscribe(() => {
    if (computer.get()?.token === of) return;
    of = computer.get()?.token;
    newest.clear();
    anew();
  });
  setInterval(() => {
    if (!line) return;
    const now = Date.now();
    if (now - Math.max(line.heard, line.asked - PING_MS) > SILENT_MS + PING_MS) return anew();
    if (line.ws.readyState === 1 && now - line.asked >= PING_MS) {
      line.asked = now;
      line.ws.send("ping");
    }
  }, 5000);
}

