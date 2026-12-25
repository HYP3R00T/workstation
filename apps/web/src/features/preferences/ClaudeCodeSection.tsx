// Preferences › About › Claude Code: the one installed on this computer, with its sign-in, and while agents run on it
// what is left of the plan, how conversations start, what Core's own small jobs use, and the MCP servers and plugins it
// brings. Its sign-in, servers and plugins are set up in Claude Code itself, so they are only shown here.
import type {
  ClaudeCodeStatus,
  ExtraModels,
  ProviderState,
} from "@workstation/protocol";
import {
  Badge,
  ErrorLine,
  IconButton,
  Input,
  Section,
  SettingsGroup,
  SettingsRow,
} from "@workstation/ui";
import { RefreshCwIcon } from "lucide-react";
import { useState } from "react";
import { DeclaredRows } from "@/components/settings/DeclaredRows.tsx";
import { SubscriptionLeft } from "@/features/usage/SubscriptionLeft.tsx";
import { useFetched } from "@/lib/use-fetched.ts";
import { useSubscriptions } from "@/state/machine.ts";
import { useOnClaudeCode } from "@/state/mode.ts";
import { usePreferences } from "@/state/preferences.tsx";
import { ClaudeAccounts } from "./ClaudeAccounts.tsx";
import {
  BackgroundModelRow,
  DefaultThinking,
  ModelRow,
} from "./model-rows.tsx";

export function ClaudeCodeSection({
  status,
  state,
  failed,
  again,
  reload,
  asked,
}: {
  /** Undefined until Core has asked it. */
  status: ClaudeCodeStatus | undefined;
  /** The models there are to choose from. */
  state: ProviderState | undefined;
  failed: boolean;
  /** Has Core ask it anew. */
  again: () => void;
  /** Reads what Core knows once more. */
  reload: () => void;
  /** When it was asked anew, so that its servers are too. */
  asked: number;
}) {
  const on = useOnClaudeCode();
  return (
    <Section
      title="Claude Code"
      info="Its sign-in, MCP servers and plugins are its own: change them in Claude Code. Workstation never sees the sign-in."
      actions={
        <IconButton label="Look again" onClick={again}>
          <RefreshCwIcon />
        </IconButton>
      }
    >
      {failed ? <ErrorLine>Core could not ask Claude Code.</ErrorLine> : null}
      <SettingsGroup>
        <Program status={status} />
        {status?.installed === true ? (
          <ClaudeAccounts accounts={status.accounts} reload={reload} />
        ) : null}
        {on ? (
          <>
            <PlanLeft />
            <Limits status={status} />
            <DeclaredRows keys={["claudeCode.model"]} />
            <DefaultThinking />
            <BackgroundModelRow state={state} />
            <ModelRow
              setting="models.summaries"
              label="Summaries"
              none="Same as the conversation"
              info="For the ones you ask for with /compact. The automatic ones are Claude Code's own."
              state={state}
            />
            <DeclaredRows keys={["agent.retries"]} />
            {status?.installed === true ? (
              <>
                <Servers asked={asked} />
                <Own
                  label="Plugins"
                  info="Add one with `/plugin` in Claude Code."
                  items={status.plugins.map(({ name, on }) =>
                    on ? name : `${name} (off)`,
                  )}
                />
              </>
            ) : null}
          </>
        ) : null}
      </SettingsGroup>
    </Section>
  );
}

function Program({ status }: { status: ClaudeCodeStatus | undefined }) {
  const preferences = usePreferences();
  const stored = String(preferences.value("claudeCode.command") ?? "");
  const [path, setPath] = useState(stored);
  return (
    <SettingsRow
      data-setting="claudeCode.command"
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

/** Known once it has answered. */
/** The limits that something here can reach: a plan's share, and dollars where a key pays, also for pictures alone. */
function Limits({ status }: { status: ClaudeCodeStatus | undefined }) {
  const pictures = useFetched<ExtraModels>("/api/extra-models/image").value;
  if (status?.signedIn !== true) return null;
  const onPlan = status.plan !== undefined;
  return (
    <DeclaredRows
      keys={[
        ...(onPlan ? (["spending.share"] as const) : []),
        ...(!onPlan || (pictures?.models.length ?? 0) > 0
          ? (["spending.day", "spending.month"] as const)
          : []),
      ]}
    />
  );
}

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

/** Core starts each to see whether it answers, so they come some seconds later. */
function Servers({ asked }: { asked: number }) {
  const servers = useFetched<ClaudeCodeStatus>(
    "/api/claude-code?servers",
    0,
    asked,
  ).value?.servers;
  return (
    <Own
      label="MCP servers"
      info="Add one with `claude mcp add`."
      items={servers?.map(({ name, state }) =>
        /^connected/i.test(state) ? name : `${name} (${state})`,
      )}
    />
  );
}

/** What it brings of one kind, by name. */
function Own({
  label,
  info,
  items,
}: {
  label: string;
  info: string;
  /** Undefined while they are looked for. */
  items: readonly string[] | undefined;
}) {
  return (
    <SettingsRow label={label} info={info} hint={items?.join(", ")}>
      <span className="text-xs text-muted-foreground tabular-nums">
        {items === undefined ? "…" : items.length === 0 ? "None" : items.length}
      </span>
    </SettingsRow>
  );
}
