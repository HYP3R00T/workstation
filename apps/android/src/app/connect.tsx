// Signs this phone in: the address of the computer, then a number to compare and allow there.
import type { AskedSignIn } from "@workstation/protocol";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import {
  ActivityIndicator,
  Button,
  Card,
  HelperText,
  Text,
  TextInput,
  useTheme,
} from "react-native-paper";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Face } from "@/components/Face";
import { hostOf, originOf } from "@/lib/address";
import { keep } from "@/lib/keep";
import { askToSignIn, claimSignIn, signedOut, takeSignIn } from "@/lib/server";

/** The address used last, so that signing in again needs no typing. */
const LAST = "workstation.address";

const EVERY = 1500;

export default function Connect() {
  const { top, bottom } = useSafeAreaInsets();
  const { colors } = useTheme();
  const why = signedOut.use();
  const [typed, setTyped] = useState(() => keep.get(LAST) ?? "");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [asked, setAsked] = useState<AskedSignIn & { origin: string }>();

  const connect = async () => {
    const origin = originOf(typed);
    if (origin === undefined) {
      setProblem("Write an address such as desk.example.ts.net.");
      return;
    }
    setBusy(true);
    setProblem(undefined);
    const answer = await askToSignIn(origin);
    setBusy(false);
    if (!answer.ok) {
      setProblem(answer.problem);
      return;
    }
    keep.set(LAST, hostOf(origin));
    setAsked({ ...answer.value, origin });
  };

  return (
    <KeyboardAwareScrollView
      bottomOffset={24}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={[
        styles.page,
        { paddingTop: top + 64, paddingBottom: bottom + 24 },
      ]}
    >
      <Face size={72} />
      <Text variant="headlineLarge" accessibilityRole="header">
        Workstation
      </Text>
      {asked === undefined ? (
        <>
          <Text variant="bodyLarge" style={{ color: colors.onSurfaceVariant }}>
            {why ?? "Connect this phone to Workstation on your computer."}
          </Text>
          <View>
            <TextInput
              mode="outlined"
              label="Your computer's address"
              accessibilityLabel="Your computer's address"
              placeholder="desk.example.ts.net"
              value={typed}
              onChangeText={setTyped}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="off"
              keyboardType="url"
              returnKeyType="go"
              error={problem !== undefined}
              onSubmitEditing={() => void connect()}
            />
            <HelperText type={problem === undefined ? "info" : "error"}>
              {problem ??
                "The private address Tailscale gives it. Both need Tailscale."}
            </HelperText>
          </View>
          <Button
            mode="contained"
            loading={busy}
            disabled={busy || typed.trim() === ""}
            onPress={() => void connect()}
          >
            Connect
          </Button>
        </>
      ) : (
        <Code
          asked={asked}
          onEnd={(ended) => {
            setAsked(undefined);
            setProblem(ended);
          }}
        />
      )}
    </KeyboardAwareScrollView>
  );
}

/** Shows the number and waits until it is allowed. */
function Code({
  asked,
  onEnd,
}: {
  asked: AskedSignIn & { origin: string };
  /** With the reason, or without one when the person went back. */
  onEnd: (why?: string) => void;
}) {
  const { colors } = useTheme();
  const { origin, secret, code } = asked;
  const [seen, setSeen] = useState(asked.seen);
  useEffect(() => {
    let over = false;
    let timer: ReturnType<typeof setTimeout>;
    const look = async () => {
      const answer = await claimSignIn(origin, secret);
      if (over) return;
      if (answer.ok && answer.value.state === "ended")
        return onEnd("That request ended. Ask again.");
      if (answer.ok && answer.value.state === "allowed") {
        const problem = await takeSignIn(origin, answer.value.login);
        if (problem !== undefined && !over) onEnd(problem);
        return;
      }
      if (answer.ok && answer.value.state === "waiting")
        setSeen(answer.value.seen);
      timer = setTimeout(look, EVERY);
    };
    timer = setTimeout(look, EVERY);
    return () => {
      over = true;
      clearTimeout(timer);
    };
  }, [origin, secret, onEnd]);
  return (
    <>
      <Text variant="bodyLarge" style={{ color: colors.onSurfaceVariant }}>
        {seen
          ? "Workstation on your computer shows this number too. Press Allow there."
          : "Open Workstation on your computer. It shows this number: press Allow there."}
      </Text>
      <Card
        mode="contained"
        style={{ backgroundColor: colors.elevation.level3 }}
      >
        <Card.Content style={styles.code}>
          <Text
            variant="displayMedium"
            accessibilityLabel={code.split("").join(" ")}
          >
            {`${code.slice(0, 3)} ${code.slice(3)}`}
          </Text>
          <View style={styles.waiting}>
            <ActivityIndicator size={16} />
            <Text variant="bodyMedium">Waiting for {hostOf(origin)}</Text>
          </View>
        </Card.Content>
      </Card>
      <Button mode="text" onPress={() => onEnd()}>
        Cancel
      </Button>
    </>
  );
}

const styles = StyleSheet.create({
  page: {
    width: "100%",
    maxWidth: 480,
    alignSelf: "center",
    paddingHorizontal: 24,
    gap: 20,
  },
  code: { alignItems: "center", gap: 12 },
  waiting: { flexDirection: "row", alignItems: "center", gap: 12 },
});
