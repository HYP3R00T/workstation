// Preferences › Connect a device: the two ways in from other devices, a QR code for a phone, the address for another
// computer, and the devices that are signed in. How it works is in docs/develop/parts.md, On a phone.
import type { ConnectState } from "@workstation/protocol";
import {
  Button,
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  ErrorLine,
  Section,
  Segmented,
  SettingsGroup,
  SettingsRow,
  Spinner,
  Switch,
} from "@workstation/ui";
import { LaptopIcon, SmartphoneIcon } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { AccountPanel } from "@/features/settings/account/AccountPanel.tsx";
import { call, request } from "@/lib/api.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import { PhoneCode } from "./PhoneCode.tsx";

type Way = "home" | "away";

/** Core takes requests with digits from the home network only while this page says that it is open. */
const SAY_OPEN_MS = 30_000;

export function ConnectPage() {
  const { value, reload } = useFetched<ConnectState>("/api/connect");
  const [answered, setAnswered] = useState<ConnectState>();
  const [turning, setTurning] = useState<Way>();
  const [problem, setProblem] = useState<string>();
  const [device, setDevice] = useState<"phone" | "computer">("phone");
  // What a switch answered says more than a fresh look: what was missing when it was turned.
  const state = answered ?? value;

  useEffect(() => {
    const say = (on: boolean) => void call("PUT", "/api/connect/open", { on });
    say(true);
    const timer = setInterval(() => say(true), SAY_OPEN_MS);
    return () => {
      clearInterval(timer);
      say(false);
    };
  }, []);

  const turn = async (way: Way, on: boolean) => {
    setTurning(way);
    setProblem(undefined);
    const answer = await request<ConnectState>("PUT", `/api/connect/${way}`, {
      on,
    });
    setTurning(undefined);
    if (answer.ok) setAnswered(answer.value);
    else setProblem(answer.problem);
    reload();
  };

  if (state === undefined) return null;
  const { home, away } = state;
  const isOpen = home.addresses.length > 0 || away.address !== undefined;
  return (
    <div className="flex flex-col gap-10 py-2">
      <Section
        title="Ways in"
        info="With both on, a phone takes the home network when it is there, and Tailscale everywhere else."
      >
        <SettingsGroup>
          <SettingsRow
            label="Home network"
            htmlFor="connect-home"
            hint={
              home.problem === undefined ? (
                home.on ? (
                  home.addresses.length === 0 ? (
                    "This computer is on no home network now."
                  ) : (
                    home.addresses.join(", ")
                  )
                ) : (
                  "Everyone on your Wi-Fi can then reach the sign-in page. Nobody gets in without a code from here."
                )
              ) : (
                <ErrorLine>{home.problem}</ErrorLine>
              )
            }
          >
            <WaySwitch
              id="connect-home"
              on={home.on}
              busy={turning === "home"}
              onChange={(on) => void turn("home", on)}
            />
          </SettingsRow>
          {home.on && home.firewall !== undefined ? (
            <Todo command={home.firewall}>
              This computer has a firewall. If your device gets no answer, run
              this once:
            </Todo>
          ) : null}
          <SettingsRow
            label="Tailscale"
            htmlFor="connect-away"
            hint={
              away.address === undefined ? (
                "At home and away, on your own devices alone."
              ) : (
                <span className="break-all">
                  {away.address.replace("https://", "")}
                </span>
              )
            }
          >
            <WaySwitch
              id="connect-away"
              on={away.address !== undefined}
              busy={turning === "away"}
              onChange={(on) => void turn("away", on)}
            />
          </SettingsRow>
          {away.need === undefined ? null : (
            <Todo command={away.need.command} link={away.need.link}>
              {away.need.text}
            </Todo>
          )}
        </SettingsGroup>
        <ErrorLine>{problem}</ErrorLine>
      </Section>
      <Section title="New device">
        <Segmented
          className="self-start"
          label="Kind of device"
          value={device}
          onChange={setDevice}
          options={[
            { value: "phone", label: "Phone", icon: <SmartphoneIcon /> },
            {
              value: "computer",
              label: "Another computer",
              icon: <LaptopIcon />,
            },
          ]}
        />
        <SettingsGroup className="flex flex-col items-center justify-center gap-3 px-4 py-6 text-center text-sm">
          {!isOpen ? (
            <p className="text-muted-foreground">
              Turn on one of the ways in first.
            </p>
          ) : device === "phone" ? (
            // Another way in needs another code.
            <PhoneCode key={`${home.addresses} ${away.address}`} />
          ) : (
            <OtherComputer state={state} />
          )}
        </SettingsGroup>
      </Section>
      <Section title="Connected devices">
        <SettingsGroup className="py-1">
          <AccountPanel />
        </SettingsGroup>
      </Section>
    </div>
  );
}

function WaySwitch({
  id,
  on,
  busy,
  onChange,
}: {
  id: string;
  on: boolean;
  busy: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <div className="flex items-center gap-2">
      {busy ? <Spinner /> : null}
      <Switch id={id} checked={on} disabled={busy} onCheckedChange={onChange} />
    </div>
  );
}

/** Something the owner does outside the app: a command to run, or a page to go to. */
function Todo({
  command,
  link,
  children,
}: {
  command?: string | undefined;
  link?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col items-start gap-2 px-4 py-3 text-sm text-muted-foreground">
      <p>{children}</p>
      {command === undefined ? null : <Copyable text={command} />}
      {link === undefined ? null : (
        <Button
          variant="outline"
          size="sm"
          nativeButton={false}
          render={<a href={link} target="_blank" rel="noreferrer" />}
        >
          Open the page
        </Button>
      )}
    </div>
  );
}

const Copyable = ({ text }: { text: string }) => (
  <CodeBlock size="sm">
    <CodeBlockActions>
      <CodeBlockCopyButton value={text} aria-label="Copy" />
    </CodeBlockActions>
    <CodeBlockContent wrap className="text-left text-xs text-foreground">
      {text}
    </CodeBlockContent>
  </CodeBlock>
);

function OtherComputer({
  state: { web, home, away },
}: {
  state: ConnectState;
}) {
  if (!web)
    return (
      <div className="flex w-full flex-col gap-2 text-left">
        <p>A browser may sign in only while the browser version is on:</p>
        <Copyable text="workstation web on" />
      </div>
    );
  return (
    <div className="flex w-full flex-col gap-3 text-left">
      <p className="font-medium">Open this on the other computer</p>
      {away.address === undefined ? null : (
        <div className="flex flex-col gap-1">
          <Copyable text={away.address} />
          <p className="text-xs text-muted-foreground">
            Tailscale has to be on there too, with your account.
          </p>
        </div>
      )}
      {home.addresses.map((address) => (
        <div key={address} className="flex flex-col gap-1">
          <Copyable text={`https://${address}`} />
          <p className="text-xs text-muted-foreground">
            On your home network. Its browser warns once that it does not know
            the certificate, because this computer made it.
          </p>
        </div>
      ))}
      <p className="text-muted-foreground">
        It shows six digits. The same appear here: press Allow if they match.
      </p>
    </div>
  );
}
