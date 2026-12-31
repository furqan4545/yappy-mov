// Carries every video from this phone to the studio and back. It never gives up on its own: when the studio can't be
// reached the recording stays safe here, the reason is shown, and it goes on by itself as soon as it can.
import { randomUUID } from "expo-crypto";
import { AppState } from "react-native";

import * as keepGoing from "../../modules/keep-going";
import { mayUse } from "./broll";
import { noCreditsLeft, refreshCredits, session } from "./cloud";
import { computer, lostComputer } from "./connect";
import { gate, known } from "./gate";
import { VOICE, copyItem, fileOf, filmOf, getItem, itemOfJob, jobOf, library, patchItem, posterOf, type Item } from "./library";
import { readJson, writeJson } from "./files";
import { endLive, forgetNews, noteFor, showLive, tellNoCredits, tellReady, tellTrouble } from "./notify";
import { StudioError, type RemoteVideo, type StyleChoice } from "./protocol";
import { macOnLine, onStep, startLink } from "./link";
import { macGone, online, way } from "./online";
import { createStore } from "./store";
import { baseOf, createVideo, deleteVideo, fetchFile, fromOutside, getVideo, nextStep, retryVideo, sayAsleep, sayHello, sendFile, startVideo, waitAddress, type Route, type Trip } from "./studio";
import { tellAgreed } from "./voice";

/** What is under way. `trip`: a file that is on its way right now, there or back. It isn't started over without a reason. */
const active = new Map<string, { stop: AbortController; trip?: Trip }>();
const again = new Map<string, ReturnType<typeof setTimeout>>();
/** How often a video couldn't get on, and since when nothing at all has got through. */
const tries = new Map<string, { n: number; since: number }>();

/** Starts or picks up the work on one video. Safe to call as often as you like. */
export function carry(id: string): void {
  if (active.has(id)) return;
  clearTimeout(again.get(id));
  again.delete(id);
  const i = getItem(id);
  if (!i || (i.phase !== "sending" && i.phase !== "making")) return;
  const stop = new AbortController();
  active.set(id, { stop });
  void work(id, stop.signal)
    .then(() => tries.delete(id))
    .catch((e: unknown) => {
      const w = active.get(id)?.stop === stop ? active.get(id) : undefined;
      const moved = !!w?.trip?.moved;
      if (w) w.trip = undefined;
      trouble(id, e, stop.signal.aborted, moved);
    })
    .finally(() => {
      if (active.get(id)?.stop === stop) active.delete(id);
      const left = getItem(id);
      // Something new was asked for while this was finishing.
      if (left && !again.has(id) && !left.problem && (left.phase === "sending" || left.phase === "making") && !stop.signal.aborted) setTimeout(() => carry(id), 300);
    });
}

/** Drops what is under way for a video and picks it up again. */
function carryAgain(id: string): void {
  active.get(id)?.stop.abort();
  active.delete(id);
  carry(id);
}

/** Which file the work behind `signal` is waiting for. Called with nothing when that is through. */
const onTrip = (id: string, signal: AbortSignal) => (trip?: Trip) => {
  const w = active.get(id);
  if (w?.stop.signal === signal) w.trip = trip;
};

/** A file that the app carries itself stops when the app is put to sleep. So when nothing keeps it awake any longer, iOS gets it, while there is a moment left. */
function handOver(): void {
  if (AppState.currentState === "active") return;
  const mine = [...active].filter(([, w]) => w.trip?.byApp);
  if (mine.length) keepGoing.linger();
  for (const [id] of mine) carryAgain(id);
}

/** Nothing more to see of this one outside the app. */
const over = endLive;

export function carryAll(): void {
  for (const i of library.get()) if (i.phase === "sending" || i.phase === "making") carry(i.id);
  void forgetTheRest();
}

