// The message box under a conversation, with Send, or Stop while the agent works.
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { IconButton, TextInput, useTheme } from "react-native-paper";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { send } from "@/lib/outbox";

/** What was written and not sent, by conversation, until the app ends. */
const drafts = new Map<number, string>();

export function Composer({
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
