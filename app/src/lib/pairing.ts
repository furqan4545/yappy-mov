// Pairing helpers. PURE: no React Native or Expo imports, so Node can import this file directly
// (`node --test src/lib/__tests__/`). Only `import type` from other local files is allowed here.
// Rules come from docs/protocol.md.
import type { PairingPayload } from "./protocol";

/** Same value as DEFAULT_PORT in protocol.ts (kept here so this file has no runtime imports). */
const DEFAULT_PORT = 18830;
const MAX_TOKEN_LENGTH = 512;

// ---------------------------------------------------------------------------
// QR code / pasted code
// ---------------------------------------------------------------------------

/**
 * Reads a pairing code. Accepts:
 * - `<any scheme>://pair?d=<base64url(JSON)>` (so a renamed app still reads old codes)
 * - the raw JSON text
 * Returns null for anything else.
 */
export function parsePairingCode(text: string): PairingPayload | null {
  if (typeof text !== "string") return null;
  const input = text.trim();
  if (!input) return null;

  if (input.startsWith("{")) return payloadFromJson(input);

  const match = /^[a-z][a-z0-9+.-]*:(?:\/\/)?pair\/?\?([\s\S]*)$/i.exec(input);
  if (!match) return null;
  const encoded = queryParam(match[1] ?? "", "d");
  if (!encoded) return null;
  const json = decodeBase64UrlToString(encoded);
  if (json === null) return null;
  return payloadFromJson(json);
}

function payloadFromJson(json: string): PairingPayload | null {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return null;
  }
  return validatePayload(data);
}

/**
 * Checks and cleans a decoded payload: version 1 only, a token, and at least one usable address.
 * Addresses are normalized and de-duplicated, order kept (best first).
 */
export function validatePayload(data: unknown): PairingPayload | null {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const obj = data as Record<string, unknown>;

  if (obj.v !== undefined && obj.v !== 1) return null;

  const token = cleanToken(obj.token);
  if (!token) return null;

  const rawUrls: unknown[] = Array.isArray(obj.urls) ? obj.urls : typeof obj.url === "string" ? [obj.url] : [];
  const urls: string[] = [];
  for (const raw of rawUrls) {
    if (typeof raw !== "string") continue;
    const url = normalizeAddress(raw);
    if (url && !urls.includes(url)) urls.push(url);
  }
  if (urls.length === 0) return null;

  const name = typeof obj.name === "string" && obj.name.trim() ? obj.name.trim().slice(0, 120) : displayHost(urls[0]!);
  return { v: 1, name, token, urls };
}

function cleanToken(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const token = value.replace(/\s+/g, "");
  if (!token || token.length > MAX_TOKEN_LENGTH) return null;
  return token;
}

function queryParam(query: string, key: string): string | null {
  const clean = query.split("#")[0] ?? "";
  for (const part of clean.split("&")) {
    const eq = part.indexOf("=");
    const k = eq === -1 ? part : part.slice(0, eq);
    if (k !== key) continue;
    const value = eq === -1 ? "" : part.slice(eq + 1);
    try {
      return decodeURIComponent(value.replace(/\+/g, "%2B"));
    } catch {
      return value;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Base64url + UTF-8 (atob when present, otherwise a small manual decoder)
// ---------------------------------------------------------------------------

const B64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** Decodes base64url (or plain base64) to a UTF-8 string. Returns null on bad input. */
export function decodeBase64UrlToString(input: string): string | null {
  const bytes = decodeBase64UrlToBytes(input);
  if (!bytes) return null;
  return utf8Decode(bytes);
}

function decodeBase64UrlToBytes(input: string): Uint8Array | null {
  let b64 = input.replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "");
  if (!b64 || /[^A-Za-z0-9+/]/.test(b64) || b64.length % 4 === 1) return null;
  b64 += "=".repeat((4 - (b64.length % 4)) % 4);

  const atobFn = (globalThis as { atob?: (data: string) => string }).atob;
  if (typeof atobFn === "function") {
    try {
      const binary = atobFn(b64);
      const out = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i) & 0xff;
      return out;
    } catch {
      // fall through to the manual decoder
    }
  }
  return manualBase64Decode(b64);
}

function manualBase64Decode(b64: string): Uint8Array | null {
  const clean = b64.replace(/=+$/, "");
  const out: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (let i = 0; i < clean.length; i++) {
    const value = B64_ALPHABET.indexOf(clean.charAt(i));
    if (value === -1) return null;
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buffer >> bits) & 0xff);
    }
  }
  return Uint8Array.from(out);
}

