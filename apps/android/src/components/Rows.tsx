// The parts of a conversation.
import type { Item, Live } from "@workstation/protocol";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import {
  ActivityIndicator,
  Button,
  Icon,
  Text,
  TouchableRipple,
  useTheme,
} from "react-native-paper";
import { drop, type Outgoing, sendAgain } from "@/lib/outbox";
import type { Row } from "@/lib/rows";
import { took } from "@/lib/words";
import { Markdown } from "./Markdown";

export function Bubble({
  text,
  under,
  faint = false,
}: {
  text: string;
  under?: string | undefined;
  faint?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.mine}>
      <View
        style={[
          styles.bubble,
          styles.mineBubble,
          { backgroundColor: colors.primaryContainer },
          faint && styles.faint,
        ]}
      >
        <Text
          selectable
          variant="bodyLarge"
          style={{ color: colors.onPrimaryContainer }}
        >
          {text}
        </Text>
      </View>
      {under === undefined ? null : (
        <Text variant="labelSmall" style={{ color: colors.onSurfaceVariant }}>
          {under}
        </Text>
      )}
    </View>
  );
}

/** A message on its way. */
export function Sending({ item }: { item: Outgoing }) {
  const { colors } = useTheme();
  const { state, text, why } = item;
  if (state === "sending" || state === "sent")
    return <Bubble text={text} faint under="Sending…" />;
  return (
    <View style={styles.mine}>
      <Bubble text={text} faint />
      <Text
        variant="bodySmall"
        style={{ color: state === "asks" ? colors.onSurface : colors.error }}
      >
        {why}
      </Text>
      <View style={styles.buttons}>
        <Button compact onPress={() => drop(item.clientId)}>
          Discard
        </Button>
        <Button compact mode="contained-tonal" onPress={() => sendAgain(item)}>
          {state === "asks" ? "Send anyway" : "Try again"}
        </Button>
      </View>
    </View>
  );
}

export function Answer({ text }: { text: string }) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.bubble,
        styles.answer,
        { backgroundColor: colors.elevation.level3 },
      ]}
    >
      <Markdown text={text} />
    </View>
  );
}

function Work({ row }: { row: Extract<Row, { kind: "work" }> }) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const { steps, ms, going } = row;
  const count = `${steps.length} step${steps.length === 1 ? "" : "s"}`;
  const words = going
    ? (steps.at(-1)?.words ?? "Working")
    : ms === undefined
      ? count
      : `${count} in ${took(ms)}`;
  return (
    <View style={[styles.work, { borderColor: colors.outlineVariant }]}>
      <TouchableRipple
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        disabled={steps.length === 0}
        onPress={() => setOpen(!open)}
      >
        <View style={styles.workHead}>
          {going ? (
            <ActivityIndicator size={16} />
          ) : (
            <Icon source="check" size={18} color={colors.primary} />
          )}
          <Text variant="labelLarge" numberOfLines={1} style={styles.workWords}>
            {words}
          </Text>
          {steps.length === 0 ? null : (
            <Icon
              source={open ? "chevron-up" : "chevron-down"}
              size={18}
              color={colors.onSurfaceVariant}
            />
          )}
        </View>
      </TouchableRipple>
      {open ? (
        <View style={styles.steps}>
          {steps.map(({ id, words: step, failed }) => (
            <Text
              key={id}
              variant="bodyMedium"
              style={{ color: failed ? colors.error : colors.onSurfaceVariant }}
            >
              {step}
            </Text>
          ))}
        </View>
      ) : null}
    </View>
  );
}

export function RowView({
  row,
  onWhole,
}: {
  row: Row;
  /** Reads an answer whole that came cut. */
  onWhole: (item: Item["id"]) => void;
}) {
  const { colors } = useTheme();
  switch (row.kind) {
    case "mine":
      return <Bubble text={row.text} under={row.carried} />;
    case "work":
      return <Work row={row} />;
    case "answer": {
      const { cutItem } = row;
      return (
        <View style={styles.whole}>
          <Answer text={row.text} />
          {cutItem === undefined ? null : (
            <Button compact onPress={() => onWhole(cutItem)}>
              Show all of it
            </Button>
          )}
        </View>
      );
    }
    case "note":
      return (
        <Text
          variant="bodySmall"
          style={[styles.note, { color: colors.onSurfaceVariant }]}
        >
          {row.text}
        </Text>
      );
    case "problem":
      return (
        <View
          style={[
            styles.bubble,
            styles.answer,
            { backgroundColor: colors.errorContainer },
          ]}
        >
          <Text selectable style={{ color: colors.onErrorContainer }}>
            {row.text}
          </Text>
        </View>
      );
  }
}

/** Messages the agent has not read yet. */
export const Queued = ({ queued }: { queued: Live["queued"] }) =>
  queued.map((item) => (
    <Bubble
      key={item.submissionId}
      text={item.text}
      faint
      under={item.mode === "steer" ? "Read after this step" : "Next"}
    />
  ));

export function AskCard({
  title,
  saved,
  onPress,
}: {
  title: string;
  saved: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={[
        styles.bubble,
        styles.askCard,
        { backgroundColor: colors.secondaryContainer },
      ]}
    >
      <Text variant="labelLarge" style={{ color: colors.onSecondaryContainer }}>
        {saved ? "Saved for later" : "A question for you"}
      </Text>
      <Text
        variant="titleMedium"
        style={{ color: colors.onSecondaryContainer }}
      >
        {title}
      </Text>
      <Button mode="contained" style={styles.askButton} onPress={onPress}>
        Answer
      </Button>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bubble: { borderRadius: 20, paddingHorizontal: 16, paddingVertical: 12 },
  mine: {
    alignSelf: "flex-end",
    alignItems: "flex-end",
    maxWidth: "85%",
    gap: 4,
  },
  mineBubble: { borderBottomRightRadius: 4 },
  faint: { opacity: 0.6 },
  buttons: { flexDirection: "row", gap: 8 },
  answer: {
    alignSelf: "flex-start",
    maxWidth: "95%",
    borderBottomLeftRadius: 4,
  },
  whole: { alignItems: "flex-start" },
  work: {
    alignSelf: "flex-start",
    maxWidth: "95%",
    borderWidth: 1,
    borderRadius: 12,
    overflow: "hidden",
  },
  workHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 48,
    paddingHorizontal: 12,
  },
  workWords: { flexShrink: 1 },
  steps: { gap: 8, paddingHorizontal: 12, paddingBottom: 12 },
  note: { textAlign: "center", paddingHorizontal: 24 },
  askCard: { alignSelf: "stretch", gap: 4 },
  askButton: { alignSelf: "flex-end", marginTop: 8 },
});
