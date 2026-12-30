// Scans the QR code that Workstation shows on the computer, with the app's own camera.
import type { ConnectLink } from "@workstation/protocol/connect-link";
import * as Linking from "expo-linking";
import { StatusBar } from "expo-status-bar";
import { useEffect, useRef, useState } from "react";
import { AppState, StyleSheet, View } from "react-native";
import { Button, Surface, Text, useTheme } from "react-native-paper";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { readLink } from "@/lib/links";
import { phone } from "@/lib/phone";
import { CodeCamera } from "./CodeCamera";
import { Setup } from "./Setup";

export function Scan({
  onLink,
  onCancel,
}: {
  onLink: (link: ConnectLink) => void;
  onCancel: () => void;
}) {
  const { top, bottom } = useSafeAreaInsets();
  const { colors } = useTheme();
  const [problem, setProblem] = useState<string>();
  const found = useRef(false);
  const read = (text: string) => {
    if (found.current) return;
    const said = readLink(text);
    if ("problem" in said) return setProblem(said.problem);
    found.current = true;
    onLink(said.link);
  };
  return (
    <View style={styles.page}>
      <StatusBar style="light" />
      <CodeCamera
        style={StyleSheet.absoluteFill}
        onCode={({ nativeEvent }) => read(nativeEvent.text)}
        onProblem={({ nativeEvent: { text } }) => {
          if (text !== undefined) console.warn(`camera: ${text}`);
          setProblem(
            text === undefined
              ? undefined
              : `The camera does not open. ${text}`,
          );
        }}
      />
      <View style={[styles.middle, { paddingTop: top }]} pointerEvents="none">
        <View style={styles.frame} />
      </View>
      <Surface
        style={[
          styles.words,
          { backgroundColor: colors.surface, paddingBottom: bottom + 16 },
        ]}
      >
        <Text variant="titleLarge" accessibilityRole="header">
          Scan the code
        </Text>
        <Text
          accessibilityLiveRegion="polite"
          variant="bodyMedium"
          style={{
            color:
              problem === undefined ? colors.onSurfaceVariant : colors.error,
          }}
        >
          {problem ?? "Point the camera at the code on your computer."}
        </Text>
        <Button mode="contained-tonal" onPress={onCancel}>
          Cancel
        </Button>
      </Surface>
    </View>
  );
}

/** The person said no to the camera, now or earlier. */
export function NoCamera({
  blocked,
  onAsk,
  onAllowed,
  onType,
  onBack,
}: {
  /** Android asks no more: only its settings can allow it. */
  blocked: boolean;
  onAsk: () => void;
  onAllowed: () => void;
  onType: () => void;
  onBack: () => void;
}) {
  // Allowed in the settings meanwhile.
  useEffect(() => {
    const coming = AppState.addEventListener("change", async (state) => {
      if (state === "active" && (await phone.hasCamera())) onAllowed();
    });
    return () => coming.remove();
  }, [onAllowed]);
  return (
    <Setup
      title="Scanning needs the camera"
      text={`The app reads the code on this phone and keeps no picture. ${
        blocked
          ? "In the settings, open Permissions, Camera and allow it."
          : "Android can also allow it for one time only."
      }`}
      onBack={onBack}
      buttons={
        <>
          <Button
            mode="contained"
            onPress={blocked ? () => void Linking.openSettings() : onAsk}
          >
            {blocked ? "Open settings" : "Allow the camera"}
          </Button>
          <Button onPress={onType}>Type the address instead</Button>
        </>
      }
    />
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: "#000" },
  middle: { flex: 1, alignItems: "center", justifyContent: "center" },
  frame: {
    width: "70%",
    maxWidth: 320,
    aspectRatio: 1,
    borderRadius: 28,
    borderWidth: 3,
    borderColor: "#fff",
  },
  words: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 24,
    paddingTop: 24,
    gap: 12,
  },
});
