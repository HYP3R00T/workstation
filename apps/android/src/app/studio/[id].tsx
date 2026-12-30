// A studio as the computer shows it: Workstation's page on that studio.
import type { Session } from "@workstation/protocol";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { ActivityIndicator, Appbar, Text } from "react-native-paper";
import { Page } from "@/components/Page";
import { studios } from "@/lib/line";
import { origin, request, server } from "@/lib/server";
import { hold } from "@/lib/way";

export default function Studio() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const studio = studios.use()?.find((item) => item.id === id);
  const at = server.use();
  const address = origin.use();
  const [session, setSession] = useState<string>();
  const [problem, setProblem] = useState<string>();
  // Another address would load the page anew.
  useEffect(hold, []);
  useEffect(() => {
    void request<Session>("GET", "/api/session").then((answer) =>
      answer.ok ? setSession(answer.value.id) : setProblem(answer.problem),
    );
  }, []);
  return (
    <View style={styles.page}>
      <Appbar.Header>
        <Appbar.BackAction onPress={() => router.back()} />
        <Appbar.Content title={studio?.name ?? "Studio"} />
      </Appbar.Header>
      {problem !== undefined ? (
        <Text style={styles.problem}>{problem}</Text>
      ) : at === undefined || session === undefined ? (
        <ActivityIndicator style={styles.loading} />
      ) : (
        <Page
          key={address}
          origin={address}
          path={`/#/studios/${encodeURIComponent(id)}/`}
          before={sharedKey(address, session, at.key)}
        />
      )}
    </View>
  );
}

/**
 * Gives Workstation's page this app's key, where it keeps its own (apps/web/src/lib/page-key.ts). A studio's own pages
 * are frames inside it, and never get the key.
 */
const sharedKey = (origin: string, session: string, key: string) => `
if (window.top === window && location.origin === ${JSON.stringify(origin)})
  localStorage.setItem("workstation.page", ${JSON.stringify(
    JSON.stringify({ session, key, held: true }),
  )});
true;`;

const styles = StyleSheet.create({
  page: { flex: 1 },
  loading: { marginTop: 64 },
  problem: { padding: 16 },
});
