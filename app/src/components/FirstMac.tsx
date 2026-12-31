// The story was read, and the Mac is connected. But the page that says where a recording goes has changed since they agreed to it.
import { useRouter } from "expo-router";

import { Button } from "./Press";
import { StagePage } from "./StagePage";

export function FirstMac() {
  const router = useRouter();
  return <StagePage title="Your Mac turns this into a video" text="Look at where your recording goes, and then it starts." footer={<Button title="Have a look" kind="stage" onPress={() => router.push({ pathname: "/connect", params: { pick: "own" } })} />} />;
}
