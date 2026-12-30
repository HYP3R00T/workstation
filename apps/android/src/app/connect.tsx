// Connects this phone to the owner's computer: scan the code it shows, or type its address and compare a number.
import type { AskedSignIn, Session } from "@workstation/protocol";
import type { ConnectLink } from "@workstation/protocol/connect-link";
import * as Linking from "expo-linking";
import { useCallback, useEffect, useState } from "react";
import { BackHandler, StyleSheet, View } from "react-native";
import {
  ActivityIndicator,
  Button,
  Card,
  HelperText,
  Icon,
  Text,
  TextInput,
  useTheme,
} from "react-native-paper";
import { Face } from "@/components/Face";
import { NoCamera, Scan } from "@/components/Scan";
import { Setup, Step } from "@/components/Setup";
import { hostOf, originOf } from "@/lib/address";
import { keep } from "@/lib/keep";
import { computerOf, connectBy, incoming } from "@/lib/links";
import { phone } from "@/lib/phone";
import {
  askToSignIn,
  claimSignIn,
  enter,
  type SignedIn,
  sessionOf,
  signedOut,
  signIn,
} from "@/lib/server";
import { dev } from "@/lib/variant";
import { type Computer, checks } from "@/lib/ways";

/** The address used last, so that signing in again needs no typing. */
const LAST = "workstation.address";
const EVERY = 1500;
const GET_TAILSCALE =
  "https://play.google.com/store/apps/details?id=com.tailscale.ipn";

type At =
  | { step: "ready"; problem?: string }
  | { step: "scan" }
  | { step: "no-camera"; blocked: boolean }
  | { step: "asks"; link: ConnectLink }
  | { step: "connecting"; name: string }
  | { step: "type" }
  | { step: "number"; asked: AskedSignIn; origin: string }
  | { step: "silent"; computer: Computer; again: () => void }
  | { step: "done"; signedIn: SignedIn };

export default function Connect() {
  const [at, setAt] = useState<At>({ step: "ready" });
  const read = incoming.use();
  const ready = useCallback(
    (problem?: string) =>
      setAt({ step: "ready", ...(problem === undefined ? {} : { problem }) }),
    [],
  );

  useEffect(() => {
    if (read === undefined) return;
    incoming.set(undefined);
    if ("problem" in read) ready(read.problem);
    else setAt({ step: "asks", link: read.link });
  }, [read, ready]);

  useEffect(() => {
    if (at.step === "ready") return;
    const back = BackHandler.addEventListener("hardwareBackPress", () => {
      // Signed in already: the only way is on.
      if (at.step === "done") enter(at.signedIn);
      else if (at.step !== "connecting") ready();
      return true;
    });
    return () => back.remove();
  }, [at, ready]);

  const connect = async (link: ConnectLink) => {
    setAt({ step: "connecting", name: link.name });
    const answer = await connectBy(link);
    if (answer.ok) setAt({ step: "done", signedIn: answer.value });
    else if (answer.status === 0)
      setAt({
        step: "silent",
        computer: computerOf(link),
        again: () => void connect(link),
      });
    else ready(answer.problem);
  };

  const scan = async () => {
    const camera = await phone.askForCamera();
    setAt(
      camera === "allowed"
        ? { step: "scan" }
        : { step: "no-camera", blocked: camera === "blocked" },
    );
  };

  switch (at.step) {
    case "ready":
      return (
        <Ready
          problem={at.problem}
          onScan={() => void scan()}
          onType={() => setAt({ step: "type" })}
        />
      );
    case "scan":
      return (
        <Scan onLink={(link) => void connect(link)} onCancel={() => ready()} />
      );
    case "no-camera":
      return (
        <NoCamera
          blocked={at.blocked}
          onAsk={() => void scan()}
          onAllowed={() => setAt({ step: "scan" })}
          onType={() => setAt({ step: "type" })}
          onBack={() => ready()}
        />
      );
    case "asks":
      return (
        <Setup
          lead={<Face size={72} />}
          title={`Connect to ${at.link.name}?`}
          text="A link opened this. Go on only if you just made this code on your computer."
          buttons={
            <>
              <Button mode="contained" onPress={() => void connect(at.link)}>
                Connect
              </Button>
              <Button onPress={() => ready()}>Cancel</Button>
            </>
          }
        />
      );
    case "connecting":
      return (
        <Setup title={`Connecting to ${at.name}`} buttons={null}>
          <ActivityIndicator style={styles.turning} />
        </Setup>
      );
    case "type":
      return (
        <Type
          onBack={() => ready()}
          onAsked={(asked, origin) => setAt({ step: "number", asked, origin })}
          onSilent={(origin, again) =>
            setAt({
              step: "silent",
              computer: { name: hostOf(origin), home: [], away: origin },
              again: () => {
                setAt({ step: "connecting", name: hostOf(origin) });
                again();
              },
            })
          }
          onProblem={ready}
        />
      );
    case "number":
      return (
        <Compare
          asked={at.asked}
          origin={at.origin}
          onEnd={ready}
          onSignedIn={(signedIn) => setAt({ step: "done", signedIn })}
        />
      );
    case "silent":
      return (
        <Silent
          computer={at.computer}
          onBack={() => ready()}
          onAgain={at.again}
          onScan={() => void scan()}
        />
      );
    case "done":
      return <Done signedIn={at.signedIn} />;
  }
}

