// Yappy: the blue plush toy on its yellow button. Its mouth follows your voice while you talk, and nothing about it moves by itself. While the microphone is on
// there is a red ring around it.
// Pictures and face.json come from brand/toys/app-face.py.
import { Image } from "expo-image";
import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle, useDerivedValue, type SharedValue } from "react-native-reanimated";

import face from "./face.json";
import { RedRing, type Mic } from "./OnAir";

/** The yellow it sits on, as on the app icon. */
const SUN = "#FFD93B";
/** The button is this much of `width`, and the toy this much of the button. */
const BUTTON = 0.9;
const TOY = 0.8;

interface Props {
  width: number;
  /** 0 shut, 1 wide open. */
  open: SharedValue<number>;
  /** Only where people are recorded. */
  mic?: Mic;
}

export function Yappy({ width, open, mic }: Props) {
  const size = width * BUTTON;
  const w = size * TOY;
  const h = w / face.shape;
  const lip = { width: face.mouth.width * w, height: face.mouth.height * h };

  // All mouths lie side by side in one picture, and only one of them shows. Moving it never waits for a picture to load.
  const which = useDerivedValue(() => Math.round(Math.min(1, Math.max(0, open.get())) * (face.mouths - 1)));
  const mouth = useAnimatedStyle(() => ({ transform: [{ translateX: -which.get() * lip.width }] }));

  return (
    <View style={[styles.box, { width, height: size }]} pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      {mic ? <RedRing width={width} size={size} {...mic} /> : null}
      <View style={[styles.button, { width: size, height: size, borderRadius: size / 2 }]}>
        <View style={{ width: w, height: h, marginTop: size * 0.024 }}>
          <Image source={require("../../assets/face/yappy.webp")} style={StyleSheet.absoluteFill} contentFit="fill" priority="high" />
          <View style={[styles.mouth, lip, { left: face.mouth.left * w, top: face.mouth.top * h }]}>
            <Animated.View style={[{ width: lip.width * face.mouths, height: lip.height }, mouth]}>
              <Image source={require("../../assets/face/mouths.webp")} style={StyleSheet.absoluteFill} contentFit="fill" priority="high" />
            </Animated.View>
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: "center" },
  button: { alignItems: "center", justifyContent: "center", backgroundColor: SUN },
  mouth: { position: "absolute", overflow: "hidden" },
});
