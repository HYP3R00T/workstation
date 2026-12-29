// Asks when a link would connect this phone while it is signed in: anyone can send one.
import { useState } from "react";
import { Button, Dialog, Portal, Text } from "react-native-paper";
import { connectBy, incoming, leaveFor } from "@/lib/links";
import { enter, server } from "@/lib/server";

export function AnotherComputer() {
  const read = incoming.use();
  const now = server.use()?.computer.name;
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const end = () => {
    incoming.set(undefined);
    setProblem(undefined);
  };
  const connect = async () => {
    if (read === undefined || !("link" in read)) return;
    setBusy(true);
    setProblem(undefined);
    const answer = await connectBy(read.link);
    if (answer.ok) {
      await leaveFor(read.link);
      enter(answer.value);
      end();
    } else setProblem(answer.problem);
    setBusy(false);
  };
  const link = read !== undefined && "link" in read ? read.link : undefined;
  const wrong =
    read !== undefined && "problem" in read ? read.problem : problem;
  return (
    <Portal>
      <Dialog visible={read !== undefined} onDismiss={busy ? () => {} : end}>
        <Dialog.Title>
          {link === undefined ? "Not connected" : `Connect to ${link.name}?`}
        </Dialog.Title>
        <Dialog.Content>
          <Text variant="bodyMedium">
            {wrong ??
              `This phone then leaves ${now ?? "the computer it is on"}. Go on only if you just made this code.`}
          </Text>
        </Dialog.Content>
        <Dialog.Actions>
          <Button disabled={busy} onPress={end}>
            {link === undefined ? "Close" : "Cancel"}
          </Button>
          {link === undefined ? null : (
            <Button
              loading={busy}
              disabled={busy}
              onPress={() => void connect()}
            >
              {problem === undefined ? "Connect" : "Try again"}
            </Button>
          )}
        </Dialog.Actions>
      </Dialog>
    </Portal>
  );
}