function Ready({
  problem,
  onScan,
  onType,
}: {
  problem?: string | undefined;
  onScan: () => void;
  onType: () => void;
}) {
  const { colors } = useTheme();
  const why = signedOut.use();
  return (
    <Setup
      lead={<Face size={72} />}
      title="Get your computer ready"
      text={
        why ??
        "Your agents keep working there. This phone shows what they do and lets you answer."
      }
      buttons={
        <>
          {problem === undefined ? null : (
            <Text
              accessibilityLiveRegion="polite"
              variant="bodyMedium"
              style={{ color: colors.error }}
            >
              {problem}
            </Text>
          )}
          <Button mode="contained" onPress={onScan}>
            Scan the code
          </Button>
          <Button onPress={onType}>Type the address instead</Button>
        </>
      }
    >
      <Step
        number={1}
        title="Show the code"
        {...(dev
          ? {
              text: "On your computer, open Preferences, Connect a device in Workstation Dev. It is at this address:",
              code: "http://dev.localhost:5174",
            }
          : {
              text: "On your computer, open Preferences, Connect a device in Workstation. Is that page missing? Then update Workstation first. In a terminal, this shows the code too:",
              code: "workstation phone",
            })}
      />
      <Step
        number={2}
        title="Scan it with this phone"
        text="Each code works once, for five minutes."
      />
      <Step
        number={3}
        title="Also away from home?"
        text="Put Tailscale on this phone and on your computer, with the same account. At home your Wi-Fi is enough."
      >
        <Button
          mode="contained-tonal"
          style={styles.start}
          onPress={() => void Linking.openURL(GET_TAILSCALE)}
        >
          Get Tailscale
        </Button>
      </Step>
    </Setup>
  );
}

function Type({
  onBack,
  onAsked,
  onSilent,
  onProblem,
}: {
  onBack: () => void;
  onAsked: (asked: AskedSignIn, origin: string) => void;
  onSilent: (origin: string, again: () => void) => void;
  onProblem: (problem: string) => void;
}) {
  const [typed, setTyped] = useState(() => keep.get(LAST) ?? "");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const connect = async () => {
    const origin = originOf(typed);
    if (origin === undefined) {
      setProblem("Write an address such as desk.example.ts.net.");
      return;
    }
    setBusy(true);
    setProblem(undefined);
    const ask = async () => {
      const answer = await askToSignIn(origin);
      if (answer.ok) {
        keep.set(LAST, hostOf(origin));
        onAsked(answer.value, origin);
      } else if (answer.status === 0) onSilent(origin, () => void ask());
      else onProblem(answer.problem);
    };
    await ask();
  };
  return (
    <Setup
      title="Type the address"
      text="The one Tailscale gives your computer. It is on the page Connect a device."
      onBack={onBack}
      buttons={
        <Button
          mode="contained"
          loading={busy}
          disabled={busy || typed.trim() === ""}
          onPress={() => void connect()}
        >
          Connect
        </Button>
      }
    >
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
        {problem === undefined ? null : (
          <HelperText type="error">{problem}</HelperText>
        )}
      </View>
    </Setup>
  );
}

