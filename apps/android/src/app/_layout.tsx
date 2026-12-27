import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { useColorScheme } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { PaperProvider } from "react-native-paper";
import { follow } from "@/lib/line";
import { server } from "@/lib/server";
import { dark, light } from "@/lib/theme";

export default function Layout() {
  const theme = useColorScheme() === "light" ? light : dark;
  const at = server.use();
  const signedIn = at !== undefined;
  useEffect(() => (at === undefined ? undefined : follow()), [at]);
  return (
    <GestureHandlerRootView
      style={{ flex: 1, backgroundColor: theme.colors.background }}
    >
      <KeyboardProvider>
        <PaperProvider theme={theme}>
          <StatusBar style={theme.dark ? "light" : "dark"} />
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: theme.colors.background },
            }}
          >
            <Stack.Protected guard={signedIn}>
              <Stack.Screen name="(tabs)" />
              <Stack.Screen name="chat/[id]" />
              <Stack.Screen name="project/[id]" />
              <Stack.Screen name="studio/[id]" />
            </Stack.Protected>
            <Stack.Protected guard={!signedIn}>
              <Stack.Screen name="connect" />
            </Stack.Protected>
          </Stack>
        </PaperProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
}
