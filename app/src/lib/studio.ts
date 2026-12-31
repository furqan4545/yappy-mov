// One way to talk to a studio, whether it is your own computer or ours.
import { CryptoDigestAlgorithm, digest } from "expo-crypto";
import { File, UploadType } from "expo-file-system";
import { AppState } from "react-native";

import { cloudBase, session, signedOut } from "./cloud";
import { computer, findComputer, forgetComputer, LINK, linkBase, lostComputer, remembered, sign } from "./connect";
import { macOnLine, newestOf, onStep } from "./link";
import { macWaits } from "./first";
import { heardFromMac, noAnswer } from "./gate";
import { sha256, toHex } from "./hmac";
import { cantReach } from "./online";
import { type BrollFolder, type Hello, type RemoteVideo, StudioError, type StudioVoice, type StyleChoice } from "./protocol";

export type Route = "own" | "cloud";

async function target(route: Route, method: string, path: string, sum?: string): Promise<{ url: string; headers: Record<string, string> }> {
  if (route === "cloud") {
    const s = session.get();
    if (!s) throw new StudioError(401, "sign_in", "Sign in to use our studio.");
    return { url: cloudBase() + path, headers: { Authorization: `Bearer ${s.token}` } };
  }
  const base = await findComputer();
  const c = computer.get();
  if (!c) throw new StudioError(0, "no_computer", "No computer is connected yet.");
  return { url: base + path, headers: sign(c, method, path, sum) };
}

function fail(route: Route, status: number, text: string): never {
  let body: { error?: string; message?: string } = {};
  try {
    body = JSON.parse(text) as typeof body;
  } catch {}
  if (route === "cloud" && status === 401) signedOut();
  if (route === "own" && (status === 401 || status >= 502)) lostComputer();
  // Our line answers, and the Mac at the other end of it doesn't.
  if (route === "own" && body.error === "mac_offline") throw new StudioError(0, "offline", cantReach(computer.get()?.name ?? "your Mac"));
  // Something has gone missing there since it was last asked: the first screen says what.
  if (route === "own" && body.error === "not_ready") void askMac();
  throw new StudioError(status, body.error ?? "broken", body.message ?? (route === "own" ? cantReach(computer.get()?.name ?? "your Mac") : "The studio didn’t answer the way it should. Try again."));
}

export async function call<T>(route: Route, method: string, path: string, body?: unknown, opts: { timeoutMs?: number; signal?: AbortSignal } = {}): Promise<T> {
  const sent = body === undefined ? undefined : JSON.stringify(body);
  const { url, headers } = await target(route, method, path, sent === undefined ? undefined : toHex(sha256(new TextEncoder().encode(sent))));
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), opts.timeoutMs ?? 20_000);
  const outer = () => stop.abort();
  opts.signal?.addEventListener("abort", outer);
  try {
    const res = await fetch(url, { method, headers: { ...headers, Accept: "application/json", ...(body === undefined ? {} : { "Content-Type": "application/json" }) }, body: sent, signal: stop.signal });
    const text = await res.text();
    if (!res.ok) fail(route, res.status, text);
    return JSON.parse(text) as T;
  } catch (e) {
    if (e instanceof StudioError) throw e;
    if (route === "own") lostComputer();
    throw new StudioError(0, "offline", route === "own" ? cantReach(computer.get()?.name ?? "your Mac") : "Can’t reach our studio. Check your connection.");
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener("abort", outer);
  }
}

export const createVideo = (route: Route, v: { id: string; styleChoice: StyleChoice; aiVoice?: boolean; broll?: boolean; most?: number; first?: boolean; seconds: number; files: { name: string; kind: string; bytes: number }[] }) =>
  call<{ video: RemoteVideo }>(route, "POST", "/v1/videos", v).then((r) => r.video);

export const startVideo = (route: Route, id: string) => call<{ video: RemoteVideo }>(route, "POST", `/v1/videos/${id}/start`, {}).then((r) => r.video);
export const retryVideo = (route: Route, id: string) => call<{ video: RemoteVideo }>(route, "POST", `/v1/videos/${id}/retry`, {}).then((r) => r.video);
export const deleteVideo = (route: Route, id: string) => call<{ ok: boolean }>(route, "DELETE", `/v1/videos/${id}`);

