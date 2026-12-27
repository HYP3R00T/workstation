// A question an agent asks, with its answer. Core has it once: answered here, it is gone on the computer too.
import type { AskAnswer, QuestionInfo } from "@workstation/protocol";
import { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import {
  Button,
  HelperText,
  Text,
  TextInput,
  useTheme,
} from "react-native-paper";
import { answerFrom, empty } from "@/lib/answer";
import { call } from "@/lib/server";
import { Choices, Form, YesNo } from "./Fields";
import { Sheet } from "./Sheet";

export function QuestionSheet({
  info,
  from,
  onClose,
}: {
  /** Undefined: closed. */
  info: QuestionInfo | undefined;
  /** Who asks. */
  from: string;
  onClose: () => void;
}) {
  return (
    <Sheet open={info !== undefined} onClose={onClose}>
      {info === undefined ? null : (
        <Question key={info.key} info={info} from={from} onClose={onClose} />
      )}
    </Sheet>
  );
}

function Question({
  info: { question, conversationId, callId },
  from,
  onClose,
}: {
  info: QuestionInfo;
  from: string;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const [filled, setFilled] = useState(() => empty(question));
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string>();
  const set = (next: Partial<typeof filled>) =>
    setFilled((now) => ({ ...now, ...next }));
  const value = answerFrom(question, filled);
  const secret = question.kind === "secret";

  const post = async (path: string, body: unknown) => {
    setSending(true);
    setProblem(undefined);
    const failed = await call(
      "POST",
      `/api/conversations/${conversationId}/${path}`,
      body,
    );
    setSending(false);
    if (failed === undefined) onClose();
    else setProblem(failed);
  };
  const reply = (answer: AskAnswer) => post("answer", { callId, answer });
  const later = () =>
    post(`asks/${encodeURIComponent(callId)}/save`, { saved: true });

  return (
    <>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.inside}
        keyboardShouldPersistTaps="handled"
      >
        <Text variant="labelLarge" style={{ color: colors.primary }}>
          {from} asks
        </Text>
        <Text variant="titleLarge" accessibilityRole="header">
          {question.title}
        </Text>
        {question.message === undefined ? null : (
          <Text variant="bodyMedium" style={{ color: colors.onSurfaceVariant }}>
            {question.message}
          </Text>
        )}
        {question.revision === undefined ? null : (
          <Text variant="bodySmall" style={{ color: colors.onSurfaceVariant }}>
            An approval covers revision {question.revision} only.
          </Text>
        )}
        {question.kind === "single" || question.kind === "multi" ? (
          <View>
            <Choices
              options={question.options ?? []}
              many={question.kind === "multi"}
              picked={filled.picked}
              onChange={(picked) =>
                set(
                  question.kind === "multi"
                    ? { picked }
                    : { picked, other: "" },
                )
              }
            />
            {question.allowOther === true ? (
              <TextInput
                mode="outlined"
                label={
                  question.kind === "multi"
                    ? "Another answer too"
                    : "Or your own answer"
                }
                value={filled.other}
                multiline
                onChangeText={(other) =>
                  set(
                    question.kind === "multi"
                      ? { other }
                      : { other, picked: [] },
                  )
                }
              />
            ) : null}
          </View>
        ) : null}
        {question.kind === "confirm" ? (
          <YesNo value={filled.yes} onChange={(yes) => set({ yes })} />
        ) : null}
        {question.kind === "text" ? (
          <TextInput
            mode="outlined"
            label="Your answer"
            accessibilityLabel="Your answer"
            value={filled.text}
            multiline
            onChangeText={(text) => set({ text })}
          />
        ) : null}
        {question.kind === "form" ? (
          <Form
            fields={question.fields ?? []}
            form={filled.form}
            onChange={(form) => set({ form })}
          />
        ) : null}
        {secret ? (
          <Text variant="bodyMedium">
            This asks for a password or key. Give it on your computer.
          </Text>
        ) : null}
        {problem === undefined ? null : (
          <HelperText type="error">{problem}</HelperText>
        )}
      </ScrollView>
      <View style={styles.actions}>
        <Button disabled={sending} onPress={() => void later()}>
          Answer later
        </Button>
        <View style={styles.space} />
        {secret ? null : (
          <>
            <Button
              disabled={sending}
              onPress={() => void reply({ outcome: "declined" })}
            >
              Decline
            </Button>
            <Button
              mode="contained"
              loading={sending}
              disabled={sending || value === undefined}
              onPress={() =>
                value !== undefined &&
                void reply({ outcome: "answered", value })
              }
            >
              Submit
            </Button>
          </>
        )}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 0, flexShrink: 1 },
  inside: { paddingHorizontal: 24, paddingBottom: 16, gap: 12 },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  space: { flex: 1 },
});
