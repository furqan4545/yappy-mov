// Finds your own computer and signs what is sent to it.
//
// The pairing key from the QR code never leaves the phone: every request carries a signature made with it.
// The phone tries the addresses it knows, and one that always stays the same: the computer's line at link.yappy.mov (cloudflare/link), which works from
// everywhere. Only when none answers it looks for the address of the free tunnel, which the computer opens when its line is down and leaves encrypted on a
// public notice board (ntfy.sh).
import { AESEncryptionKey, AESSealedData, aesDecryptAsync } from "expo-crypto";
import * as SecureStore from "expo-secure-store";

import { constantTimeEqual, healthProof, hmacSha256, newNonce, sha256, toHex } from "./hmac";
import { cantReach, macGone } from "./online";
import { phoneHeader } from "./phone";
import type { PairingPayload } from "./protocol";
import { StudioError } from "./protocol";
import { createStore } from "./store";

const KEY = "computer";
export interface Computer {
  name: string;
  token: string;
  urls: string[];
  /** The address that worked last time. */
  last?: string;
  /** Phone clock minus computer clock, in seconds. */
  skew?: number;
}

function load(): Computer | null {
  try {
    const raw = SecureStore.getItem(KEY);
    return raw ? (JSON.parse(raw) as Computer) : null;
  } catch {
    return null;
  }
}

export const computer = createStore<Computer | null>(load());

function save(c: Computer | null): void {
  computer.set(c);
  if (c) SecureStore.setItem(KEY, JSON.stringify(c), { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY });
  else void SecureStore.deleteItemAsync(KEY);
}

export function forgetComputer(): void {
  found = null;
  save(null);
}

const now = () => Math.floor(Date.now() / 1000);

/** The Authorization header for one request. `path` includes the query, `sum` is the SHA-256 of what is sent. */
export function sign(c: Computer, method: string, path: string, sum = "-"): Record<string, string> {
  const t = String(now() - (c.skew ?? 0));
  const n = newNonce();
  const s = toHex(hmacSha256(c.token, `yapperboard-request:${method}\n${path}\n${t}\n${n}\n${sum}`));
  return { Authorization: `Yap t=${t},n=${n},b=${sum},s=${s}`, ...phoneHeader() };
}

export const LINK = "https://link.yappy.mov";
/** Opens the line. Its name is worked out from it, and not the other way round. */
export const linkKey = (token: string): string => label(token, "link");
let lineOf: { token: string; url: string } | undefined;
export function linkBase(token: string): string {
  if (lineOf?.token !== token) lineOf = { token, url: `${LINK}/r/${toHex(sha256(new TextEncoder().encode(linkKey(token)))).slice(0, 40)}` };
  return lineOf.url;
}
/** So that at home the Mac itself gets the word: that is faster than the way around. */
const HEAD_START_MS = 250;

async function ask(url: string, token: string, timeoutMs: number, name?: string): Promise<{ url: string; name?: string; time?: number }> {
  const nonce = newNonce();
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), timeoutMs);
  try {
    const res = await fetch(`${url}/health?c=${nonce}`, { signal: stop.signal, headers: { Accept: "application/json" } });
    const body = (await res.json()) as { app?: string; proof?: string; name?: string; time?: number };
    if (body.app !== "yapperboard-studio") throw new Error("not a studio");
    if (typeof body.proof !== "string" || !constantTimeEqual(body.proof.toLowerCase(), healthProof(token, nonce))) {
      // Another Mac with Yappy may have got the address that theirs had. That one says nothing about their code.
      throw name && body.name !== name ? new Error("another computer") : new WrongKey();
    }
    return { url, name: body.name, time: body.time };
  } finally {
    clearTimeout(timer);
  }
}
class WrongKey extends Error {}

/** Asks every address at once and takes the first that proves it knows the key. */
async function race(urls: string[], token: string, timeoutMs: number, name?: string) {
  let wrongKey = false;
  const hit = await Promise.any(
    [...new Set(urls)].map((u) =>
      (u.startsWith(LINK) ? new Promise((go) => setTimeout(go, HEAD_START_MS)).then(() => ask(u, token, timeoutMs, name)) : ask(u, token, timeoutMs, name)).catch((e: unknown) => {
        if (e instanceof WrongKey) wrongKey = true;
        throw e;
      }),
    ),
  ).catch(() => null);
  return { hit, wrongKey };
}

