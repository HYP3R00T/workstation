// Preferences › Models & providers › Claude Code: the one installed on this computer, with its accounts, and while agents
// run on it how much of the plan is used and its limits.
import type { ClaudeCodeStatus, ExtraModels } from "@workstation/protocol";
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
import { SubscriptionShare } from "@/features/pages/usage/SubscriptionShare.tsx";
import { useFetched } from "@/lib/use-fetched.ts";
import { useSubscriptions } from "@/state/core/machine.ts";
import { useOnClaudeCode } from "@/state/settings/mode.ts";
import { usePreferences } from "@/state/settings/preferences.tsx";
import { ClaudeAccounts } from "./ClaudeAccounts.tsx";

export function ClaudeCodeSection({
  status,
  failed,
  again,
  reload,
}: {
  /** Undefined until Core has asked it. */
  status: ClaudeCodeStatus | undefined;
  failed: boolean;
  /** Has Core ask it anew. */
  again: () => void;
  /** Reads what Core knows once more. */
  reload: () => void;
}) {
  const on = useOnClaudeCode();
  return (
    <Section
      title="Claude Code"
      info="Its sign-in is its own: Workstation never sees it."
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
            {(status?.accounts.length ?? 0) > 1 ? (
              <DeclaredRows keys={["claudeCode.switchAt"]} />
            ) : null}
            {/* With several accounts, the Usage page has each one's. */}
            {(status?.accounts.length ?? 0) > 1 ? null : <PlanShare />}
            <Limits status={status} />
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

function PlanShare() {
  const plan = useSubscriptions().find(
    ({ provider }) => provider === "claude-code",
  );
  return plan === undefined ? null : (
    <div className="px-4 py-3">
      <SubscriptionShare item={{ ...plan, name: "Your plan" }} detailed />
    </div>
  );
}
