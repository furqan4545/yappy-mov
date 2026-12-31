// Telling people how their video is doing when they aren't looking at it.
import * as BackgroundTask from "expo-background-task";
import * as Notifications from "expo-notifications";
import Constants from "expo-constants";
import * as TaskManager from "expo-task-manager";
import { AppState, Platform } from "react-native";

import { type Note, takeTold, wakes } from "../../modules/keep-going";
import { readJson, writeJson } from "./files";
import { getItem, itemOfJob, jobOf, library, patchItem } from "./library";
import { endLiveActivity, keepLiveActivities, showLiveActivity } from "./live";
import { shownPercent } from "./progress";
import type { RemoteVideo } from "./protocol";
import { createStore } from "./store";
import { getVideo, tellPushToken, type Route } from "./studio";

const TASK = "yapperboard-check-videos";
const news = (id: string) => `news-${id}`;

/** The video somebody is looking at right now. */
let onShow: string | null = null;
/**
 * A screen says which video it shows, for as long as it is the one in front. Then nothing is announced that can be seen there anyway:
 *   useFocusEffect(useCallback(() => watching(id), [id]))
 */
export function watching(id: string): () => void {
  onShow = id;
  // What was announced has been found.
  if (getItem(id)?.phase === "ready") takeAway(id);
  return () => {
    if (onShow === id) onShow = null;
  };
}
/** Only while the app is really in front: behind the Lock Screen nobody sees it. */
const seen = (id: string) => onShow === id && AppState.currentState === "active";

// Asked for everything that arrives while the app is open. Away from the app iOS shows it without asking.
Notifications.setNotificationHandler({
  handleNotification: async (n) => {
    // Android's own progress is only ever in the list.
    const progress = n.request.identifier.startsWith("progress-");
    const id = itemOfJob(String(n.request.content.data?.id))?.id;
    const quiet = progress || (!!id && seen(id));
    // They were still looking at how it is made. Should they leave before it can be watched, it has to be said after all.
    if (id && quiet && !progress && getItem(id)?.phase !== "ready") unsay(id);
    return { shouldShowBanner: !quiet, shouldShowList: progress || !quiet, shouldPlaySound: !quiet, shouldSetBadge: false };
  },
});

// While the app is closed the phone wakes it now and then (it decides when), and this looks whether a video is ready.
TaskManager.defineTask(TASK, async () => {
  try {
    for (const i of library.get()) {
      if ((i.phase !== "making" && i.phase !== "sending") || !i.route) continue;
      const remote = await getVideo(i.route, jobOf(i)).catch(() => null);
      if (!remote) continue;
      if (i.phase === "sending") {
        // Its recording isn't there yet, or it is how the last try ended. Otherwise only the answer to "start" was lost.
        if (remote.state === "uploading" || remote.state === i.remote?.state) continue;
        // Stopped, or sent off once more, while this was asked.
        if (getItem(i.id)?.phase !== "sending" || jobOf(getItem(i.id)!) !== jobOf(i)) continue;
        patchItem(i.id, { phase: "making", sent: 1, problem: undefined });
      }
      patchItem(i.id, { remote });
      if (remote.state === "done") await tellReady(i.id);
      if (remote.state === "failed") await tellTrouble(i.id, remote.error?.message);
    }
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

/** Nothing is left in the notch, on the Lock Screen or in the Mac's menu bar of a video that isn't being made any more. */
const tidy = () => keepLiveActivities(library.get().filter((i) => i.phase === "sending" || i.phase === "making").map((i) => i.id));

export async function setUpNotifications(): Promise<void> {
  tidy();
  void lookIfAllowed();
  AppState.addEventListener("change", (s) => {
    if (s !== "active") return;
    tidy();
    // Somebody may have been in the phone's settings meanwhile.
    void lookIfAllowed();
  });
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync("ready", { name: "Your video is ready", importance: Notifications.AndroidImportance.HIGH });
    await Notifications.setNotificationChannelAsync("progress", { name: "Progress", importance: Notifications.AndroidImportance.LOW, sound: null, vibrationPattern: null });
  }
}

/**
 * Whether we can promise to tell them. "ask": they haven't been asked yet. "no": they said no, and only the phone's own settings can change that. "asleep":
 * Background App Refresh is off in the phone's settings, so iOS doesn't wake the app, and they may only hear it when they open it. null: not known yet.
 */
export const mayTell = createStore<"yes" | "no" | "ask" | "asleep" | null>(null);
async function lookIfAllowed(): Promise<{ granted: boolean; canAskAgain: boolean } | null> {
  const [now, woken] = await Promise.all([Notifications.getPermissionsAsync().catch(() => null), wakes().catch(() => true)]);
  if (now) mayTell.set(!now.granted && !now.canAskAgain ? "no" : !woken && !pushReady.get() ? "asleep" : now.granted ? "yes" : "ask");
  return now;
}

/** Asked right after a video is sent off, when it is clear what it is for. Answers whether we can promise to tell them, so that no screen does otherwise. */
export async function askToNotify(route: Route): Promise<boolean> {
  let now = await lookIfAllowed();
  if (now && !now.granted && now.canAskAgain) {
    await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowSound: true, allowBadge: false } }).catch(() => {});
    now = await lookIfAllowed();
  }
  await BackgroundTask.registerTaskAsync(TASK, { minimumInterval: 15 }).catch((e: Error) => console.warn("[yapperboard] no background check:", e.message));
  const projectId = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId;
  if (!now?.granted || !projectId) return mayTell.get() === "yes";
  // The studio can now tell this phone itself, the moment a video is ready.
  try {
    await tellPushToken(route, (await Notifications.getExpoPushTokenAsync({ projectId })).data);
    pushReady.set(true);
  } catch {
    pushReady.set(false);
  }
  await lookIfAllowed();
  return mayTell.get() === "yes";
}
/** The studio has this phone's address for messages, and sends its news itself. Only in an app that was built with an Expo project id. */
export const pushReady = createStore(false);

