// Preferences › Runs on: which program the agents run on, and the Claude Code installed on this computer: its sign-in,
// what is left of the plan, the model to start with, and the MCP servers and plugins it brings. All but the model is
// set up in Claude Code itself, so it is only shown here.
import type { ClaudeCodeStatus } from "@workstation/protocol";
import {
  Badge,
  ChoiceCard,
  ChoiceGrid,
  ErrorLine,
  IconButton,
  Input,
  ListRow,
  Section,
  SettingsGroup,
  SettingsRow,
} from "@workstation/ui";
import {
  BlendIcon,
  PiIcon,
  PlugIcon,
  PuzzleIcon,
  RefreshCwIcon,
  SquareTerminalIcon,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { DeclaredRows } from "@/components/settings/DeclaredRows.tsx";
import { SubscriptionLeft } from "@/features/usage/SubscriptionLeft.tsx";
import { useFetched } from "@/lib/use-fetched.ts";
import { useSubscriptions } from "@/state/machine.ts";
import { useOnClaudeCode } from "@/state/mode.ts";
import { usePreferences } from "@/state/preferences.tsx";

const CHOICES = [
  {
    value: "claude-code",
    name: "Claude Code",
    detail: "Installed on this computer",
    Icon: SquareTerminalIcon,
  },
  {
    value: "pi",
    name: "pi",
    detail: "The providers you connect",
    Icon: PiIcon,
  },
  { value: "both", name: "Both", detail: "Coming soon", Icon: BlendIcon },
] as const;

export function RunsOnPage() {
  const preferences = usePreferences();
  const onClaudeCode = useOnClaudeCode();
  const [asked, setAsked] = useState(0);
  const {
    value: status,
    failed,
    reload,
  } = useFetched<ClaudeCodeStatus>(
    asked === 0 ? "/api/claude-code" : `/api/claude-code?again=${asked}`,
    0,
    preferences.value("claudeCode.command"),
  );
  return (
    <div className="flex flex-col gap-10 py-2">
      <Section
        title="Agents run on"
        info="One program for everything: conversations, projects, studios and schedules. Your memory, skills and conversations stay when you change it."
      >
        <ChoiceGrid label="Agents run on" min={200}>
          {CHOICES.map(({ value, name, detail, Icon }) => (
            <ChoiceCard
              key={value}
              name={name}
              detail={detail}
              chosen={
                onClaudeCode === (value === "claude-code") && value !== "both"
              }
              disabled={value === "both"}
              onChoose={() => void preferences.set("agents.runsOn", value)}
              preview={
                <Icon
                  aria-hidden="true"
                  className="mx-auto size-6 text-muted-foreground"
                />
              }
            />
          ))}
        </ChoiceGrid>
      </Section>
      <Section
        title="Claude Code"
        info="Its sign-in, MCP servers and plugins are its own: change them in Claude Code. Workstation never sees the sign-in."
        actions={
          <IconButton
            label="Look again"
            onClick={() => {
              setAsked(Date.now());
              reload();
            }}
          >
            <RefreshCwIcon />
          </IconButton>
        }
      >
        {failed ? <ErrorLine>Core could not ask Claude Code.</ErrorLine> : null}
        <SettingsGroup>
          <Program status={status} />
          {status?.installed === true ? <Account status={status} /> : null}
          <PlanLeft />
          <DeclaredRows keys={["claudeCode.model"]} />
        </SettingsGroup>
      </Section>
      {status?.installed === true ? (
        <>
          <Own
            title="Its MCP servers"
            info="Agents have these on Claude Code. Add one with `claude mcp add`."
            icon={<PlugIcon />}
            items={status.servers.map(({ name, state }) => ({
              name,
              state,
              well: /^connected/i.test(state),
            }))}
          />
          <Own
            title="Its plugins"
            info="Agents have those that are on. Add one with `/plugin` in Claude Code."
            icon={<PuzzleIcon />}
            items={status.plugins.map(({ name, on }) => ({
              name,
              state: on ? "On" : "Off",
              well: on,
            }))}
          />
        </>
      ) : null}
    </div>
  );
}

function Program({ status }: { status: ClaudeCodeStatus | undefined }) {
  const preferences = usePreferences();
  const stored = String(preferences.value("claudeCode.command") ?? "");
  const [path, setPath] = useState(stored);
  return (
    <SettingsRow
      label="Program"
      htmlFor="claude-code-program"
      info="The path of the `claude` command. Empty: the one your terminal starts."
      badges={
        status === undefined ? null : status.installed ? (
          <Badge variant="secondary">{status.version}</Badge>
        ) : (
          <Badge variant="destructive">Not found</Badge>
        )
      }
      hint={
        status === undefined
          ? "Looking…"
          : status.installed
            ? status.command
            : "Install Claude Code, then look again."
      }
    >
      <Input
        id="claude-code-program"
        value={path}
        placeholder="Your terminal's"
        spellCheck={false}
        onChange={(event) => setPath(event.target.value)}
        onBlur={() => {
          if (path.trim() !== stored)
            void preferences.set("claudeCode.command", path.trim() || null);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
        }}
        className="h-8 font-mono text-xs"
      />
    </SettingsRow>
  );
}

function Account({ status }: { status: ClaudeCodeStatus }) {
  const signedIn = status.signedIn === true;
  return (
    <SettingsRow
      label="Account"
      hint={
        signedIn
          ? status.account
          : "Run `claude` in a terminal and sign in there."
      }
    >
      <Badge variant={signedIn ? "secondary" : "destructive"}>
        {signedIn ? (status.plan ?? "API key") : "Not signed in"}
      </Badge>
    </SettingsRow>
  );
}

/** Known once it has answered. */
function PlanLeft() {
  const plan = useSubscriptions().find(
    ({ provider }) => provider === "claude-code",
  );
  return plan === undefined ? null : (
    <div className="px-4 py-3">
      <SubscriptionLeft item={{ ...plan, name: "Left on the plan" }} detailed />
    </div>
  );
}

function Own({
  title,
  info,
  icon,
  items,
}: {
  title: string;
  info: string;
  icon: ReactNode;
  items: readonly { name: string; state: string; well: boolean }[];
}) {
  return (
    <Section title={title} info={info} count={items.length} countLabel="found">
      {items.length === 0 ? (
        <p className="px-2 text-xs text-muted-foreground">None.</p>
      ) : (
        <div className="flex flex-col">
          {items.map(({ name, state, well }) => (
            <ListRow
              key={name}
              icon={icon}
              title={name}
              muted={!well}
              status={
                <Badge variant={well ? "secondary" : "outline"}>{state}</Badge>
              }
            />
          ))}
        </div>
      )}
    </Section>
  );
}