function utf8Decode(bytes: Uint8Array): string | null {
  let out = "";
  let i = 0;
  while (i < bytes.length) {
    const b0 = bytes[i]!;
    let code: number;
    let extra: number;
    if (b0 < 0x80) {
      code = b0;
      extra = 0;
    } else if (b0 >= 0xc2 && b0 < 0xe0) {
      code = b0 & 0x1f;
      extra = 1;
    } else if (b0 >= 0xe0 && b0 < 0xf0) {
      code = b0 & 0x0f;
      extra = 2;
    } else if (b0 >= 0xf0 && b0 < 0xf5) {
      code = b0 & 0x07;
      extra = 3;
    } else {
      return null;
    }
    for (let k = 1; k <= extra; k++) {
      const b = bytes[i + k];
      if (b === undefined || (b & 0xc0) !== 0x80) return null;
      code = (code << 6) | (b & 0x3f);
    }
    if ((extra === 2 && code < 0x800) || (extra === 3 && (code < 0x10000 || code > 0x10ffff))) return null;
    if (code >= 0xd800 && code <= 0xdfff) return null;
    out += String.fromCodePoint(code);
    i += extra + 1;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Addresses
// ---------------------------------------------------------------------------

/**
 * Turns what a user typed (or what a QR code lists) into a base URL, or null if it can't be used.
 * - `100.101.102.103`, `my-mac.tail1234.ts.net`, `192.168.1.20:18830`, `http://...`, `https://...`
 * - No scheme means `http://`. Plain `http` with no port gets `:18830`. `https` with no port keeps the default port.
 * - Surrounding spaces (and spaces around `:` `.` `/`) are dropped, the scheme and host are lowercased,
 *   trailing slashes are removed.
 * - `ws://` / `wss://` are read as `http://` / `https://`. Query strings and fragments are dropped; a path is kept
 *   (for tunnels or proxies that serve the studio under a path).
 */
export function normalizeAddress(input: string): string | null {
  if (typeof input !== "string") return null;
  // Spaces around ":", "." and "/" are typing slips; any other space inside means it isn't an address.
  let rest = input.trim().replace(/\s*([:./])\s*/g, "$1");
  if (!rest || /\s/.test(rest)) return null;

  let scheme = "http";
  const schemeMatch = /^([a-z][a-z0-9+.-]*):\/\//i.exec(rest);
  if (schemeMatch) {
    const s = schemeMatch[1]!.toLowerCase();
    if (s === "http" || s === "ws") scheme = "http";
    else if (s === "https" || s === "wss") scheme = "https";
    else return null;
    rest = rest.slice(schemeMatch[0].length);
  } else if (/^[a-z][a-z0-9+.-]*:\/(?!\/)/i.test(rest) || /^\/\//.test(rest)) {
    return null;
  }

  // Drop query and fragment.
  rest = rest.split("#")[0]!.split("?")[0]!;

  const slash = rest.indexOf("/");
  const authority = slash === -1 ? rest : rest.slice(0, slash);
  let path = slash === -1 ? "" : rest.slice(slash);
  path = path.replace(/\/+$/, "");
  if (path && !/^(\/[A-Za-z0-9._~!$&'()*+,;=:@%-]+)+$/.test(path)) return null;

  if (!authority || authority.includes("@")) return null;

  let host: string;
  let port: string | null = null;

  if (authority.startsWith("[")) {
    const close = authority.indexOf("]");
    if (close === -1) return null;
    const inner = authority.slice(1, close).toLowerCase();
    if (!isIPv6(inner)) return null;
    host = `[${inner}]`;
    const after = authority.slice(close + 1);
    if (after) {
      if (!after.startsWith(":")) return null;
      port = after.slice(1);
    }
  } else if ((authority.match(/:/g) ?? []).length >= 2) {
    // Bare IPv6 such as a Tailscale fd7a:115c:a1e0::1 address. No port possible without brackets.
    const inner = authority.toLowerCase();
    if (!isIPv6(inner)) return null;
    host = `[${inner}]`;
  } else {
    const colon = authority.lastIndexOf(":");
    if (colon !== -1) {
      host = authority.slice(0, colon);
      port = authority.slice(colon + 1);
    } else {
      host = authority;
    }
    host = host.toLowerCase().replace(/\.$/, "");
    if (!isHostname(host)) return null;
  }

  if (port !== null) {
    if (!/^\d{1,5}$/.test(port)) return null;
    const n = Number(port);
    if (n < 1 || n > 65535) return null;
    port = String(n);
  } else if (scheme === "http") {
    port = String(DEFAULT_PORT);
  }

  return `${scheme}://${host}${port ? `:${port}` : ""}${path}`;
}

function isIPv4(host: string): boolean {
  const parts = host.split(".");
  if (parts.length !== 4) return false;
  return parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) <= 255);
}

function isIPv6(host: string): boolean {
  if (!/^[0-9a-f:.]+$/.test(host)) return false;
  if (!host.includes(":")) return false;
  const doubles = host.split("::").length - 1;
  if (doubles > 1) return false;
  const groups = host.split(":").filter((g) => g !== "");
  if (groups.length === 0) return host === "::";
  const last = groups[groups.length - 1]!;
  const hasV4 = last.includes(".");
  if (hasV4 && !isIPv4(last)) return false;
  const hexGroups = hasV4 ? groups.slice(0, -1) : groups;
  if (!hexGroups.every((g) => /^[0-9a-f]{1,4}$/.test(g))) return false;
  const total = hexGroups.length + (hasV4 ? 2 : 0);
  return doubles === 1 ? total < 8 : total === 8;
}

function isHostname(host: string): boolean {
  if (!host || host.length > 253) return false;
  // Something that looks like an IPv4 address must be a real one (rejects "192.168.1").
  if (/^[\d.]+$/.test(host)) return isIPv4(host);
  return host
    .split(".")
    .every((label) => label.length > 0 && label.length <= 63 && /^[a-z0-9_]([a-z0-9_-]*[a-z0-9_])?$/.test(label));
}

/** A short, readable form of a base URL for messages: the host, plus the port when it isn't the usual one. */
export function displayHost(url: string): string {
  const m = /^[a-z]+:\/\/(\[[^\]]+\]|[^/:]+)(?::(\d+))?/i.exec(url);
  if (!m) return url;
  const host = m[1]!;
  const port = m[2];
  if (!port || port === String(DEFAULT_PORT) || port === "443" || port === "80") return host;
  return `${host}:${port}`;
}

/** "192.168.1.20", "A or B", "A, B or C", "A, B, C and 2 more". Used in "Couldn't reach …" messages. */
export function describeAddresses(urls: string[]): string {
  const hosts: string[] = [];
  for (const u of urls) {
    const h = displayHost(u);
    if (!hosts.includes(h)) hosts.push(h);
  }
  if (hosts.length === 0) return "your computer";
  if (hosts.length === 1) return hosts[0]!;
  if (hosts.length <= 3) return `${hosts.slice(0, -1).join(", ")} or ${hosts[hosts.length - 1]}`;
  return `${hosts.slice(0, 3).join(", ")} and ${hosts.length - 3} more`;
}

/**
 * Builds a pairing from the manual-entry fields. Returns null if the address or token is unusable.
 * If a whole pairing code was pasted into the address field, that code is used.
 */
export function buildManualPairing(address: string, token: string): PairingPayload | null {
  const pasted = typeof address === "string" ? parsePairingCode(address) : null;
  if (pasted) {
    const typed = cleanToken(token);
    return typed ? { ...pasted, token: typed } : pasted;
  }
  const url = normalizeAddress(address);
  if (!url) return null;
  const cleanTok = cleanToken(token);
  if (!cleanTok) return null;
  return { v: 1, name: displayHost(url).replace(/^\[|\]$/g, ""), token: cleanTok, urls: [url] };
}

// ---------------------------------------------------------------------------
// URLs
// ---------------------------------------------------------------------------

function trimBase(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, "");
}

/**
 * `<base>/ws?since=…`, with http → ws and https → wss. No token: the app sends it only in the
 * Authorization header, so it never lands in proxy or tunnel logs (docs/protocol.md).
 */
export function wsUrlFor(baseUrl: string, since: number): string {
  const base = trimBase(baseUrl)
    .replace(/^https:\/\//i, "wss://")
    .replace(/^http:\/\//i, "ws://");
  const seq = Number.isFinite(since) && since > 0 ? Math.floor(since) : 0;
  return `${base}/ws?since=${seq}`;
}

/**
 * Turns a `files[].url` path from a reply into an absolute URL. No token in it: load it with
 * the Authorization header (net.authHeaders), never hand it to another app.
 */
export function fileUrlFor(baseUrl: string, path: string): string {
  let p = (path ?? "").trim();
  // Always the studio's own address: the Authorization header must never go to another host.
  p = p.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/?#]*/i, "");
  return `${trimBase(baseUrl)}${p.startsWith("/") ? p : `/${p}`}`;
}
