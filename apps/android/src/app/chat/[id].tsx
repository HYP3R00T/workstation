// A conversation: with Athena, a project's Lead, or any other agent.
import type { Item, Page, QuestionInfo } from "@workstation/protocol";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useMemo, useRef, useState } from "react";
import { FlatList, StyleSheet, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import {
  ActivityIndicator,
  Appbar,
  HelperText,
  IconButton,
  Text,
  TextInput,
  useTheme,
} from "react-native-paper";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Badge } from "@/components/Badge";
import { Face } from "@/components/Face";
import { LineState } from "@/components/LineState";
import { QuestionSheet } from "@/components/QuestionSheet";
import { Answer, AskCard, Queued, RowView, Sending } from "@/components/Rows";
import { merged, withOlder } from "@/lib/chat";
import { chat, watch, workspace } from "@/lib/line";
import { outbox, send } from "@/lib/outbox";
import { nameOf, projectOf, roleOf } from "@/lib/places";
import { rowsOf } from "@/lib/rows";
import { call, request } from "@/lib/server";

/** What was written and not sent, by conversation, until the app ends. */
const drafts = new Map<number, string>();

export default function ChatScreen() {
  const { id: named, write } = useLocalSearchParams<{
    id: string;
    write?: string;
  }>();
  const id = Number(named);
  const all = workspace.use();
  const now = chat.use();
  const shown = now?.id === id ? now : undefined;
  const leaving = outbox.use().filter((item) => item.conversationId === id);
  const [asking, setAsking] = useState<QuestionInfo>();
  const [problem, setProblem] = useState<string>();
  const loading = useRef(false);

  // Also when coming back to it from another conversation.
  useFocusEffect(useCallback(() => watch(id), [id]));

  const rows = useMemo(
    () =>
      shown === undefined ? [] : rowsOf(shown.items, shown.live).reverse(),
    [shown],
  );
  const questions = (all?.questions ?? []).filter(
    (item) => item.conversationId === id && item.state !== "resolved",
  );
  const project = all === undefined ? undefined : projectOf(all, id);
  const name = all === undefined ? "" : nameOf(all, id);
  const role = all === undefined ? undefined : roleOf(all, id);

  const older = async () => {
    if (shown?.before === undefined || loading.current) return;
    loading.current = true;
    const page = await request<Page>(
      "GET",
      `/api/conversations/${id}/messages?before=${shown.before}&limit=30`,
    );
    loading.current = false;
    const current = chat.get();
    if (page.ok && current?.id === id) chat.set(withOlder(current, page.value));
  };
  const whole = async (item: number) => {
    const full = await request<Item>(
      "GET",
      `/api/conversations/${id}/messages/${item}`,
    );
    const current = chat.get();
    if (full.ok && current?.id === id)
      chat.set({ ...current, items: merged(current.items, [full.value]) });
    else if (!full.ok) setProblem(full.problem);
  };

  return (
    <View style={styles.page}>
      <Appbar.Header elevated>
        <Appbar.BackAction onPress={() => router.back()} />
        {id === all?.coordinator ? (
          <Face size={36} />
        ) : (
          <Badge project={project} size={36} />
        )}
        <Appbar.Content
          style={styles.name}
          title={
            <View>
              <Text variant="titleMedium" numberOfLines={1}>
                {name}
              </Text>
              {role === undefined ? null : (
                <Text variant="bodySmall" numberOfLines={1}>
                  {role}
                </Text>
              )}
            </View>
          }
        />
        {role === "Lead" && project !== undefined ? (
          <Appbar.Action
            icon="forum-outline"
            accessibilityLabel="Conversations of this project"
            onPress={() =>
              router.push({
                pathname: "/project/[id]",
                params: { id: project.id },
              })
            }
          />
        ) : null}
      </Appbar.Header>
      <LineState />
      <KeyboardAvoidingView behavior="padding" style={styles.page}>
        {shown === undefined ? (
          <View style={styles.page}>
            <ActivityIndicator style={styles.loading} />
          </View>
        ) : (
          <FlatList
            inverted
            data={rows}
            keyExtractor={(row) => row.id}
            renderItem={({ item }) => (
              <RowView row={item} onWhole={(cut) => void whole(cut)} />
            )}
            contentContainerStyle={styles.rows}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            onEndReached={() => void older()}
            // The list stands on its head, so this is its end: what goes on now.
            ListHeaderComponent={
              <View style={styles.now}>
                {shown.text === undefined || shown.text.text === "" ? null : (
                  <Answer text={shown.text.text} />
                )}
                <Queued queued={shown.live.queued} />
                {leaving.map((item) => (
                  <Sending key={item.clientId} item={item} />
                ))}
                {questions.map((info) => (
                  <AskCard
                    key={info.key}
                    title={info.title}
                    saved={info.state === "saved"}
                    onPress={() => setAsking(info)}
                  />
                ))}
              </View>
            }
          />
        )}
        {problem === undefined ? null : (
          <HelperText type="error">{problem}</HelperText>
        )}
        <Composer
          id={id}
          name={name}
          focus={write === "1"}
          busy={shown?.live.busy === true}
          onStop={() =>
            void call("POST", `/api/conversations/${id}/stop`).then(setProblem)
          }
        />
      </KeyboardAvoidingView>
      <QuestionSheet
        info={asking}
        from={name}
        onClose={() => setAsking(undefined)}
      />
    </View>
  );
}

function Composer({
  id,
  name,
  focus,
  busy,
  onStop,
}: {
  id: number;
  name: string;
  focus: boolean;
  busy: boolean;
  onStop: () => void;
}) {
  const { colors } = useTheme();
  const { bottom } = useSafeAreaInsets();
  const [text, setText] = useState(() => drafts.get(id) ?? "");
  const change = (next: string) => {
    setText(next);
    drafts.set(id, next);
  };
  const said = text.trim();
  return (
    <View style={[styles.composer, { paddingBottom: bottom + 8 }]}>
      <TextInput
        mode="flat"
        dense
        multiline
        autoFocus={focus}
        accessibilityLabel="Message"
        placeholder={name === "" ? "Message" : `Message ${name}`}
        value={text}
        onChangeText={change}
        underlineColor="transparent"
        activeUnderlineColor="transparent"
        selectionColor={colors.primary}
        style={[styles.input, { backgroundColor: colors.elevation.level3 }]}
      />
      {busy && said === "" ? (
        <IconButton
          mode="contained-tonal"
          size={24}
          icon="stop"
          accessibilityLabel="Stop"
          onPress={onStop}
        />
      ) : (
        <IconButton
          mode="contained"
          size={24}
          icon="arrow-up"
          accessibilityLabel="Send"
          disabled={said === ""}
          onPress={() => {
            send(id, said);
            change("");
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  name: { marginLeft: 12 },
  loading: { marginTop: 64 },
  rows: { padding: 16, gap: 12 },
  now: { gap: 12 },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    paddingLeft: 16,
    paddingRight: 8,
    paddingTop: 8,
  },
  input: {
    flex: 1,
    maxHeight: 160,
    borderRadius: 28,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
  },
});