let asking: Promise<void> | null = null;
/** Asks the person's own Mac how it is: whether it can make videos, what is missing, and whether its setup waits for a first video. */
export function askMac(timeoutMs?: number): Promise<void> {
  const to = computer.get()?.token;
  if (!to) return Promise.resolve();
  const ask = () => call<Hello>("own", "GET", "/v1/hello", undefined, { timeoutMs });
  return (asking ??= ask()
    // Just out of the Wi-Fi: it was asked where it was a moment ago. The second time it is looked for anew.
    .catch((e: unknown) => (e instanceof StudioError && e.status === 0 && e.code === "offline" && remembered() ? ask() : Promise.reject(e)))
    .then(
      (r) => {
        // Another Mac was connected meanwhile, or none.
        if (computer.get()?.token !== to) return;
        heardFromMac(r);
        macWaits.set(!!r.firstVideo);
      },
      (e: unknown) => {
        if (computer.get()?.token !== to) return;
        // A program from before this doesn't know the question. It is their Mac all the same, and it makes videos as it always did.
        if (e instanceof StudioError && e.status === 404) heardFromMac({ ok: true });
        else noAnswer(e);
      },
    )
    .finally(() => (asking = null)));
}

let hello = { to: "", at: 0 };
/** Tells the person's own computer that this phone is here, when the app is opened. Then its window shows the phone as connected. Nothing is said when
 *  it can't be reached: that only matters once a video is on its way. */
export function sayHello(): void {
  const to = computer.get()?.token;
  if (!to || (hello.to === to && Date.now() - hello.at < 60_000)) return;
  hello = { to, at: Date.now() };
  // Another one may be on its way already, to the Mac that was connected before.
  void (asking ?? Promise.resolve()).then(() => askMac());
}

/** The app was closed. Then the computer knows that this phone isn't lost, only asleep. */
export function sayAsleep(): void {
  if (computer.get()) void call("own", "POST", "/v1/asleep", {}, { timeoutMs: 5000 }).catch(() => {});
}

/** Disconnects this phone. The computer is told first, so that its window doesn't go on showing the phone as connected. */
export function leaveComputer(): void {
  const c = computer.get();
  if (!c) return;
  // Looking for one that is off takes long, and nobody waits for that. By then another one may be connected, and that one stays.
  const goodbye = call("own", "POST", "/v1/goodbye", {}, { timeoutMs: 2000 }).catch(() => {});
  void Promise.race([goodbye, new Promise((done) => setTimeout(done, 2000))]).then(() => computer.get()?.token === c.token && forgetComputer());
}

/** Only your own computer has these. An older program there answers 404. */
export const getVoice = () => call<{ voice: StudioVoice }>("own", "GET", "/v1/voice").then((r) => r.voice);
export const agreeToVoice = () => call<{ voice?: StudioVoice }>("own", "POST", "/v1/voice", { agreed: true }).then((r) => r.voice);
export const deleteVoice = () => call<unknown>("own", "DELETE", "/v1/voice");

export const getBroll = () => call<{ broll: BrollFolder }>("own", "GET", "/v1/broll").then((r) => r.broll);
/** make: the folder, when it isn't there yet. choose: opens the chooser on the computer. */
export const askBroll = (what: "make" | "choose") => call<{ broll: BrollFolder }>("own", "POST", "/v1/broll", { do: what }).then((r) => r.broll);

export const tellPushToken = (route: Route, token: string) => call<{ ok: boolean }>(route, "POST", "/v1/push", { token });

/** Waits up to 25 seconds for something new, so the phone hears about each change right away. */
export const followVideo = (route: Route, id: string, since: number, signal?: AbortSignal) =>
  call<{ video: RemoteVideo }>(route, "GET", `/v1/videos/${id}?since=${since}&wait=25`, undefined, { timeoutMs: 40_000, signal }).then((r) => r.video);
