import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { useColorScheme } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { PaperProvider } from "react-native-paper";
import { AnotherComputer } from "@/components/AnotherComputer";
import { follow } from "@/lib/line";
import { server } from "@/lib/server";
import { dark, light } from "@/lib/theme";

export default function Layout() {
  const theme = useColorScheme() === "light" ? light : dark;
  // The rest of it changes when the computer has another address, and the line goes on then.
  const key = server.use()?.key;
  const signedIn = key !== undefined;
  useEffect(() => (key === undefined ? undefined : follow()), [key]);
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
          {signedIn ? <AnotherComputer /> : null}
        </PaperProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
}
