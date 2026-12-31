// Plain rows for lists and settings.
import type { ReactNode } from "react";
import { Platform, StyleSheet, Switch, Text, View } from "react-native";

import { radius, space, type as t, useColors } from "@/theme";
import { Icon, type IconName } from "./Icon";
import { Press } from "./Press";

/** `top`: the first thing on a sheet, so it starts where every other sheet starts. */
export function Section({ title, note, top, children }: { title?: string; note?: string; top?: boolean; children: ReactNode }) {
  const c = useColors();
  return (
    <View style={{ marginTop: top ? 0 : space.xl }}>
      {title ? (
        <Text style={[t.headline, { color: c.ink, marginBottom: space.s }]} accessibilityRole="header">
          {title}
        </Text>
      ) : null}
      <View style={{ borderRadius: radius.l, overflow: "hidden", backgroundColor: c.cell }}>{children}</View>
      {note ? <Text style={[t.small, { color: c.inkSoft, marginTop: space.s }]}>{note}</Text> : null}
    </View>
  );
}

export function Row({ icon, title, detail, onPress, end, danger, first, role }: { icon?: IconName; role?: "radio"; title: string; detail?: string; onPress?: () => void; end?: "forward" | "check" | ReactNode; danger?: boolean; first?: boolean }) {
  const c = useColors();
  const color = danger ? c.red : c.ink;
  const inside = (
    <View style={[styles.row, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line }]}>
      {icon ? <Icon name={icon} size={21} color={danger ? c.red : c.blue} /> : null}
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[t.body, { color }]}>{title}</Text>
        {detail ? <Text style={[t.small, { color: c.inkSoft }]}>{detail}</Text> : null}
      </View>
      {end === "forward" ? <Icon name="forward" size={15} color={c.inkSoft} /> : end === "check" ? <Icon name="check" size={17} color={c.blue} /> : end}
    </View>
  );
  if (!onPress) return <View accessible>{inside}</View>;
  return (
    <Press onPress={onPress} label={detail ? `${title}. ${detail}` : title} scale={1} pressedColor={c.cellPressed} role={role} state={role === "radio" ? { checked: end === "check" } : end === "check" ? { selected: true } : undefined}>
      {inside}
    </Press>
  );
}

/** A row with the phone's own switch. Screen readers get one thing: the switch, with the words of the whole row. */
export function SwitchRow({ title, detail, value, onChange, disabled, first, testID }: { title: string; detail: string; value: boolean; onChange: (on: boolean) => void; disabled?: boolean; first?: boolean; testID?: string }) {
  const c = useColors();
  return (
    <View style={[styles.row, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line }]}>
      <View style={{ flex: 1, gap: 2 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Text style={[t.body, { color: c.ink }]}>{title}</Text>
        <Text style={[t.small, { color: c.inkSoft }]}>{detail}</Text>
      </View>
      <Switch
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        accessibilityLabel={`${title}. ${detail}`}
        testID={testID}
        // The phone's switch puts itself at the top of a row otherwise.
        style={{ alignSelf: "center" }}
        trackColor={Platform.OS === "android" ? { true: c.blue, false: c.line } : { true: c.blue }}
        thumbColor={Platform.OS === "android" ? (value ? c.onBlue : c.inkSoft) : undefined}
      />
    </View>
  );
}

const styles = StyleSheet.create({ row: { flexDirection: "row", alignItems: "center", gap: space.m, minHeight: 56, paddingHorizontal: space.l, paddingVertical: space.m } });
