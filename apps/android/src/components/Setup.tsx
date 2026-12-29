// The frame of each step that connects this phone: a title, what to do, and its buttons at the foot.
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { IconButton, Text, useTheme } from "react-native-paper";
import { useSafeAreaInsets } from "react-native-safe-area-context";

export function Setup({
  lead,
  title,
  text,
  onBack,
  children,
  buttons,
}: {
  /** Above the title. */
  lead?: ReactNode;
  title: string;
  text?: string | undefined;
  onBack?: () => void;
  children?: ReactNode;
  buttons: ReactNode;
}) {
  const { top, bottom } = useSafeAreaInsets();
  const { colors } = useTheme();
  return (
    <View
      style={[styles.page, { paddingTop: top, paddingBottom: bottom + 16 }]}
    >
      <KeyboardAwareScrollView
        bottomOffset={24}
        keyboardShouldPersistTaps="handled"
        style={styles.scroll}
        contentContainerStyle={styles.content}
      >
        {onBack === undefined ? null : (
          <IconButton
            icon="arrow-left"
            accessibilityLabel="Back"
            style={styles.back}
            onPress={onBack}
          />
        )}
        {lead}
        <Text variant="headlineMedium" accessibilityRole="header">
          {title}
        </Text>
        {text === undefined ? null : (
          <Text variant="bodyLarge" style={{ color: colors.onSurfaceVariant }}>
            {text}
          </Text>
        )}
        {children}
      </KeyboardAwareScrollView>
      <View style={styles.buttons}>{buttons}</View>
    </View>
  );
}

/** One of several things to do or to check, with its number. */
export function Step({
  number,
  title,
  text,
  code,
  children,
}: {
  number: number;
  title: string;
  text: string;
  /** A command for the computer. */
  code?: string | undefined;
  children?: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.step}>
      <View
        style={[styles.number, { backgroundColor: colors.secondaryContainer }]}
      >
        <Text
          variant="labelLarge"
          style={{ color: colors.onSecondaryContainer }}
        >
          {number}
        </Text>
      </View>
      <View style={styles.words}>
        <Text variant="titleMedium">{title}</Text>
        <Text variant="bodyMedium" style={{ color: colors.onSurfaceVariant }}>
          {text}
        </Text>
        {code === undefined ? null : (
          <Text
            selectable
            style={[styles.code, { backgroundColor: colors.elevation.level3 }]}
          >
            {code}
          </Text>
        )}
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, width: "100%", maxWidth: 480, alignSelf: "center" },
  scroll: { flex: 1 },
  content: {
    paddingHorizontal: 24,
    paddingTop: 24,
    paddingBottom: 16,
    gap: 20,
  },
  back: { marginLeft: -12, marginBottom: -8 },
  buttons: { paddingHorizontal: 24, paddingTop: 8, gap: 8 },
  step: { flexDirection: "row", gap: 16 },
  number: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  words: { flex: 1, gap: 4, paddingTop: 4 },
  code: {
    fontFamily: "monospace",
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    marginTop: 4,
  },
});
