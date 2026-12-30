// The QR code that connects a phone: made when the owner asks for it, good once and for five minutes, and gone when a
// phone used it.
import type { ConnectCode, SessionList } from "@workstation/protocol";
import { Button, ErrorLine } from "@workstation/ui";
import { CheckIcon, SmartphoneIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { read, request } from "@/lib/api.ts";
import { QrCode } from "./QrCode.tsx";

const LOOK_MS = 2000;

type Shown = ConnectCode & {
  /** The devices that were there before it. */
  before: ReadonlySet<string>;
};

const signedIn = async () => {
  const list = await read<SessionList>("/api/sessions");
  return list?.sessions ?? [];
};

/** "4:05". */
const minutes = (ms: number): string => {
  const seconds = Math.ceil(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

export function PhoneCode() {
  const [shown, setShown] = useState<Shown>();
  const [left, setLeft] = useState(0);
  const [connected, setConnected] = useState(false);
  const [problem, setProblem] = useState<string>();

  useEffect(() => {
    if (shown === undefined) return;
    const tick = () => {
      const rest = shown.expiresAt - Date.now();
      setLeft(rest);
      if (rest <= 0) setShown(undefined);
    };
    tick();
    const clock = setInterval(tick, 1000);
    const looking = setInterval(async () => {
      const now = await signedIn();
      if (!now.some(({ id, phone }) => phone && !shown.before.has(id))) return;
      setShown(undefined);
      setConnected(true);
    }, LOOK_MS);
    return () => {
      clearInterval(clock);
      clearInterval(looking);
    };
  }, [shown]);

  const show = async () => {
    setProblem(undefined);
    const before = new Set((await signedIn()).map(({ id }) => id));
    const answer = await request<ConnectCode>("POST", "/api/connect/code");
    if (!answer.ok) return setProblem(answer.problem);
    setConnected(false);
    setShown({ ...answer.value, before });
  };

  if (shown !== undefined)
    return (
      <>
        <QrCode text={shown.url} label="QR code to connect a phone" />
        <p className="font-medium">In the app, press Scan the code</p>
        <p className="text-muted-foreground">
          Works once, for another{" "}
          <span className="tabular-nums">{minutes(left)}</span>. No app yet?
          Your phone's camera leads you to it.
        </p>
      </>
    );
  const Icon = connected ? CheckIcon : SmartphoneIcon;
  return (
    <>
      <Icon
        aria-hidden="true"
        className={`size-12 stroke-1 ${connected ? "text-primary" : "text-muted-foreground"}`}
      />
      {connected ? (
        <p role="status" className="font-medium">
          Your phone is connected
        </p>
      ) : null}
      <Button
        variant={connected ? "outline" : "default"}
        onClick={() => void show()}
      >
        {connected ? "Connect another" : "Show the code"}
      </Button>
      <p className="text-muted-foreground">
        Whoever scans it can do what you can here.
      </p>
      <ErrorLine>{problem}</ErrorLine>
    </>
  );
}
