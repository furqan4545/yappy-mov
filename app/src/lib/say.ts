import { AccessibilityInfo, Platform } from "react-native";

/** Says something with the screen reader and waits until it is done. Android never tells, so there it is a fair guess. */
export function sayFirst(text: string): Promise<void> {
  return new Promise((done) => {
    const end = () => {
      clearTimeout(timer);
      sub?.remove();
      done();
    };
    const sub = Platform.OS === "ios" ? AccessibilityInfo.addEventListener("announcementFinished", end) : null;
    const timer = setTimeout(end, Platform.OS === "ios" ? 7000 : 1500 + text.length * 60);
    AccessibilityInfo.announceForAccessibility(text);
  });
}