/**
 * When which video was announced, or will be, by the studio's number for it: made again it is another one. Several ways can hear of the same video, at the same
 * time or after the app was started again, and only the first one may say so.
 */
const TOLD = "told.json";
let told = readJson<Record<string, number>>(TOLD, {});
function note(job: string, at?: number): void {
  const rest = Object.entries(told).filter(([j]) => j !== job);
  told = Object.fromEntries(at === undefined ? rest : [...rest.slice(-60), [job, at]]);
  writeJson(TOLD, told);
}

/** One after the other, so that something said later really takes the place of what was said before. */
let line: Promise<unknown> = Promise.resolve();
const inLine = (work: () => Promise<unknown>) => (line = line.then(work).catch(() => {}));

/** Changed only by the tests. */
export const latest = { ms: 20_000 };

/**
 * Says it once. `soon` false: now. `soon` true: at the latest in 20 seconds, by the phone itself, also when the app is asleep by then. What is said later for the
 * same video takes its place until it has been shown.
 */
async function tell(id: string, title: string, body: string, soon = false): Promise<void> {
  if (!(await lookIfAllowed())?.granted) return;
  const item = getItem(id);
  if (!item) return;
  // Nothing below waits until it is written down, so two at once can't both say it.
  for (const job of takeTold()) note(job, 0);
  const job = jobOf(item);
  const now = Date.now();
  const at = told[job];
  if (at !== undefined && (soon || at <= now)) return;
  if (!soon && seen(id)) {
    note(job, now);
    await withdraw(id);
    return;
  }
  note(job, soon ? now + latest.ms : now);
  const android = Platform.OS === "android" ? { channelId: "ready" } : null;
  const trigger = soon ? { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL as const, seconds: latest.ms / 1000, ...android } : android;
  // An ordinary one. "Time sensitive" would get through a Focus as well, but needs an entitlement that this app doesn't have.
  const content = { title, body, sound: "default" as const, data: { id } };
  await inLine(() => Notifications.scheduleNotificationAsync({ identifier: news(id), content, trigger }).catch(() => note(job)));
}

/** Before it is shown. */
const withdraw = (id: string) => inLine(() => Notifications.cancelScheduledNotificationAsync(news(id)));
/** Also when it lies on the Lock Screen already. */
function takeAway(id: string): void {
  void withdraw(id);
  void inLine(() => Notifications.dismissNotificationAsync(news(id)));
}
const unsay = (id: string) => note(jobOf(getItem(id)!));

/** Stopped, deleted, or made once more: nothing about it is news any longer. */
export function forgetNews(id: string, job: string): void {
  if (told[job] === undefined) return;
  note(job);
  takeAway(id);
}

const ready = (title?: string) => ({ title: "Your video is ready", body: title ? `“${title}” is waiting for you.` : "Tap to watch it." });
const trouble = { title: "Your video needs you", body: "Something went wrong. Tap to try again." };

/** `soon`: it is done, but the film isn't on the phone yet. */
export async function tellReady(id: string, soon = false): Promise<void> {
  if (pushReady.get()) return;
  const { title, body } = ready(getItem(id)?.remote?.title);
  await tell(id, title, body, soon);
}
/** `ours`: only this phone knows. The studio tells about its own failures itself, where it can. */
export async function tellTrouble(id: string, why?: string, ours = false): Promise<void> {
  if (pushReady.get() && !ours) return;
  await tell(id, trouble.title, why ?? trouble.body);
}
/** Bought videos ran out while nobody was looking. */
export async function tellNoCredits(id: string): Promise<void> {
  if (AppState.currentState !== "active") await tell(id, "Your video isn’t being made", "You have no videos left. Tap to get more.");
}
/** The same words, for when iOS had to end the app and none of this runs. */
export function noteFor(id: string): Note {
  return { id, ...ready(getItem(id)?.remote?.title), failedTitle: trouble.title, failedBody: trouble.body };
}

/** How far it is, for whoever isn't in the app. */
export function showLive(id: string): void {
  const i = getItem(id);
  if (!i) return;
  const message = i.problem ? "Waiting" : i.phase === "sending" ? "Sending your voice" : (i.remote?.message ?? "Starting");
  showLiveActivity(id, { title: i.remote?.title ?? "Making your video", message, percent: shownPercent(i), left: i.phase === "making" ? leftNow(i.remote) : undefined, stuck: !!i.problem });
}
/** The studio said how long it takes a while ago, perhaps, and that time has passed since. */
function leftNow(v?: RemoteVideo): number | undefined {
  if (!v?.secondsLeft || v.state !== "working") return undefined;
  const ago = (Date.now() - Date.parse(v.updatedAt ?? "")) / 1000;
  return Math.max(20, v.secondsLeft - (ago > 0 ? ago : 0));
}
export const endLive = endLiveActivity;

/** Opens the right video when a notification is tapped. */
export function onNotificationTap(open: (id: string) => void): () => void {
  const go = (r: Notifications.NotificationResponse | null) => {
    const id = r?.notification.request.content.data?.id;
    // A message from the studio carries the studio's own number for the video.
    if (typeof id === "string") open(itemOfJob(id)?.id ?? id);
  };
  go(Notifications.getLastNotificationResponse());
  const sub = Notifications.addNotificationResponseReceivedListener(go);
  return () => sub.remove();
}