let started = false;
/** When the app was left. */
let left = 0;
export function startSync(): void {
  if (started) return;
  started = true;
  keepGoing.onAnswer((a) => void heard(a));
  startLink();
  onStep(stepped);
  // The Mac is back: what waited for it goes at once.
  macOnLine.subscribe(() => {
    if (macOnLine.get() !== "here") return;
    lostComputer();
    tries.clear();
    carryAll();
  });
  sayHello();
  carryAll();
  AppState.addEventListener("change", (s) => {
    // Half a minute more is often enough to get a recording there that is still on its way, or for the studio to hear that one was stopped.
    if (s === "background") {
      // Also so that the Mac hears that the app was closed, and doesn't take the phone for lost.
      keepGoing.linger();
      sayAsleep();
      handOver();
    }
    if (s !== "active") left ||= Date.now();
    else {
      tries.clear();
      lost.clear();
      sayHello();
      // What went wrong while the app was away says nothing about now.
      for (const i of library.get()) if (i.problem && i.cut && (i.phase === "sending" || i.phase === "making")) patchItem(i.id, { problem: undefined, cut: undefined });
      // iOS only lets the progress into the notch while the app is in front. When the app is opened, the
      // work begins a moment before it is in front, so it is asked for here.
      for (const i of library.get()) if (i.phase === "sending" || i.phase === "making") showLive(i.id);
      // Calls that were open before the app slept have ended without a word, and iOS takes its time with a film it was given meanwhile.
      const long = left > 0 && Date.now() - left > away.ms;
      left = 0;
      if (long) {
        nets.clear();
        for (const [id, w] of [...active]) if (!w.trip?.moved) carryAgain(id);
      }
      carryAll();
      // A payment that took its time, or a parent who said yes meanwhile.
      // Or a new month has begun, and with it the next videos.
      const me = session.get();
      if (me && (!me.credits || (me.monthly && me.monthly.ends < Date.now()))) void refreshCredits().catch(() => {});
    }
  });
  computer.subscribe(sayHello);
  computer.subscribe(carryAll);
  // The setup on the Mac was finished: what waited for that goes at once.
  known.subscribe(() => gate() === "open" && carryAll());
  online.subscribe(() => online.get() && (tries.clear(), carryAll()));
  // Out of the Wi-Fi, or into another one: nobody waits until the old way has been silent for long enough.
  way.subscribe(() => {
    lostComputer();
    tries.clear();
    for (const [id, w] of [...active]) if (!w.trip?.moved) carryAgain(id);
    carryAll();
  });
  session.subscribe(carryAll);
}

/** A new step came over the open line. Shown at once, also while the work on that video is waiting for its next try. When the Mac is off it is the last thing it said. */
function stepped(v: RemoteVideo): void {
  const i = itemOfJob(v.id);
  if (i?.route !== "own" || i.phase !== "making" || jobOf(i) !== v.id || (i.remote && i.remote.rev >= v.rev)) return;
  const here = macOnLine.get() === "here";
  patchItem(i.id, { remote: v, ...(here ? { problem: undefined, cut: undefined } : {}) });
  showLive(i.id);
  if (here && !active.has(i.id)) carry(i.id);
}

/** Changed only by the tests. tellMs: how long the Mac has to be out of reach before that is said: phones lose a line all the time, and it is back in a second. */
export const away = { ms: 20_000, tellMs: 12_000 };

/**
 * The net under it all. For each video iOS itself keeps one call to the studio open, also while the app sleeps, and wakes the app when it is answered: when the
 * video is over. Here is which addresses each one went to and when, by the studio's number for the video.
 */
const nets = new Map<string, { urls: string[]; at: number }>();
/** How often a call has ended without an answer since the app was last open. Then iOS lets the next one wait longer and longer, and it is no use any more. */
const lost = new Map<string, number>();
/** Until when an older program there isn't asked: it doesn't know this call. Later it may have been updated. */
export const olderMac = new Map<Route, number>();

async function hold(id: string): Promise<void> {
  const i = getItem(id);
  if (!i?.route || (olderMac.get(i.route) ?? 0) > Date.now()) return;
  const job = jobOf(i);
  const to = await waitAddress(i.route, job).catch(() => null);
  if (!to) return;
  holdAt(id, job, [to.url], to.headers);
  const outside = fromOutside(i.route, to.url);
  if (outside) holdAt(id, job, [to.url, outside], to.headers);
}
function holdAt(id: string, job: string, urls: string[], headers: Record<string, string>): void {
  const now = getItem(id);
  // Stopped, deleted or done while the address was looked up.
  if (!now || jobOf(now) !== job || (now.phase !== "sending" && now.phase !== "making")) return;
  const inFront = AppState.currentState === "active";
  if (!inFront && (lost.get(job) ?? 0) > 4) return;
  const net = nets.get(job);
  // The studio ends each call after 25 minutes. A new one is best made while the app is in front: later iOS starts it when it likes.
  if (net && urls.every((u) => net.urls.includes(u)) && (!inFront || Date.now() - net.at < 15 * 60_000)) return;
  nets.set(job, { urls, at: Date.now() });
  keepGoing.wait(job, urls, headers, noteFor(id));
}

