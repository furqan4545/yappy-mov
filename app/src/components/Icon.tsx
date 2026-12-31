// SF Symbols on iPhone, Material Symbols on Android. Icons are decoration: the control around them carries the words
// for screen readers.
import { SymbolView, type AndroidSymbol, type SFSymbol } from "expo-symbols";
import { Platform, type ColorValue, type StyleProp, type ViewStyle } from "react-native";

import { androidMedium, androidRegular } from "./iconWeights";

const icons = {
  settings: ["gearshape.fill", "settings"],
  videos: ["film.stack.fill", "video_library"],
  close: ["xmark", "close"],
  back: ["chevron.left", "arrow_back"],
  forward: ["chevron.right", "chevron_right"],
  play: ["play.fill", "play_arrow"],
  pause: ["pause.fill", "pause"],
  add: ["plus", "add"],
  check: ["checkmark", "check"],
  save: ["arrow.down.to.line", "download"],
  share: ["square.and.arrow.up", "share"],
  again: ["arrow.trianglehead.2.clockwise", "refresh"],
  trash: ["trash", "delete"],
  signOut: ["rectangle.portrait.and.arrow.right", "logout"],
  unlink: ["minus.circle", "link_off"],
  lock: ["lock", "lock"],
  rules: ["hand.raised", "front_hand"],
  mail: ["envelope", "mail"],
  page: ["doc.text", "description"],
  folder: ["folder", "folder"],
  computer: ["laptopcomputer", "laptop_mac"],
  cloud: ["cloud", "cloud"],
  scan: ["qrcode.viewfinder", "qr_code_scanner"],
  warning: ["exclamationmark.triangle.fill", "warning"],
  copy: ["doc.on.doc", "content_copy"],
  mic: ["mic.fill", "mic"],
} satisfies Record<string, [SFSymbol, AndroidSymbol]>;

export type IconName = keyof typeof icons;

export function Icon({ name, size = 22, color, weight = "semibold", style }: { name: IconName; size?: number; color: ColorValue; weight?: "regular" | "semibold"; style?: StyleProp<ViewStyle> }) {
  const [ios, android] = icons[name];
  const heavy = weight === "regular" ? androidRegular : androidMedium;
  return (
    <SymbolView
      name={{ ios, android }}
      size={size}
      tintColor={color}
      weight={Platform.OS === "android" ? (heavy ? { ios: weight, android: heavy } : undefined) : weight}
      style={style}
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      pointerEvents="none"
    />
  );
}
