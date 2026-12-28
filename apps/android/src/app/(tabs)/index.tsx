// Home: Athena, what needs the owner, and the projects.
import type { QuestionInfo } from "@workstation/protocol";
import { router } from "expo-router";
import { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import {
  ActivityIndicator,
  Appbar,
  Button,
  Card,
  Portal,
  Snackbar,
  Text,
  TouchableRipple,
  useTheme,
} from "react-native-paper";
import { Account } from "@/components/Account";
import { Badge } from "@/components/Badge";
import { Face } from "@/components/Face";
import { LineState } from "@/components/LineState";
import { LooseTalks } from "@/components/LooseTalks";
import { QuestionSheet } from "@/components/QuestionSheet";
import { TalkRow } from "@/components/TalkRow";
import { workspace } from "@/lib/line";
import { leadOf, openChat } from "@/lib/open";
import { nameOf, stateOfAll, talksIn, waiting } from "@/lib/places";
import { useNow } from "@/lib/use-now";

export default function Home() {
  const all = workspace.use();
  const { colors } = useTheme();
  const now = useNow(30_000);
  const [asking, setAsking] = useState<QuestionInfo>();
  const [problem, setProblem] = useState<string>();

  return (
    <View style={styles.page}>
      <Appbar.Header>
        <Appbar.Content title="Workstation" titleStyle={styles.title} />
        <Account />
      </Appbar.Header>
      <LineState />
      {all === undefined ? (
        <ActivityIndicator style={styles.loading} />
      ) : (
        <ScrollView contentContainerStyle={styles.inside}>
          <TouchableRipple
            borderless
            accessibilityRole="button"
            style={[styles.ask, { backgroundColor: colors.elevation.level3 }]}
            onPress={() =>
              router.push({
                pathname: "/chat/[id]",
                params: { id: all.coordinator, write: "1" },
              })
            }
          >
            <View style={styles.askInside}>
              <Face size={32} />
              <Text
                variant="bodyLarge"
                style={{ color: colors.onSurfaceVariant }}
              >
                Ask {all.profile.name}
              </Text>
            </View>
          </TouchableRipple>

          {waiting(all).map((info) => (
            <Card
              key={info.key}
              mode="contained"
              style={[
                styles.card,
                { backgroundColor: colors.secondaryContainer },
              ]}
            >
              <Card.Content style={styles.cardInside}>
                <Text
                  variant="labelLarge"
                  style={{ color: colors.onSecondaryContainer }}
                >
                  {info.projectName ?? nameOf(all, info.conversationId)} needs
                  you
                </Text>
                <Text
                  variant="titleMedium"
                  style={{ color: colors.onSecondaryContainer }}
                >
                  {info.title}
                </Text>
              </Card.Content>
              <Card.Actions>
                <Button
                  mode="text"
                  onPress={() => openChat(info.conversationId)}
                >
                  Read the chat
                </Button>
                <Button mode="contained" onPress={() => setAsking(info)}>
                  Answer
                </Button>
              </Card.Actions>
            </Card>
          ))}

          <Text
            variant="titleSmall"
            style={[styles.section, { color: colors.onSurfaceVariant }]}
          >
            Projects
          </Text>
          {all.projects.length === 0 ? (
            <Text style={styles.section}>
              There are none yet. Make one on your computer.
            </Text>
          ) : null}
          {all.projects.map((project) => {
            const lead = all.conversations.find(
              (item) => item.id === project.coordinator,
            );
            const talks = [
              ...(lead === undefined ? [] : [lead]),
              ...talksIn(all, project.id),
            ];
            return (
              <TalkRow
                key={project.id}
                picture={<Badge project={project} />}
                name={project.name}
                line={lead?.lastAnswer?.text}
                {...stateOfAll(talks)}
                at={
                  talks.length === 0
                    ? undefined
                    : Math.max(...talks.map((item) => item.updatedAt))
                }
                now={now}
                onPress={() =>
                  void leadOf(project).then((found) =>
                    "id" in found
                      ? openChat(found.id)
                      : setProblem(found.problem),
                  )
                }
              />
            );
          })}
          <LooseTalks now={now} />
        </ScrollView>
      )}
      <QuestionSheet
        info={asking}
        from={
          all === undefined || asking === undefined
            ? ""
            : (asking.projectName ?? nameOf(all, asking.conversationId))
        }
        onClose={() => setAsking(undefined)}
      />
      <Portal>
        <Snackbar
          visible={problem !== undefined}
          onDismiss={() => setProblem(undefined)}
        >
          {problem ?? ""}
        </Snackbar>
      </Portal>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  title: { fontSize: 24 },
  loading: { marginTop: 64 },
  inside: { paddingBottom: 24 },
  ask: { marginHorizontal: 16, marginVertical: 8, borderRadius: 28 },
  askInside: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 56,
    paddingHorizontal: 12,
  },
  card: { marginHorizontal: 16, marginVertical: 8 },
  cardInside: { gap: 4 },
  section: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 4 },
});
