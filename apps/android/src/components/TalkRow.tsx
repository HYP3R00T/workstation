// One project or conversation in a list: its picture, name, what it does, and when it was last used.
import type { ReactElement } from "react";
import { StyleSheet, View } from "react-native";
import {
  ActivityIndicator,
  Text,
  TouchableRipple,
  useTheme,
} from "react-native-paper";
import { type State, stateWords } from "@/lib/places";
import { when } from "@/lib/words";

export function TalkRow({
  picture,
  name,
  line,
  state,
  count = 1,
  at,
  now,
  onPress,
}: {
  picture: ReactElement;
  name: string;
  /** Shown while it does nothing. */
  line?: string | undefined;
  state: State;
  count?: number;
  at: number | undefined;
  now: number;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const words = stateWords(state, count) ?? line;
  const color =
    state === "failed"
      ? colors.error
      : state === "needs-you"
        ? colors.primary
        : colors.onSurfaceVariant;
  return (
    <TouchableRipple onPress={onPress} accessibilityRole="button">
      <View style={styles.row}>
        {picture}
        <View style={styles.words}>
          <Text variant="bodyLarge" numberOfLines={1}>
            {name}
          </Text>
          {words === undefined ? null : (
            <Text variant="bodyMedium" numberOfLines={1} style={{ color }}>
              {words}
            </Text>
          )}
        </View>
        <View style={styles.end}>
          {at === undefined ? null : (
            <Text
              variant="labelSmall"
              style={{ color: colors.onSurfaceVariant }}
            >
              {when(at, now)}
            </Text>
          )}
          {state === "working" ? <ActivityIndicator size={14} /> : null}
          {state === "needs-you" ? (
            <View style={[styles.count, { backgroundColor: colors.primary }]}>
              <Text variant="labelSmall" style={{ color: colors.onPrimary }}>
                {count}
              </Text>
            </View>
          ) : null}
        </View>
      </View>
    </TouchableRipple>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
    minHeight: 72,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  words: { flex: 1 },
  end: { alignItems: "flex-end", gap: 6, minWidth: 40 },
  count: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 6,
    alignItems: "center",
    justifyContent: "center",
  },
});
