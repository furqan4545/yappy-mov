// Our own studio: signing in, credits and buying. Nothing here runs until somebody chooses to pay for a video.
import * as Apple from "expo-apple-authentication";
import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import Purchases, { PURCHASES_ERROR_CODE, type PurchasesPackage } from "react-native-purchases";

import { StudioError } from "./protocol";
import { createStore } from "./store";

const KEY = "session";
/** The monthly plan: what is left of this month's videos, when the month is over (in milliseconds), and whether the next one comes. */
export interface Monthly {
  left: number;
  of: number;
  ends: number;
  /** on: renews by itself. off: cancelled, ends with this month. trouble: the store couldn't get its money. */
  state: "on" | "off" | "trouble";
}
interface Balance {
  /** Every video that can be made right now. */
  credits: number;
  /** Those of them that never expire. */
  bought?: number;
  /** Videos that were made with money the store gave back since. The next ones that are bought pay for them first. */
  owed?: number;
  monthly?: Monthly | null;
}
export interface Session extends Omit<Balance, "credits"> {
  token: string;
  userId: string;
  /** Videos left. null until the studio has told us. */
  credits: number | null;
}

function load(): Session | null {
  try {
    const raw = SecureStore.getItem(KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}
export const session = createStore<Session | null>(load());

function save(s: Session | null): void {
  session.set(s);
  if (s) SecureStore.setItem(KEY, JSON.stringify(s), { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY });
  else void SecureStore.deleteItemAsync(KEY);
}
export const signedOut = (): void => save(null);
/** What the studio just said about the account. */
function keep({ credits, bought, owed, monthly }: Balance): void {
  const s = session.get();
  if (s) save({ ...s, credits, bought, owed, monthly: monthly ?? null });
}

const CLOUD_URL = process.env.EXPO_PUBLIC_CLOUD_URL ?? "";
const GOOGLE_WEB = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
const GOOGLE_IOS = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
// RevenueCat's test store only works in development builds: a store build with that key closes itself.
const STORE_KEY = __DEV__
  ? process.env.EXPO_PUBLIC_RC_TEST_KEY
  : Platform.select({ ios: process.env.EXPO_PUBLIC_RC_IOS_KEY, android: process.env.EXPO_PUBLIC_RC_ANDROID_KEY });

export const cloudAvailable = !!CLOUD_URL;
/**
 * The longest recording our studio takes, in seconds. A film plays 1.15 times as fast as it was spoken, so that is a film of 2 minutes.
 * The same as LONGEST_RECORDING in studio/src/cloud/plans.ts: the studio refuses a longer one too. Your own computer takes 10 minutes.
 */
export const CLOUD_SECONDS = 138;
/** Why our studio can't make a video of a recording this long, in words for the person. null when it can. */
export function tooLongForCloud(seconds: number): string | null {
  if (seconds <= CLOUD_SECONDS) return null;
  const clock = (n: number) => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`;
  return `This recording is ${clock(Math.ceil(seconds))} long. Our studio makes videos of up to 2 minutes, and for that a recording can be up to ${clock(CLOUD_SECONDS)}, because the video plays a little faster than you talk. Record a shorter one, or make this one on your own Mac.`;
}
/** Where people can write to us. */
export const CONTACT = "ali@yappy.mov";
export const canUseApple = Platform.OS === "ios";
export const canUseGoogle = !!GOOGLE_WEB && (Platform.OS === "android" || !!GOOGLE_IOS);
/** A made-up account for testing on a simulator. The studio only accepts it when it was started for testing. */
export const canUseTestAccount = __DEV__;

export function cloudBase(): string {
  if (!CLOUD_URL) throw new StudioError(0, "no_cloud", "Our studio isn’t open yet. Use your own computer for now.");
  // The Android emulator reaches the Mac it runs on at another address.
  return __DEV__ && Platform.OS === "android" ? CLOUD_URL.replace("//localhost", "//10.0.2.2").replace("//127.0.0.1", "//10.0.2.2") : CLOUD_URL;
}

async function api<T>(method: string, path: string, body?: unknown, token = session.get()?.token): Promise<T> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 25_000);
  let res: Response;
  try {
    res = await fetch(cloudBase() + path, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body), signal: stop.signal });
  } catch {
    throw new StudioError(0, "offline", "Can’t reach our studio. Check your connection.");
  } finally {
    clearTimeout(timer);
  }
  const json = (await res.json().catch(() => ({}))) as T & { error?: string; message?: string };
  if (!res.ok) {
    if (res.status === 401 && token) signedOut();
    throw new StudioError(res.status, json.error ?? "broken", json.message ?? "Our studio had a problem. Try again.");
  }
  return json;
}

let storeOpen = false;
/** Only after signing in, so a purchase always belongs to an account. */
async function openStore(userId: string): Promise<void> {
  if (!STORE_KEY) throw new StudioError(0, "no_store", "Buying isn’t set up in this version of the app.");
  if (!storeOpen) {
    Purchases.configure({ apiKey: STORE_KEY, appUserID: userId });
    storeOpen = true;
  } else await Purchases.logIn(userId);
}

async function finishSignIn({ token, userId, credits, bought, owed, monthly }: { token: string; userId: string } & Balance): Promise<void> {
  save({ token, userId, credits, bought, owed, monthly: monthly ?? null });
}

/** false when the person closed the sheet. */
export async function signInWithApple(): Promise<boolean> {
  const rawNonce = Crypto.randomUUID();
  const nonce = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, rawNonce);
  let c: Apple.AppleAuthenticationCredential;
  try {
    c = await Apple.signInAsync({ requestedScopes: [Apple.AppleAuthenticationScope.EMAIL], nonce });
  } catch (e) {
    if ((e as { code?: string }).code === "ERR_REQUEST_CANCELED") return false;
    throw new StudioError(0, "apple", "Apple couldn’t sign you in. Check that this phone is signed in to an Apple Account.");
  }
  await finishSignIn(await api("POST", "/v1/auth/apple", { identityToken: c.identityToken, authorizationCode: c.authorizationCode, rawNonce }, undefined));
  return true;
}

export async function signInWithGoogle(): Promise<boolean> {
  // Loaded only here: it isn't part of Expo Go, and most people never need it.
  const { GoogleSignin, isSuccessResponse } = await import("@react-native-google-signin/google-signin");
  GoogleSignin.configure({ webClientId: GOOGLE_WEB, iosClientId: GOOGLE_IOS });
  await GoogleSignin.hasPlayServices();
  const r = await GoogleSignin.signIn();
  if (!isSuccessResponse(r)) return false;
  await finishSignIn(await api("POST", "/v1/auth/google", { idToken: r.data.idToken }, undefined));
  return true;
}

export async function signInForTesting(): Promise<boolean> {
  await finishSignIn(await api("POST", "/v1/auth/test", { name: "simulator" }, undefined));
  return true;
}

/** The studio said there are none, so the next tap opens the page to get more. */
export function noCreditsLeft(): void {
  const s = session.get();
  if (s) save({ ...s, credits: 0, bought: 0, monthly: s.monthly ? { ...s.monthly, left: 0 } : null });
}

export async function refreshCredits(): Promise<number> {
  const b = await api<Balance>("GET", "/v1/me");
  keep(b);
  return b.credits;
}

export interface Pack {
  /** monthly: renews by itself. once: one payment, never expires. */
  id: "monthly" | "once";
  videos: number;
  /** As the store writes it, in the money of the person's country. */
  price: string;
  /** What one video comes to in the same money, rounded. null when the phone can't write that. */
  each: string | null;
  raw: PurchasesPackage;
}
/** The same as in studio/src/cloud/plans.ts. */
const PACKS: Record<string, Pick<Pack, "id" | "videos">> = { monthly_20: { id: "monthly", videos: 20 }, videos_40: { id: "once", videos: 40 } };

function perVideo(price: number, currency: string, videos: number): string | null {
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(price / videos);
  } catch {
    return null;
  }
}

/** What the store offers, the monthly plan first. Prices always come from there. */
export async function loadPacks(): Promise<Pack[]> {
  const s = session.get();
  if (!s) throw new StudioError(401, "sign_in", "Sign in first.");
  await openStore(s.userId);
  if (!(await Purchases.canMakePayments().catch(() => true))) throw new StudioError(0, "not_allowed", NOT_ALLOWED);
  const all = (await Purchases.getOfferings()).all.credits?.availablePackages ?? [];
  return all
    .flatMap((raw) => {
      const { identifier, price, priceString, currencyCode, subscriptionPeriod } = raw.product;
      // Google Play adds the name of the base plan: monthly_20:monthly.
      const pack = PACKS[identifier.split(":")[0]!];
      // We say "a month", so it has to be one.
      if (!pack || (pack.id === "monthly" && subscriptionPeriod && subscriptionPeriod !== "P1M")) return [];
      return [{ ...pack, price: priceString, each: perVideo(price, currencyCode, pack.videos), raw }];
    })
    .sort((a, b) => Number(b.id === "monthly") - Number(a.id === "monthly"));
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const NOT_ALLOWED = "This phone isn’t allowed to buy anything. That is set in its settings, for example in Screen Time.";

/** Has our studio ask the store what this account has. */
async function askStore(): Promise<Balance> {
  const b = await api<Balance>("POST", "/v1/credits/sync", {});
  const s = session.get();
  if (s && [s.credits, s.bought, s.owed, JSON.stringify(s.monthly ?? null)].join() !== [b.credits, b.bought, b.owed, JSON.stringify(b.monthly ?? null)].join()) keep(b);
  return b;
}
/** What was bought once, less what is owed: it only ever grows by buying more. */
const once = (b: Omit<Balance, "credits"> & { credits: number | null }) => (b.bought ?? b.credits ?? 0) - (b.owed ?? 0);
/** Whether what was paid for is on the account now. `before`: the account as it was before paying. */
export async function checkPayment(what: Pack["id"], before: Session): Promise<boolean> {
  const now = await askStore();
  return what === "monthly" ? !!now.monthly && now.monthly.ends !== before.monthly?.ends : once(now) > once(before);
}

export async function buy(p: Pack): Promise<"bought" | "cancelled" | "pending"> {
  const before = session.get();
  if (!before) throw new StudioError(401, "sign_in", "Sign in first.");
  try {
    await Purchases.purchasePackage(p.raw);
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR) return "cancelled";
    if (code === PURCHASES_ERROR_CODE.PAYMENT_PENDING_ERROR) return "pending";
    if (code === PURCHASES_ERROR_CODE.PURCHASE_NOT_ALLOWED_ERROR) throw new StudioError(0, "payment", NOT_ALLOWED);
    if (p.id === "monthly" && (code === PURCHASES_ERROR_CODE.PRODUCT_ALREADY_PURCHASED_ERROR || code === PURCHASES_ERROR_CODE.RECEIPT_ALREADY_IN_USE_ERROR))
      throw new StudioError(0, "payment", "You already pay for the monthly plan, maybe with another sign-in. Tap Restore purchases to use it here.");
    // The line can break after the money was taken, so we don't promise that it wasn't.
    throw new StudioError(0, "payment", "The payment didn’t go through. If you were charged after all, your videos appear here by themselves.");
  }
  // Our studio asks RevenueCat what was bought. That can take a moment to show up.
  for (let k = 0; k < 5; k++) {
    if (await checkPayment(p.id, before).catch(() => false)) return "bought";
    await pause(1200 * (k + 1));
  }
  return "pending";
}

/** Videos live on the account, so asking again is the restore. A monthly plan that was bought with another sign-in moves here. */
export async function restore(): Promise<Session> {
  const s = session.get();
  if (!s) throw new StudioError(401, "sign_in", "Sign in first.");
  await openStore(s.userId);
  await Purchases.restorePurchases();
  const b = await askStore();
  return { ...s, ...b };
}

/** What the store has now, for the page to buy on: maybe a payment went through, or a plan was cancelled, that nobody has told us of. */
export const askForNews = (): Promise<unknown> => askStore().catch(refreshCredits);

/**
 * Shows the store's own page, where the monthly plan is cancelled or changed. An iPhone shows it right here (null). Otherwise this gives
 * the address to open: the other store's when the plan was bought on another kind of phone.
 */
export async function managePlan(): Promise<string | null> {
  const s = session.get();
  let page: string | null = null;
  try {
    if (s) await openStore(s.userId);
    page = (await Purchases.getCustomerInfo()).managementURL;
    if (Platform.OS === "ios" && (!page || page.includes("apple.com"))) return await Purchases.showManageSubscriptions().then(() => null);
  } catch {
    // Cancelling must always work, so there is always an address.
  }
  return page ?? (Platform.OS === "ios" ? "https://apps.apple.com/account/subscriptions" : "https://play.google.com/store/account/subscriptions");
}

/** No account needed: people who use their own computer can report a video too. */
export const report = (r: { id: string; reason: string; style: string; route: string; title: string }) => api<{ ok: boolean }>("POST", "/v1/reports", r);

export async function signOut(): Promise<void> {
  signedOut();
  // Otherwise the next sign-in quietly takes the same Google account.
  if (canUseGoogle) await import("@react-native-google-signin/google-signin").then(({ GoogleSignin }) => {
      // It forgets who we are when the app is closed.
      GoogleSignin.configure({ webClientId: GOOGLE_WEB, iosClientId: GOOGLE_IOS });
      return GoogleSignin.signOut();
    }).catch(() => {});
  if (storeOpen) await Purchases.logOut().catch(() => {});
}

export async function deleteAccount(): Promise<void> {
  await api("DELETE", "/v1/me");
  await signOut();
}
