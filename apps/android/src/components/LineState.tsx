// Says so when what is on screen may be old, or the app cannot follow this Workstation.
import { StyleSheet, View } from "react-native";
import { ActivityIndicator, Icon, Text, useTheme } from "react-native-paper";
import { status } from "@/lib/line";

export function LineState() {
  const now = status.use();
  const { colors } = useTheme();
  if (now === "live" || now === "connecting") return null;
  const away = now === "away";
  return (
    <View
      accessibilityLiveRegion="polite"
      style={[styles.bar, { backgroundColor: colors.elevation.level3 }]}
    >
      {away ? (
        <ActivityIndicator size={16} />
      ) : (
        <Icon source="update" size={18} color={colors.error} />
      )}
      <Text variant="bodyMedium" style={styles.words}>
        {away
          ? "Your computer does not answer. Trying again…"
          : "This app and Workstation have versions that do not fit. Update both."}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginHorizontal: 16,
    marginVertical: 8,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 12,
  },
  words: { flex: 1 },
});
