// How long the video may get. Off: as long as what was said needs, without the mistakes, the repeats and the silence. On: only the best part stays.
import * as Haptics from "expo-haptics";
import { useRef, useState, type ComponentRef } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";

import { useStore } from "@/hooks/useStore";
import { clock } from "@/lib/progress";
import { LENGTHS, LONGEST, SHORTEST, settings } from "@/lib/settings";
import { HIT, radius, space, type as t, useColors } from "@/theme";
import { Press } from "./Press";
import { SwitchRow } from "./Rows";

const choose = (most: number) => settings.set((s) => ({ ...s, most }));
const allowed = (n: number) => n >= SHORTEST && n <= LONGEST;

/** `seconds`: how long the recording is. */
export function LengthRows({ seconds }: { seconds: number }) {
  const { most, short } = useStore(settings);
  /** What stands in the field for a length of their own. null: one of the others is chosen. */
  const [typed, setTyped] = useState<string | null>(LENGTHS.includes(most) ? null : String(most));
  /** The keyboard only comes by itself right after "Custom" was pressed, not whenever the page opens. */
  const [fresh, setFresh] = useState(false);
  const own = typed !== null;
  const wrong = own && !allowed(Number(typed));
  const pick = (n: number) => {
    if (own || n !== most) void Haptics.selectionAsync();
    setTyped(null);
    choose(n);
  };
  const detail = !short
    ? "Off: as long as it needs. Mistakes, repeats, “ums” and silence are cut out anyway."
    : wrong
      ? `Type a number from ${SHORTEST} to ${LONGEST}.`
      : seconds <= most
        ? `Your recording is ${clock(seconds)}, so it fits already.`
        : `Your ${clock(seconds)} become ${most} seconds at most. Only the best part stays.`;
  return (
    <>
      <SwitchRow first title="Set a length" detail={detail} value={short} onChange={(on) => settings.set((s) => ({ ...s, short: on }))} testID="length" />
      {short ? (
        <View style={styles.all}>
          <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel="Seconds">
            {LENGTHS.map((n) => (
              <Choice key={n} title={`${n} s`} label={`${n} seconds`} on={!own && n === most} onPress={() => pick(n)} />
            ))}
            <Choice
              title="Custom"
              label="Custom, type the seconds yourself"
              on={own}
              onPress={() => {
                if (own) return;
                void Haptics.selectionAsync();
                setFresh(true);
                setTyped(String(most));
              }}
            />
          </View>
          {own ? <Field value={typed} onChange={setTyped} most={most} focus={fresh} /> : null}
        </View>
      ) : null}
    </>
  );
}

function Choice({ title, label, on, onPress }: { title: string; label: string; on: boolean; onPress: () => void }) {
  const c = useColors();
  return (
    <View style={styles.each}>
      <Press role="radio" state={{ checked: on }} label={label} onPress={onPress} style={[styles.pick, { backgroundColor: on ? c.blue : c.sheet }]} testID={`length-${title}`}>
        <Text style={[t.headline, { color: on ? c.onBlue : c.ink, fontVariant: ["tabular-nums"] }]} maxFontSizeMultiplier={1.3} numberOfLines={1}>
          {title}
        </Text>
      </Press>
    </View>
  );
}

/** The seconds, typed in. Every number that is allowed counts at once, so nobody has to press Done first. */
function Field({ value, onChange, most, focus }: { value: string; onChange: (text: string) => void; most: number; focus: boolean }) {
  const c = useColors();
  const field = useRef<ComponentRef<typeof TextInput>>(null);
  return (
    <Press label={`${value || "No"} seconds. Change`} onPress={() => field.current?.focus()} scale={1} style={[styles.field, { backgroundColor: c.sheet }]}>
      <Text style={[t.body, { color: c.ink, flex: 1 }]}>Seconds</Text>
      <TextInput
        ref={field}
        value={value}
        onChangeText={(text) => {
          const digits = text.replace(/\D/g, "").slice(0, 3);
          onChange(digits);
          if (allowed(Number(digits))) choose(Number(digits));
        }}
        // Left with a number that can't be: the nearest one that can. Left empty: the last good one.
        onEndEditing={() => {
          const n = value ? Math.min(LONGEST, Math.max(SHORTEST, Number(value))) : most;
          onChange(String(n));
          choose(n);
        }}
        autoFocus={focus}
        selectTextOnFocus
        keyboardType="number-pad"
        returnKeyType="done"
        inputAccessoryViewButtonLabel="Done"
        maxLength={3}
        placeholder={`${SHORTEST} to ${LONGEST}`}
        placeholderTextColor={c.inkSoft}
        accessibilityLabel={`Seconds, from ${SHORTEST} to ${LONGEST}`}
        style={[t.headline, styles.number, { color: c.ink }]}
        maxFontSizeMultiplier={1.3}
        testID="length-own"
      />
    </Press>
  );
}

const styles = StyleSheet.create({
  all: { paddingHorizontal: space.l, paddingBottom: space.l, gap: space.s },
  row: { flexDirection: "row", flexWrap: "wrap", gap: space.s },
  each: { flexGrow: 1, flexBasis: "30%" },
  pick: { minHeight: HIT, borderRadius: radius.s, alignItems: "center", justifyContent: "center" },
  field: { flexDirection: "row", alignItems: "center", gap: space.m, minHeight: HIT, borderRadius: radius.s, paddingHorizontal: space.m },
  number: { minWidth: 90, minHeight: HIT, textAlign: "right", fontVariant: ["tabular-nums"], lineHeight: undefined },
});