/** Shows the number and waits until it is allowed. */
function Compare({
  asked: { secret, code, seen: seenAtOnce },
  origin,
  onEnd,
  onSignedIn,
}: {
  asked: AskedSignIn;
  origin: string;
  /** With the reason, or without one when the person went back. */
  onEnd: (why?: string) => void;
  onSignedIn: (signedIn: SignedIn) => void;
}) {
  const { colors } = useTheme();
  const [seen, setSeen] = useState(seenAtOnce);
  useEffect(() => {
    let over = false;
    let timer: ReturnType<typeof setTimeout>;
    const look = async () => {
      const answer = await claimSignIn(origin, secret);
      if (over) return;
      if (answer.ok && answer.value.state === "ended")
        return onEnd("That request ended. Ask again.");
      if (answer.ok && answer.value.state === "allowed") {
        const name = hostOf(origin);
        const signedIn = await signIn(
          { name, home: [], away: origin },
          origin,
          answer.value.login,
        );
        if (signedIn.ok) onSignedIn(signedIn.value);
        else if (!over) onEnd(signedIn.problem);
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
  }, [origin, secret, onEnd, onSignedIn]);
  return (
    <Setup
      title="Compare this number"
      text={
        seen
          ? "Your computer shows it too. Press Allow there if both are the same."
          : "Open Workstation on your computer. It shows this number: press Allow there if both are the same."
      }
      onBack={() => onEnd()}
      buttons={null}
    >
      <Card
        mode="contained"
        style={{ backgroundColor: colors.elevation.level3 }}
      >
        <Card.Content style={styles.number}>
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
    </Setup>
  );
}

function Silent({
  computer,
  onBack,
  onAgain,
  onScan,
}: {
  computer: Computer;
  onBack: () => void;
  onAgain: () => void;
  onScan: () => void;
}) {
  const [hasVpn] = useState(() => phone.hasVpn());
  return (
    <Setup
      title="Your computer did not answer"
      text={`This phone could not reach ${computer.name}. Check these:`}
      onBack={onBack}
      buttons={
        <>
          <Button mode="contained" onPress={onAgain}>
            Try again
          </Button>
          <Button onPress={onScan}>Scan a new code</Button>
        </>
      }
    >
      {checks(computer, hasVpn, dev).map((check, index) => (
        <Step key={check.title} number={index + 1} {...check} />
      ))}
    </Setup>
  );
}

function Done({ signedIn }: { signedIn: SignedIn }) {
  const { colors } = useTheme();
  const { at, server } = signedIn;
  const { key, computer } = server;
  const [waits, setWaits] = useState(signedIn.waits);
  useEffect(() => {
    if (!waits) return;
    const timer = setInterval(async () => {
      const session: Session | undefined = await sessionOf(at, key);
      if (session !== undefined && session.waits !== true) setWaits(false);
    }, EVERY);
    return () => clearInterval(timer);
  }, [waits, at, key]);
  return (
    <Setup
      lead={
        <View style={[styles.done, { backgroundColor: colors.primary }]}>
          <Icon source="check" size={42} color={colors.onPrimary} />
        </View>
      }
      title={`Connected to ${computer.name}`}
      text={
        waits
          ? "Now press Allow in Workstation on your computer. Until then this phone can read, and not answer for you."
          : "You stay signed in as long as you open the app once a month. It finds your computer by itself, at home and away."
      }
      buttons={
        <Button mode="contained" onPress={() => enter(signedIn)}>
          Open Workstation
        </Button>
      }
    />
  );
}

const styles = StyleSheet.create({
  turning: { marginTop: 48 },
  start: { alignSelf: "flex-start", marginTop: 8 },
  number: { alignItems: "center", gap: 12 },
  waiting: { flexDirection: "row", alignItems: "center", gap: 12 },
  done: {
    width: 80,
    height: 80,
    marginTop: 40,
    borderRadius: 40,
    alignItems: "center",
    justifyContent: "center",
  },
});