/** What comes next for this video. Over the open line that is there at once. When there is none the Mac is asked, and answers as soon as there is something. */
export function nextStep(route: Route, id: string, since: number, signal: AbortSignal): Promise<RemoteVideo> {
  if (route !== "own" || macOnLine.get() !== "here") return followVideo(route, id, since, signal);
  return new Promise((resolve, reject) => {
    const end = (how: () => void) => {
      clearTimeout(timer);
      stopSteps();
      stopLine();
      signal.removeEventListener("abort", left);
      how();
    };
    const look = () => {
      const v = newestOf(id);
      if (v && v.rev > since) end(() => resolve(v));
    };
    const left = () => end(() => reject(new StudioError(0, "offline", "")));
    const stopSteps = onStep(look);
    const stopLine = macOnLine.subscribe(() => macOnLine.get() !== "here" && end(() => void followVideo(route, id, since, signal).then(resolve, reject)));
    // Quiet for a while: then it is asked, in case something got lost on the way.
    const timer = setTimeout(() => end(() => void getVideo(route, id).then(resolve, reject)), 30_000);
    signal.addEventListener("abort", left);
    look();
  });
}
/**
 * The call that is only answered when the video is over: where it goes, and how it is signed. iOS holds it while the app sleeps. An older program on a computer
 * answers 404. When the computer is off, it is the address it had last: iOS goes on trying that one by itself.
 */
export async function waitAddress(route: Route, id: string): Promise<{ url: string; headers: Record<string, string> }> {
  const path = `/v1/videos/${id}/wait`;
  try {
    return await target(route, "GET", path);
  } catch (e) {
    const c = computer.get();
    if (route !== "own" || !c?.last) throw e;
    return { url: c.last + path, headers: sign(c, "GET", path) };
  }
}

/**
 * The same call at the computer's address on the internet, for whoever walks out of the Wi-Fi while the app sleeps: iOS goes on trying the address it was given
 * for 27 minutes, also when that one can only be reached at home. null: there is none, or `url` can be reached from everywhere itself.
 */
export function fromOutside(route: Route, url: string): string | null {
  const token = computer.get()?.token;
  return route !== "own" || !token || url.startsWith("https:") ? null : linkBase(token) + new URL(url).pathname;
}
export const getVideo = (route: Route, id: string) => call<{ video: RemoteVideo }>(route, "GET", `/v1/videos/${id}`).then((r) => r.video);

