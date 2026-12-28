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
  Dialog,
  Menu,
  Portal,
  Snackbar,
  Text,
  TouchableRipple,
  useTheme,
} from "react-native-paper";
import { Badge } from "@/components/Badge";
import { Face } from "@/components/Face";
import { LineState } from "@/components/LineState";
import { QuestionSheet } from "@/components/QuestionSheet";
import { TalkRow } from "@/components/TalkRow";
import { hostOf } from "@/lib/address";
import { workspace } from "@/lib/line";
import { leadOf } from "@/lib/open";
import { nameOf, stateOf, stateOfAll, talksIn, waiting } from "@/lib/places";
import { call, forgetServer, server } from "@/lib/server";
import { useNow } from "@/lib/use-now";

/** How many conversations without a project Home lists. */
const LOOSE = 5;

const openChat = (id: number) =>
  router.push({ pathname: "/chat/[id]", params: { id } });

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
          <Loose now={now} />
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

/** The newest conversations outside every project. */
function Loose({ now }: { now: number }) {
  const all = workspace.use();
  const { colors } = useTheme();
  const talks =
    all === undefined ? [] : talksIn(all, undefined).slice(0, LOOSE);
  if (talks.length === 0) return null;
  return (
    <>
      <Text
        variant="titleSmall"
        style={[styles.section, { color: colors.onSurfaceVariant }]}
      >
        No project
      </Text>
      {talks.map((item) => (
        <TalkRow
          key={item.id}
          picture={<Badge />}
          name={item.title}
          line={item.lastAnswer?.text}
          state={stateOf(item)}
          at={item.updatedAt}
          now={now}
          onPress={() => openChat(item.id)}
        />
      ))}
    </>
  );
}

/** Which computer this is, and the way to leave it. */
function Account() {
  const at = server.use();
  const [open, setOpen] = useState(false);
  const [asks, setAsks] = useState(false);
  const leave = async () => {
    // Core ends the sign-in. When it cannot be reached, it still ends here, and the computer can end it later.
    await call("POST", "/api/logout");
    forgetServer("This phone is signed out.");
  };
  return (
    <>
      <Menu
        visible={open}
        onDismiss={() => setOpen(false)}
        anchorPosition="bottom"
        anchor={
          <Appbar.Action
            icon="dots-vertical"
            accessibilityLabel="More"
            onPress={() => setOpen(true)}
          />
        }
      >
        <Menu.Item
          leadingIcon="logout"
          title="Sign out"
          onPress={() => {
            setOpen(false);
            setAsks(true);
          }}
        />
      </Menu>
      <Portal>
        <Dialog visible={asks} onDismiss={() => setAsks(false)}>
          <Dialog.Title>Sign out?</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">
              This phone leaves {at === undefined ? "" : hostOf(at.origin)}. To
              come back, you allow it on the computer again.
            </Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setAsks(false)}>Cancel</Button>
            <Button onPress={() => void leave()}>Sign out</Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </>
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
