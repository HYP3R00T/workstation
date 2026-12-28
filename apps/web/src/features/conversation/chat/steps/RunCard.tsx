// A tool made of steps, as one card: each step with how it stands, how often it ran and how long, and the agent that
// did it one press away. It opens to what the run gave.
import type { RunStep } from "@workstation/protocol";
import {
  CodeBlock,
  CodeBlockContent,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Hint,
  IconButton,
  type Status,
  StatusIcon,
} from "@workstation/ui";
import {
  BotIcon,
  ChevronRightIcon,
  PanelRightOpenIcon,
  RouteIcon,
  TerminalIcon,
  WrenchIcon,
} from "lucide-react";
import { useState } from "react";
import { duration } from "@/lib/duration.ts";
import { useNow } from "@/lib/use-now.ts";
import { elapsed } from "@/state/conversations/run-state.ts";
import { requestAgent } from "@/state/window/open-agent.ts";
import { useTools } from "@/state/window/side-tools.ts";
import type { ToolStep } from "./ToolSteps.tsx";

const KIND = { agent: BotIcon, command: TerminalIcon, tool: WrenchIcon };

const STATE: Record<RunStep["state"], { status: Status; label?: string }> = {
  waiting: { status: "asleep", label: "Not yet" },
  working: { status: "working" },
  asking: { status: "waiting" },
  done: { status: "done" },
  back: { status: "queued", label: "Sent the work back" },
  failed: { status: "failed" },
};

function StepRow({
  step,
  live,
  now,
}: {
  step: RunStep;
  live: boolean;
  now: number;
}) {
  const tools = useTools();
  const Icon = KIND[step.kind];
  const busy = step.state === "working" || step.state === "asking";
  // A run that was stopped leaves its step as it was.
  const { status, label } =
    busy && !live ? { status: "stopped" as const } : STATE[step.state];
  const child = step.conversationId;
  return (
    <li className="flex h-7 items-center gap-2">
      <StatusIcon status={status} label={label} />
      <span
        className={
          step.state === "waiting"
            ? "min-w-0 truncate text-muted-foreground"
            : "min-w-0 truncate"
        }
      >
        {step.name.replaceAll("_", " ")}
      </span>
      <Icon className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="flex-1" />
      {step.tries < 2 ? null : (
        <Hint
          label={`Ran ${step.tries} times`}
          render={
            <span className="text-xs text-muted-foreground tabular-nums" />
          }
        >
          ×{step.tries}
        </Hint>
      )}
      {busy && live && step.since !== undefined ? (
        <span className="text-xs text-muted-foreground tabular-nums">
          {elapsed(now - step.since)}
        </span>
      ) : step.ms === undefined ? null : (
        <span className="text-xs text-muted-foreground tabular-nums">
          {duration(step.ms)}
        </span>
      )}
      {child === undefined ? null : (
        <IconButton
          label={`Open the agent of ${step.name}`}
          onClick={() => {
            requestAgent("", child);
            tools.open("agents");
          }}
        >
          <PanelRightOpenIcon />
        </IconButton>
      )}
    </li>
  );
}

export function RunCard({
  step,
  steps,
}: {
  step: ToolStep;
  steps: readonly RunStep[];
}) {
  const live = step.running === true;
  const failed = step.result?.isError === true;
  const now = useNow(1000);
  const [open, setOpen] = useState(failed);
  const output = live ? undefined : step.result?.output.text;
  const status = live
    ? steps.some((item) => item.state === "asking")
      ? "waiting"
      : "working"
    : !failed
      ? "done"
      : steps.some((item) => item.state === "failed")
        ? "failed"
        : "stopped";
  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className="flex flex-col rounded-xl bg-muted/50 px-3 py-2.5 text-sm"
    >
      <div className="flex items-center gap-2">
        <RouteIcon className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 truncate font-medium">
          {step.name.replaceAll("_", " ")}
        </span>
        <span className="flex-1" />
        <StatusIcon status={status} />
      </div>
      <ol aria-label="Steps" className="mt-1.5 flex flex-col">
        {steps.map((item) => (
          <StepRow key={item.name} step={item} live={live} now={now} />
        ))}
      </ol>
      {output === undefined || output === "" ? null : (
        <>
          <CollapsibleTrigger className="group mt-1 flex items-center gap-1.5 self-start text-xs text-muted-foreground">
            <ChevronRightIcon className="size-3.5 transition-transform group-data-[panel-open]:rotate-90" />
            Result
          </CollapsibleTrigger>
          <CollapsibleContent className="flex flex-col gap-1.5 pt-1.5">
            <CodeBlock size="sm" variant={failed ? "destructive" : "default"}>
              <CodeBlockContent wrap className="max-h-80 text-xs">
                {output}
              </CodeBlockContent>
            </CodeBlock>
            {step.more}
          </CollapsibleContent>
        </>
      )}
    </Collapsible>
  );
}
