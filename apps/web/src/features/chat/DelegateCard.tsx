// A task handed to another agent, as a card in the conversation: who took it (a Workstation agent, or a coding
// agent installed here such as Claude Code), the task, whether it is still working and what it is doing, how long it
// took, and the icons that copy the command or open its session in a terminal. It opens to the agent's output.

import {
  CodeBlock,
  CodeBlockContent,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  IconButton,
  StatusIcon,
} from "@workstation/ui";
import {
  BotIcon,
  ChevronRightIcon,
  PanelRightOpenIcon,
  SquareTerminalIcon,
} from "lucide-react";
import { useState } from "react";
import { useShell } from "@/app/shell.tsx";
import {
  DelegateSessionActions,
  useDelegateRun,
} from "@/features/panel/DelegateSession.tsx";
import { requestAgent } from "@/features/panel/open-agent.ts";
import { openToolbox } from "@/features/panel/Toolbox.tsx";
import { agentInOutput, delegateArgs, handoffKind } from "./delegate-args.ts";
import type { ToolStep } from "./ToolSteps.tsx";

const AGENTS: Record<string, string> = {
  "claude-code": "Claude Code",
  codex: "Codex",
  antigravity: "Antigravity",
  auto: "Another agent",
};

const seconds = (ms: number) =>
  ms < 1000
    ? `${Math.round(ms)} ms`
    : ms < 60_000
      ? `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`
      : `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`;

/** The last thing the agent wrote or ran, for the line that says what it is doing now. */
function lastLine(output: string | undefined): string | undefined {
  const lines = (output ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
  const last = lines.at(-1);
  return last === undefined
    ? undefined
    : last.length > 120
      ? `${last.slice(0, 119)}…`
      : last;
}

export function DelegateCard({ step }: { step: ToolStep }) {
  const external = handoffKind(step.name, step.arguments?.text) === "outside";
  const shell = useShell();
  const running = step.running === true;
  const failed = step.result?.isError === true;
  const [open, setOpen] = useState(failed);
  const found = useDelegateRun(step.callId, running && external);
  const run = found?.run;
  const asked = delegateArgs(step.arguments?.text);
  const label = !external
    ? asked.agent === undefined
      ? "Workstation agent"
      : asked.agent
    : (AGENTS[
        run?.agent ??
          (asked.agent === undefined || asked.agent === "auto"
            ? agentInOutput(step.result?.output.text)
            : asked.agent) ??
          ""
      ] ?? "Another agent");
  const mode = run?.mode ?? asked.mode;
  const output = step.result?.output.text;
  const now = running ? lastLine(output) : undefined;
  const Icon = external ? SquareTerminalIcon : BotIcon;
  const usage = run?.usage;
  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className="rounded-xl bg-muted/50 text-sm"
    >
      <div className="flex items-center gap-2 px-3 pt-2.5">
        <Icon className="size-4 shrink-0 text-muted-foreground" />
        <span className="font-medium">{label}</span>
        {mode === undefined ? null : (
          <span className="text-xs text-muted-foreground">{mode}</span>
        )}
        <span className="flex-1" />
        {step.result?.durationMs === undefined || running ? null : (
          <span className="text-xs text-muted-foreground tabular-nums">
            {seconds(step.result.durationMs)}
          </span>
        )}
        {external ? null : (
          <IconButton
            label="Open in the panel"
            onClick={() => {
              requestAgent(asked.task ?? "", step.result?.conversationId);
              openToolbox(shell, "agents");
            }}
          >
            <PanelRightOpenIcon />
          </IconButton>
        )}
        {run === undefined || found === undefined ? null : (
          <DelegateSessionActions run={run} terminal={found.terminal} />
        )}
        <StatusIcon
          status={
            running
              ? "working"
              : failed
                ? "failed"
                : run?.status === "stopped"
                  ? "stopped"
                  : "done"
          }
        />
      </div>
      <CollapsibleTrigger
        className="group flex w-full items-start gap-2 px-3 pt-1 pb-2.5 text-left"
        aria-label={`${label}: the task and its output`}
      >
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 break-words">
            {asked.task ?? run?.task ?? "Task not recorded"}
          </span>
          {now === undefined ? null : (
            <span className="shimmer mt-0.5 block truncate font-mono text-xs text-muted-foreground">
              {now}
            </span>
          )}
          {usage?.inputTokens === undefined || running ? null : (
            <span className="mt-0.5 block text-xs text-muted-foreground tabular-nums">
              {usage.inputTokens} in, {usage.outputTokens ?? 0} out
              {usage.costUsd === undefined
                ? ""
                : `, $${usage.costUsd.toFixed(4)}`}
            </span>
          )}
        </span>
        <ChevronRightIcon className="mt-1 size-3.5 shrink-0 text-muted-foreground transition-transform group-data-[panel-open]:rotate-90" />
      </CollapsibleTrigger>
      <CollapsibleContent className="flex flex-col gap-1.5 px-3 pb-3">
        {output === undefined || output === "" ? null : (
          <CodeBlock size="sm" variant={failed ? "destructive" : "default"}>
            <CodeBlockContent wrap className="max-h-80 text-xs">
              {output}
            </CodeBlockContent>
          </CodeBlock>
        )}
        {step.more}
      </CollapsibleContent>
    </Collapsible>
  );
}