const label = (token: string, what: string) => toHex(hmacSha256(token, `yapperboard-${what}`));

/** Tells computers apart in the app's own files, without the key itself being in there. */
export const markOf = (c: Computer): string => label(c.token, "mark").slice(0, 16);

/** Opens what the computer has encrypted with the pairing key. */
export async function unseal(token: string, box: string): Promise<string> {
  const key = await AESEncryptionKey.import(label(token, "address"), "hex");
  return new TextDecoder().decode((await aesDecryptAsync(AESSealedData.fromCombined(box), key, { output: "bytes" })) as Uint8Array);
}

/** The computer's newest address from the notice board, or null when it left none in the last 12 hours. */
export async function announced(token: string): Promise<string | null> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 7000);
  try {
    const res = await fetch(`https://ntfy.sh/yb${label(token, "topic").slice(0, 40)}/json?poll=1&since=12h`, { signal: stop.signal });
    const lines = (await res.text()).trim().split("\n").filter(Boolean);
    const last = lines.map((l) => JSON.parse(l) as { event?: string; message?: string }).filter((m) => m.event === "message").pop();
    if (!last?.message) return null;
    const { url } = JSON.parse(await unseal(token, last.message)) as { url?: string };
    // Only a tunnel address is believed, whatever the message says.
    return typeof url === "string" && /^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/.test(url) ? url : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

let found: { url: string; at: number } | null = null;
let looking: Promise<string> | null = null;

/** Call when a request failed: the next one looks for the computer again. */
export const lostComputer = (): void => {
  found = null;
};

let wasKept = false;
/** The last request went to an address that was only remembered, and nobody had looked whether the computer is still there. */
export const remembered = (): boolean => wasKept;

/** The address of the computer right now. Throws when it can't be reached. */
export function findComputer(): Promise<string> {
  wasKept = !!found && Date.now() - found.at < 5 * 60_000;
  if (found && wasKept) return Promise.resolve(found.url);
  looking ??= (async () => {
    const c = computer.get();
    if (!c) throw new StudioError(0, "no_computer", "No computer is connected yet.");
    const urls = [c.last, ...c.urls, linkBase(c.token)].filter((u): u is string => !!u);
    let { hit, wrongKey } = await race(urls, c.token, 3500, c.name);
    // The line says that the computer is off: then there is no other way either.
    if (!hit && !macGone.get()) {
      const url = await announced(c.token);
      if (url) ({ hit } = await race([url], c.token, 9000));
    }
    if (!hit) {
      if (wrongKey) throw new StudioError(401, "key", `${c.name} has a new code. Scan it again.`);
      throw new StudioError(0, "offline", cantReach(c.name));
    }
    // Disconnected, or another one connected, while this was still looking.
    if (computer.get()?.token !== c.token) throw new StudioError(0, "no_computer", "No computer is connected yet.");
    save({ ...c, last: hit.url, name: hit.name || c.name, skew: hit.time ? now() - hit.time : c.skew });
    found = { url: hit.url, at: Date.now() };
    return hit.url;
  })().finally(() => {
    looking = null;
  });
  return looking;
}

export async function connectComputer(p: PairingPayload): Promise<Computer> {
  const { hit, wrongKey } = await race([...p.urls, linkBase(p.token)], p.token, 6000);
  let url = hit;
  if (!url) {
    const tunnel = await announced(p.token);
    if (tunnel) url = (await race([tunnel], p.token, 9000)).hit;
  }
  if (!url) {
    throw wrongKey
      ? new StudioError(401, "key", "That code is out of date. Scan the one on the computer’s screen now.")
      : new StudioError(0, "offline", `Can’t reach ${p.name}. Keep Yappy running there, and put the phone on the same Wi-Fi for this first time.`);
  }
  const c: Computer = { name: url.name || p.name, token: p.token, urls: p.urls, last: url.url, skew: url.time ? now() - url.time : 0 };
  save(c);
  found = { url: url.url, at: Date.now() };
  return c;
}