/** iOS has woken the app, for about half a minute, because a call has ended. Or the app is open, and then the work under way knows it already. */
async function heard({ id: job, status, state }: keepGoing.Answer): Promise<void> {
  nets.delete(job);
  const i = itemOfJob(job);
  if (!i?.route || (i.phase !== "making" && i.phase !== "sending")) return;
  // 404: the program is older than this call, or it doesn't have this video, because it was off when it was sent or has forgotten it.
  if (status === 404 && (await getVideo(i.route, job).then(() => true, () => false))) olderMac.set(i.route, Date.now() + 60 * 60_000);
  else if (state) lost.delete(job);
  else {
    // The address is another one now, the computer is off, or the call was signed too long ago. The next one looks for the computer again.
    if (i.route === "own" && status !== 404) lostComputer();
    if (AppState.currentState !== "active") lost.set(job, (lost.get(job) ?? 0) + 1);
  }
  if (AppState.currentState === "active") return;
  // First of all, because the app may be asleep again before the film is here.
  if (state === "done") void tellReady(i.id, true);
  const trip = active.get(i.id)?.trip;
  // A file that gets through is left alone. It doesn't when the studio is at another address by now.
  if (trip?.moved && (state || (await baseOf(i.route).catch(() => trip.base)) === trip.base)) return state === "done" ? undefined : hold(i.id);
  // The call that was open when the app fell asleep is dead by now.
  carryAgain(i.id);
}

/** `moved`: a file was on its way when it happened, and something of it got through. */
function trouble(id: string, e: unknown, aborted: boolean, moved: boolean): void {
  const i = getItem(id);
  if (!i || aborted) return;
  const err = e instanceof StudioError ? e : new StudioError(0, "broken", "Something went wrong. Trying again.");
  if (err.code === "no_credits") {
    noCreditsLeft();
    void tellNoCredits(id).finally(() => over(id, "failed"));
    return patchItem(id, { phase: "draft", problem: "no_credits" });
  }
  const giveUp = (problem: string) => {
    patchItem(id, { phase: "failed", problem });
    void tellTrouble(id, problem, true).finally(() => over(id, "failed"));
  };
  // The studio forgot it, or it belongs to another account there. From here on it is a new video with a new number.
  if (i.phase === "making" && (err.code === "gone" || err.status === 404)) {
    patchItem(id, { job: randomUUID().toLowerCase(), remote: undefined });
    return giveUp("The studio no longer has this video. Make it again: your recording is still here.");
  }
  if (err.code === "bad_id") patchItem(id, { job: randomUUID().toLowerCase(), remote: undefined });
  // The recording was refused for good: trying again won't help.
  if (err.status >= 400 && err.status < 500 && ![401, 408, 409, 429].includes(err.status)) return giveUp(err.message);
  const was = tries.get(id);
  const { n, since } = { n: (was?.n ?? 0) + 1, since: (!moved && was?.since) || Date.now() };
  tries.set(id, { n, since });
  const cut = err.status === 0 && err.code === "offline";
  if (!cut || !online.get() || macGone.get() || Date.now() - since >= away.tellMs) {
    patchItem(id, { problem: err.message, cut: cut || undefined });
    showLive(id);
  }
  if (AppState.currentState !== "active") {
    // The computer is off or asleep. From here on iOS alone goes on trying, with its call, and wakes the app when the computer is there again.
    if (n > 3) return void hold(id);
  }
  again.set(
    id,
    setTimeout(() => {
      again.delete(id);
      carry(id);
    }, Math.min(30_000, 1500 * 2 ** Math.min(n, 5))),
  );
}

