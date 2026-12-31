// The Live Activity: progress on the Lock Screen and in the Dynamic Island.
// The function marked 'widget' runs outside the app, so it can't use anything from the rest of the code.
import { HStack, Image, ProgressView, Spacer, Text, VStack } from "@expo/ui/swift-ui";
import { font, foregroundStyle, lineLimit, monospacedDigit, padding, tint } from "@expo/ui/swift-ui/modifiers";
import { createLiveActivity, type LiveActivityEnvironment } from "expo-widgets";

export type LiveVideoProps = { title: string; message: string; percent: number };

const LiveVideo = (p: LiveVideoProps, env: LiveActivityEnvironment) => {
  "widget";
  const color = env.isLuminanceReduced ? "#FFFFFF" : "#FFE14A";
  const percent = `${Math.round(p.percent)}%`;
  return {
    banner: (
      <VStack alignment="leading" spacing={8} modifiers={[padding({ all: 16 })]}>
        <HStack>
          <Text modifiers={[font({ weight: "semibold", size: 16 }), lineLimit(1)]}>{p.title}</Text>
          <Spacer />
          <Text modifiers={[font({ weight: "semibold", size: 16 }), monospacedDigit()]}>{percent}</Text>
        </HStack>
        <ProgressView value={p.percent / 100} modifiers={[tint("#5B72FF")]} />
        <Text modifiers={[font({ size: 14 }), foregroundStyle("secondary"), lineLimit(1)]}>{p.message}</Text>
      </VStack>
    ),
    compactLeading: <Image systemName="mouth.fill" color={color} />,
    compactTrailing: <Text modifiers={[monospacedDigit(), font({ weight: "semibold", size: 14 })]}>{percent}</Text>,
    minimal: <Text modifiers={[font({ size: 11, weight: "semibold" }), monospacedDigit()]}>{percent}</Text>,
    expandedLeading: <Image systemName="mouth.fill" color={color} />,
    expandedTrailing: <Text modifiers={[font({ weight: "bold", size: 20 }), monospacedDigit()]}>{percent}</Text>,
    expandedBottom: (
      <VStack alignment="leading" spacing={6} modifiers={[padding({ horizontal: 8, bottom: 8 })]}>
        <ProgressView value={p.percent / 100} modifiers={[tint(color)]} />
        <Text modifiers={[font({ size: 14 }), lineLimit(1)]}>{p.message}</Text>
      </VStack>
    ),
  };
};

export default createLiveActivity<LiveVideoProps>("LiveVideo", LiveVideo);
