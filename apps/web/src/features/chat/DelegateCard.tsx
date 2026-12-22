// A task handed to another agent, as a card in the conversation: who took it, the task, whether it is still working and
// what it is doing, and how long it took. It opens to the agent's output.

import {
  CodeBlock,
  CodeBlockContent,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  IconButton,
  StatusIcon,
} from "@workstation/ui";
import { BotIcon, ChevronRightIcon, PanelRightOpenIcon } from "lucide-react";
import { useState } from "react";
import { requestAgent } from "@/features/panel/open-agent.ts";
import { useOpenToolbox } from "@/features/split/pane.tsx";
import { delegateArgs } from "./delegate-args.ts";
import type { ToolStep } from "./ToolSteps.tsx";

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
  const openToolbox = useOpenToolbox();
  const running = step.running === true;
  const failed = step.result?.isError === true;
  const [open, setOpen] = useState(failed);
  const asked = delegateArgs(step.arguments?.text);
  const label = asked.agent ?? "Workstation agent";
  const output = step.result?.output.text;
  const now = running ? lastLine(output) : undefined;
  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className="rounded-xl bg-muted/50 text-sm"
    >
      <div className="flex items-center gap-2 px-3 pt-2.5">
        <BotIcon className="size-4 shrink-0 text-muted-foreground" />
        <span className="font-medium">{label}</span>
        <span className="flex-1" />
        {step.result?.durationMs === undefined || running ? null : (
          <span className="text-xs text-muted-foreground tabular-nums">
            {seconds(step.result.durationMs)}
          </span>
        )}
        <IconButton
          label="Open in the panel"
          onClick={() => {
            requestAgent(asked.task ?? "", step.result?.conversationId);
            openToolbox("agents");
          }}
        >
          <PanelRightOpenIcon />
        </IconButton>
        <StatusIcon status={running ? "working" : failed ? "failed" : "done"} />
      </div>
      <CollapsibleTrigger
        className="group flex w-full items-start gap-2 px-3 pt-1 pb-2.5 text-left"
        aria-label={`${label}: the task and its output`}
      >
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 break-words">
            {asked.task ?? "Task not recorded"}
          </span>
          {now === undefined ? null : (
            <span className="shimmer mt-0.5 block truncate font-mono text-xs text-muted-foreground">
              {now}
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
