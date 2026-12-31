// Android: one quiet notification that stays while a video is being made. (iPhone: live.ios.ts)
import * as Notifications from "expo-notifications";

const shown = new Map<string, string>();

/** `stuck`: nothing moves right now, which is no reason to start showing it. */
export function showLiveActivity(id: string, p: { title: string; message: string; percent: number; left?: number; stuck?: boolean }): void {
  const body = `${Math.round(p.percent)}% · ${p.message}`;
  if (shown.get(id) === body || (p.stuck && !shown.has(id))) return;
  shown.set(id, body);
  void Notifications.scheduleNotificationAsync({
    identifier: `progress-${id}`,
    content: { title: p.title, body, sticky: true, autoDismiss: false, sound: false, data: { id } },
    trigger: { channelId: "progress" },
  }).catch(() => {});
}

export function endLiveActivity(id: string, _how?: "ready" | "failed" | "stopped"): void {
  shown.delete(id);
  void Notifications.dismissNotificationAsync(`progress-${id}`).catch(() => {});
}

export function keepLiveActivities(_ids: string[]): void {}