const MIME: Record<string, string> = { m4a: "audio/mp4", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", heic: "image/heic", webp: "image/webp", mp4: "video/mp4", mov: "video/quicktime", m4v: "video/mp4" };

/** Changed only by the tests. quick: how long the film gets while the app is only awake for a moment. */
export const patience = { quietMs: 45_000, quickMs: 18_000 };
/**
 * A phone goes on trying a dead address in silence, for days, when somebody walks out of the Wi-Fi in the middle of a
 * file. So when nothing has moved for a while with the app open, this stops it, and the next try looks for the computer again.
 */
async function moving<T>(route: Route, outer: AbortSignal | undefined, work: (signal: AbortSignal, moved: () => void) => Promise<T>, atMostMs?: number): Promise<T> {
  const stop = new AbortController();
  let last = Date.now();
  let quiet = false;
  const moved = () => (last = Date.now());
  const end = () => stop.abort();
  if (outer?.aborted) end();
  outer?.addEventListener("abort", end);
  // While the app is closed the phone does the work and tells nothing, so the count starts again on the way back.
  const back = AppState.addEventListener("change", (s) => s === "active" && moved());
  const watch = setInterval(() => {
    if (AppState.currentState !== "active" || Date.now() - last < patience.quietMs) return;
    quiet = true;
    stop.abort();
  }, Math.min(3000, patience.quietMs / 3));
  const enough = atMostMs ? setTimeout(end, atMostMs) : undefined;
  try {
    return await work(stop.signal, moved);
  } catch (e) {
    if (e instanceof StudioError) throw e;
    if (route === "own" && !outer?.aborted) lostComputer();
    throw new StudioError(0, "offline", quiet ? "The connection went quiet. Looking for another way." : route === "own" ? cantReach(computer.get()?.name ?? "your Mac") : "Can’t reach our studio. Check your connection.");
  } finally {
    clearInterval(watch);
    clearTimeout(enough);
    back.remove();
    outer?.removeEventListener("abort", end);
  }
}

/** iOS carries what is sent or fetched, also while the app sleeps. */
const CARRIER = "background" as const;

/** A file that is on its way. `byApp`: the app does it itself, so it ends when the app is put to sleep. `base`: where to or from. `moved`: something of it is through. */
export type Trip = { byApp: boolean; base: string; moved: boolean };
/** Where the studio is right now. */
export const baseOf = async (route: Route): Promise<string> => (route === "cloud" ? cloudBase() : findComputer());

/** More than this doesn't fit through Cloudflare in one piece. */
const TUNNEL_BYTES = 95e6;

/** So nobody on the same Wi-Fi can swap a recording on its way. Long videos are left out: all of it would have to fit in memory. */
async function sumOf(file: File): Promise<string | undefined> {
  if ((file.size ?? 0) > 60e6) return undefined;
  return toHex(new Uint8Array(await digest(CryptoDigestAlgorithm.SHA256, await file.bytes())));
}

export async function sendFile(route: Route, id: string, name: string, file: File, onProgress: (share: number) => void, signal?: AbortSignal, off?: (trip: Trip) => void): Promise<void> {
  const path = `/v1/videos/${id}/files/${name}`;
  // Our studio takes big files at an address of their own. null: it is there already.
  const address =
    route === "cloud" && (file.size ?? 0) > TUNNEL_BYTES
      ? (await call<{ address: { url: string; headers: Record<string, string> } | null }>("cloud", "POST", `${path}/address`, {})).address
      : undefined;
  if (address === null) return;
  const { url, headers } = address ?? (await target(route, "PUT", path, route === "own" ? await sumOf(file) : undefined));
  if (route === "own" && (url.startsWith(LINK) || url.includes(".trycloudflare.com")) && (file.size ?? 0) > TUNNEL_BYTES)
    throw new StudioError(0, "too_big_away", "One of your own videos is too big to send from here. It goes on by itself when you are back on the same Wi-Fi as your computer.");
  const sessionType = CARRIER;
  const trip: Trip = { byApp: false, base: address ? cloudBase() : url.slice(0, -path.length), moved: false };
  off?.(trip);
  const res = await moving(route, signal, (stop, moved) => file.upload(url, {
    signal: stop,
    httpMethod: "PUT",
    uploadType: UploadType.BINARY_CONTENT,
    mimeType: MIME[name.split(".").pop() ?? ""] ?? "application/octet-stream",
    // Keeps going when you leave the app (iPhone).
    sessionType,
    headers,
    onProgress: ({ bytesSent, totalBytes }) => {
      moved();
      trip.moved = true;
      onProgress(totalBytes > 0 ? bytesSent / totalBytes : 0);
    },
  }));
  // It had arrived before, and only the answer was lost.
  if (address && res.status === 412) return;
  if (res.status < 200 || res.status > 299) fail(route, res.status, res.body);
}

/** Fetches a finished file to `to`. Goes to a side file first, so half a video is never shown. */
export async function fetchFile(route: Route, path: string, to: File, signal?: AbortSignal, off?: (trip: Trip) => void): Promise<void> {
  const part = new File(to.parentDirectory, `${to.name}.part`);
  const get = async (sessionType: "background" | "foreground", atMostMs?: number) => {
    const { url, headers } = await target(route, "GET", path);
    if (part.exists) part.delete();
    // The one with a time limit goes over to iOS by itself.
    const trip: Trip = { byApp: sessionType === "foreground" && !atMostMs, base: url.slice(0, -path.length), moved: false };
    off?.(trip);
    const onProgress = (moved: () => void) => () => (moved(), (trip.moved = true));
    const done = await moving(route, signal, (stop, moved) => File.createDownloadTask(url, part, { headers, signal: stop, sessionType, onProgress: onProgress(moved) }).downloadAsync(), atMostMs);
    if (!done) throw new StudioError(0, "offline", "The download stopped.");
  };
  if (AppState.currentState === "active") await get(CARRIER);
  else {
    // Woken for a moment. Often that is enough for a whole film. When it isn't, iOS gets it, and it is there some time later.
    await get("foreground", patience.quickMs).catch((e: unknown) => {
      if (signal?.aborted) throw e;
      return get("background");
    });
  }
  await part.move(to, { overwrite: true });
}

/** Where a small picture can be loaded from, with the headers it needs. */
export const pictureSource = (route: Route, path: string) => target(route, "GET", path).then(({ url, headers }) => ({ uri: url, headers }));