async function work(id: string, signal: AbortSignal): Promise<void> {
  let i = getItem(id)!;
  const route = i.route!;
  const job = jobOf(i);
  // Right away, while the app is still in front: later iOS doesn't let it start.
  showLive(id);
  if (i.phase === "sending") {
    const files = [{ name: VOICE, kind: "voice" }, ...i.own].map((f) => ({ ...f, bytes: fileOf(id, f.name).size ?? 0 }));
    if (i.aiVoice && route === "own") await tellAgreed();
    if (signal.aborted) return;
    let remote = await createVideo(route, { id: job, styleChoice: i.style, ...(i.aiVoice === undefined ? {} : { aiVoice: i.aiVoice }), ...(i.broll && route === "own" && mayUse() ? { broll: true } : {}), ...(i.most ? { most: i.most } : {}), ...(i.first ? { first: true } : {}), seconds: i.seconds, files });
    if (signal.aborted) return;
    patchItem(id, { remote, problem: undefined });
    showLive(id);
    void hold(id);
    if (remote.state === "uploading") {
      const total = files.reduce((t, f) => t + f.bytes, 0) || 1;
      let before = 0;
      for (const f of files) {
        if (!remote.files.find((r) => r.name === f.name)?.received) {
          let shown = 0;
          await sendFile(
            route,
            job,
            f.name,
            fileOf(id, f.name),
            (share) => {
              const sent = (before + f.bytes * share) / total;
              if (sent - shown > 0.02 && !signal.aborted) {
                shown = sent;
                patchItem(id, { sent });
                showLive(id);
              }
            },
            signal,
            onTrip(id, signal),
          );
          onTrip(id, signal)();
        }
        if (signal.aborted) return;
        before += f.bytes;
        patchItem(id, { sent: before / total });
      }
      remote = await startVideo(route, job);
      if (route === "cloud") void refreshCredits().catch(() => {});
    } else if (remote.state === "failed" || remote.state === "cancelled") {
      remote = await retryVideo(route, job);
      if (route === "cloud") void refreshCredits().catch(() => {});
    }
    if (signal.aborted) return;
    patchItem(id, { phase: "making", remote, sent: 1, problem: undefined });
  }

  i = getItem(id)!;
  // After a cut it is asked how things are, and not only for news: that could take 25 seconds, and until then the old message would stand there.
  let remote = i.remote && !i.problem && !tries.has(id) ? i.remote : await getVideo(route, job);
  if (signal.aborted) return;
  if (i.problem || tries.has(id)) {
    patchItem(id, { remote, problem: undefined, cut: undefined });
    tries.delete(id);
  }
  while (!signal.aborted) {
    if (remote.state === "done") return finish(id, route, remote, signal);
    if (remote.state === "failed") {
      patchItem(id, { phase: "failed", remote, problem: remote.error?.message ?? "Something went wrong while making the video." });
      // A video that didn't work is given back.
      if (route === "cloud") void refreshCredits().catch(() => {});
      await tellTrouble(id, remote.error?.message);
      return over(id, "failed");
    }
    if (remote.state === "cancelled") {
      over(id, "stopped");
      return patchItem(id, { phase: "draft", remote: undefined, sent: 0, problem: undefined });
    }
    showLive(id);
    void hold(id);
    remote = await nextStep(route, job, remote.rev, signal);
    if (!getItem(id) || signal.aborted) return;
    patchItem(id, { remote, problem: undefined });
    tries.delete(id);
  }
}

async function finish(id: string, route: Route, remote: RemoteVideo, signal: AbortSignal): Promise<void> {
  patchItem(id, { remote, problem: undefined });
  const job = jobOf(getItem(id)!);
  // They hear it in 20 seconds at the latest, also when the film takes longer to get here.
  void tellReady(id, true);
  showLive(id);
  const trip = onTrip(id, signal);
  if (!posterOf(id).exists) await fetchFile(route, `/v1/videos/${job}/poster`, posterOf(id), signal, trip).catch(() => {});
  if (!filmOf(id).exists) await fetchFile(route, `/v1/videos/${job}/result`, filmOf(id), signal, trip);
  trip();
  if (!getItem(id) || signal.aborted) return;
  patchItem(id, { phase: "ready", remote, problem: undefined, seen: false });
  nets.delete(job);
  keepGoing.stopWaiting(job);
  showLive(id);
  await tellReady(id);
  // Last of all: from here on iOS may put the app to sleep.
  over(id);
}

/** Sends a recording off to be made into a video. Each time under a new number: another kind or other photos make another video. */
export function makeIt(id: string, style: StyleChoice, route: Route, aiVoice?: boolean, broll?: boolean, first?: boolean, most?: number): void {
  const old = getItem(id);
  if (old) letGo(old);
  for (const f of [filmOf(id), posterOf(id)]) if (f.exists) f.delete();
  patchItem(id, { job: randomUUID().toLowerCase(), style, route, aiVoice, broll, first, most, phase: "sending", sent: 0, problem: undefined, remote: undefined });
  carry(id);
}

/** Our short story, read aloud, as somebody's first video. Its film is prepared, so it is always made the same way, on their own computer. */
export const makeFirst = (id: string): void => makeIt(id, "explainer", "own", false, false, true);

