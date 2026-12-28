// A project's or conversation's round picture.
import type { Project } from "@workstation/protocol";
import { StyleSheet, View } from "react-native";
import { Icon, Text, useTheme } from "react-native-paper";
import { drawn } from "./icons";

export function Badge({
  project,
  icon = "chat-outline",
  size = 40,
}: {
  project?: Project | undefined;
  /** Without a project. */
  icon?: string;
  size?: number;
}) {
  const { colors } = useTheme();
  const shows = project === undefined ? { icon } : drawn(project);
  return (
    <View
      style={[
        styles.badge,
        {
          width: size,
          height: size,
          borderRadius: size,
          backgroundColor: colors.secondaryContainer,
        },
      ]}
    >
      {"emoji" in shows ? (
        <Text style={{ fontSize: size * 0.45 }}>{shows.emoji}</Text>
      ) : (
        <Icon
          source={shows.icon}
          size={size * 0.55}
          color={colors.onSecondaryContainer}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { alignItems: "center", justifyContent: "center" },
});