export function tryAgain(id: string): void {
  tries.delete(id);
  const i = getItem(id);
  // The same video under the same number: how it ends this time is news again.
  if (i) forgetNews(id, jobOf(i));
  patchItem(id, { phase: "sending", problem: undefined });
  carryAgain(id);
}

/** Ends everything this phone does for a video, and has the studio stop and forget its copy. */
function letGo(i: Item, stopped = false): void {
  active.get(i.id)?.stop.abort();
  active.delete(i.id);
  clearTimeout(again.get(i.id));
  again.delete(i.id);
  over(i.id, "stopped");
  const job = jobOf(i);
  forgetNews(i.id, job);
  nets.delete(job);
  keepGoing.stopWaiting(job);
  if (!i.route || (!i.job && !i.remote)) return;
  gone.set((all) => [...all.filter((g) => g.id !== job), { id: job, route: i.route!, ...(stopped ? { stopped: i.id } : {}) }]);
  void forgetTheRest();
}

/** Stops the edit. The recording stays on the phone. */
export function stopMaking(id: string): void {
  const i = getItem(id);
  if (!i) return;
  patchItem(id, { phase: "draft", remote: undefined, job: undefined, sent: 0, problem: undefined });
  letGo(i, true);
}

/** After deleting a video here, its copy in the studio goes too. */
export const forgetInStudio = (i: Item): void => letGo(i);

/** Videos stopped or deleted here that the studio hasn't confirmed yet, because it was off or out of reach. Asked again until it has. */
interface Gone {
  id: string;
  route: Route;
  /** Stopped, not deleted: the recording it came from. */
  stopped?: string;
}
const GONE = "deleted.json";
const gone = createStore<Gone[]>(readJson<Gone[]>(GONE, []));
gone.subscribe(() => writeJson(GONE, gone.get()));
let forgetting = false;
let onceMore = false;
let pause = 0;
let later: ReturnType<typeof setTimeout> | undefined;
async function forgetTheRest(): Promise<void> {
  // Something new came in meanwhile: another round at the end, so it doesn't have to wait for the next time the app opens.
  if (forgetting) return void (onceMore = true);
  forgetting = true;
  clearTimeout(later);
  /** Stopping a paid video gives it back, so then the count is asked again. Never otherwise: a new count wakes this up. */
  let givenBack = false;
  let unreached = false;
  do {
    onceMore = false;
    unreached = false;
    /** Asked once and not there: the rest for the same studio can wait for the next round. */
    const away = new Set<Route>();
    const urgent = (g: Gone) => (g.stopped && g.route === "cloud" ? 0 : g.stopped ? 1 : 2);
    for (const g of [...gone.get()].sort((a, b) => urgent(a) - urgent(b))) {
      if (away.has(g.route)) continue;
      const answer = (await keepIfPaid(g)) ?? (await deleteVideo(g.route, g.id).then(() => 200, status));
      if (answer === 0 || answer >= 500) {
        away.add(g.route);
        unreached = true;
      }
      if (answer === 200 && g.route === "cloud") givenBack = true;
      if (answer === 200 || answer === 404 || answer === KEPT) gone.set((all) => all.filter((x) => x.id !== g.id));
    }
  } while (onceMore);
  forgetting = false;
  if (givenBack) void refreshCredits().catch(() => {});
  pause = unreached ? Math.min(60_000, Math.max(2000, pause * 2)) : 0;
  if (unreached && AppState.currentState === "active") later = setTimeout(() => void forgetTheRest(), pause);
}

const status = (e: unknown): number => (e instanceof StudioError ? e.status : 0);
const KEPT = 1;

/** A paid video that was finished before the studio heard "stop" was paid for, so the person gets it. */
async function keepIfPaid(g: Gone): Promise<number | null> {
  if (!g.stopped || g.route !== "cloud") return null;
  let v: RemoteVideo;
  try {
    v = await getVideo(g.route, g.id);
  } catch (e) {
    return status(e);
  }
  const i = getItem(g.stopped);
  if (v.state !== "done" || !i) return null;
  // Its recording may already be on its way to become another video: then this one stands next to it.
  const free = i.phase === "draft" && !i.job;
  const { id } = free ? i : await copyItem(i);
  patchItem(id, { job: g.id, route: g.route, style: v.styleChoice, phase: "making", remote: v, sent: 1, problem: undefined });
  carry(id);
  return KEPT;
}
