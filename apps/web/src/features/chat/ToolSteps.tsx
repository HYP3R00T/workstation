// The agent's tool calls as compact lines: each call and its output share one line that opens to both, and a run of
// calls in a row folds into one "N steps" line, so tool work takes little room in the transcript.
import type { Text } from "@workstation/protocol";
import {
  CodeBlock,
  CodeBlockContent,
  cn,
  Spinner,
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@workstation/ui";
import {
  CheckIcon,
  CircleAlertIcon,
  ListTreeIcon,
  WrenchIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { kindOf } from "@/features/files/kinds.ts";
import { FileCard } from "@/features/files/viewer.tsx";
import { DelegateCallActions } from "@/features/panel/DelegateSession.tsx";
import { studioCard, useStudios } from "@/features/studios/runtime.ts";
import { StudioToolCard } from "@/features/studios/StudioToolCard.tsx";
import { ADMIN_STEPS, AdminCard } from "./AdminCard.tsx";
import { DelegateCard } from "./DelegateCard.tsx";
import { handoffKind } from "./delegate-args.ts";

/** One tool call with what came back, when it has. */
export type ToolStep = {
  callId: string;
  name: string;
  /** Its arguments as JSON; absent for a result whose call is on an older page. */
  arguments?: Text;
  result?: {
    isError: boolean;
    output: Text;
    /** Durable's remarks about the call, such as a cut output. */
    diagnostics?: readonly {
      severity: "info" | "warn" | "error";
      message: string;
    }[];
    durationMs?: number;
    /** The child conversation a subagent call ran in. */
    conversationId?: number;
  };
  /** Runs now; its output so far is `result.output`. */
  running?: boolean;
  /** Shows the rest of a cut output. */
  more?: ReactNode;
};

/** Whether a step hands a task to another agent, or changes the instance for the owner to see. */
const isHandoff = (step: Pick<ToolStep, "name" | "arguments">): boolean =>
  ADMIN_STEPS.has(step.name) ||
  handoffKind(step.name, step.arguments?.text) !== undefined;

/** A step drawn as a card of its own, never folded away: a hand-off, or a studio tool its studio draws. */
export function isCardStep(
  step: Pick<ToolStep, "name" | "arguments">,
): boolean {
  return isHandoff(step) || studioCard(step.name) !== undefined;
}

const BODY = "ml-0 border-l-0 pl-6";

/** The files a run of steps wrote that the viewer can show, as cards under them. */
function writtenFiles(steps: readonly ToolStep[]): string[] {
  const paths: string[] = [];
  for (const step of steps) {
    if (step.name !== "write" || step.result?.isError === true) continue;
    try {
      const path = (
        JSON.parse(step.arguments?.text ?? "{}") as { path?: unknown }
      ).path;
      if (typeof path === "string" && kindOf(path) !== undefined)
        if (!paths.includes(path)) paths.push(path);
    } catch {}
  }
  return paths;
}

/** One step as one line, or several as one folded line; a file written along the way gets a card under it. */
export function ToolSteps({
  steps,
  flat = false,
}: {
  steps: ToolStep[];
  /** Inside a folded run of work: every step its own line, not folded again. */
  flat?: boolean;
}) {
  const files = writtenFiles(steps);
  if (files.length === 0) return <ToolStepsLines steps={steps} flat={flat} />;
  return (
    <div className="flex flex-col gap-1.5">
      <ToolStepsLines steps={steps} flat={flat} />
      {files.map((path) => (
        <FileCard key={path} path={path} />
      ))}
    </div>
  );
}

function ToolStepsLines({
  steps,
  flat = false,
}: {
  steps: ToolStep[];
  flat?: boolean;
}) {
  const { loaded } = useStudios();
  const card = (step: ToolStep) =>
    isHandoff(step) || studioCard(step.name, loaded) !== undefined;
  // A task handed to another agent is a card of its own, never folded into "N steps"; so is a studio's own card.
  if (steps.some(card)) {
    const parts: ReactNode[] = [];
    let run: ToolStep[] = [];
    const flush = () => {
      if (run.length > 0)
        parts.push(<ToolStepsLines key={`r-${run[0]?.callId}`} steps={run} />);
      run = [];
    };
    for (const step of steps) {
      if (!card(step)) {
        run.push(step);
        continue;
      }
      flush();
      parts.push(
        !isHandoff(step) ? (
          <StudioToolCard
            key={step.callId}
            step={step}
            fallback={<ToolStepLine step={step} />}
          />
        ) : ADMIN_STEPS.has(step.name) ? (
          <AdminCard key={step.callId} step={step} />
        ) : (
          <DelegateCard key={step.callId} step={step} />
        ),
      );
    }
    flush();
    return <div className="flex flex-col gap-1.5">{parts}</div>;
  }
  if (steps.length === 1 && steps[0] !== undefined)
    return <ToolStepLine step={steps[0]} />;
  if (flat)
    return (
      <div className="flex flex-col gap-1.5">
        {steps.map((step) => (
          <ToolStepLine key={step.callId} step={step} />
        ))}
      </div>
    );
  const failed = steps.filter((step) => step.result?.isError).length;
  const running = steps.some((step) => step.running);
  const names = [...new Set(steps.map((step) => step.name))];
  return (
    <Trace>
      <TraceCollapsible>
        <TraceCollapsibleTrigger>
          <TraceLine
            status={running ? "running" : undefined}
            className="text-xs"
          >
            <TraceIcon>
              {running ? (
                <Spinner className="size-3.5" />
              ) : (
                <ListTreeIcon className="size-3.5" />
              )}
            </TraceIcon>
            <TraceTitle className="font-medium">
              {steps.length} steps
            </TraceTitle>
            <TraceDescription className="truncate font-mono">
              {names.join(", ")}
            </TraceDescription>
            {failed > 0 ? (
              <span className="text-destructive">{failed} failed</span>
            ) : null}
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent className={`${BODY} gap-2.5`}>
          {steps.map((step) => (
            <ToolStepLine key={step.callId} step={step} />
          ))}
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  );
}

function ToolStepLine({ step }: { step: ToolStep }) {
  const failed = step.result?.isError === true;
  const summary = summarize(step.arguments?.text);
  const args = step.arguments?.text;
  const output = step.result?.output.text;
  return (
    <Trace>
      <TraceCollapsible defaultOpen={failed}>
        <TraceCollapsibleTrigger>
          <TraceLine
            status={step.running ? "running" : failed ? "error" : undefined}
            className="text-xs"
          >
            <TraceIcon>
              {step.running ? (
                <Spinner className="size-3.5" />
              ) : failed ? (
                <CircleAlertIcon className="size-3.5" />
              ) : (
                <WrenchIcon className="size-3.5" />
              )}
            </TraceIcon>
            <TraceTitle className="shrink-0 font-mono font-medium">
              {step.name}
            </TraceTitle>
            {summary === undefined ? null : (
              <TraceDescription className="truncate font-mono">
                {summary}
              </TraceDescription>
            )}
            {step.result?.durationMs === undefined || step.running ? null : (
              <span className="shrink-0 text-muted-foreground tabular-nums">
                {duration(step.result.durationMs)}
              </span>
            )}
            {step.result !== undefined && !failed && !step.running ? (
              <CheckIcon className="size-3 shrink-0 opacity-60" />
            ) : null}
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent className={`${BODY} gap-2.5`}>
          {handoffKind(step.name, step.arguments?.text) === "outside" ? (
            <DelegateCallActions
              callId={step.callId}
              running={step.running === true}
            />
          ) : null}
          {args === undefined || args === "" || args === "{}" ? null : (
            <CodeBlock size="sm">
              <CodeBlockContent wrap className="max-h-48 text-xs">
                {pretty(args)}
              </CodeBlockContent>
            </CodeBlock>
          )}
          {output === undefined || output === "" ? null : (
            <CodeBlock size="sm" variant={failed ? "destructive" : "default"}>
              <CodeBlockContent wrap className="max-h-80 text-xs">
                {output}
              </CodeBlockContent>
            </CodeBlock>
          )}
          {step.result?.diagnostics?.map((diagnostic) => (
            <p
              key={`${diagnostic.severity}:${diagnostic.message}`}
              className={cn(
                "text-xs",
                diagnostic.severity === "error"
                  ? "text-destructive"
                  : "text-muted-foreground",
              )}
            >
              {diagnostic.message}
            </p>
          ))}
          {step.more}
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  );
}

/** The one argument that says what a call is about (a path, a command, a query), or the first short text one. */
export function summarize(json: string | undefined): string | undefined {
  if (json === undefined) return undefined;
  let args: unknown;
  try {
    args = JSON.parse(json);
  } catch {
    return undefined;
  }
  if (args === null || typeof args !== "object") return undefined;
  const record = args as Record<string, unknown>;
  for (const key of [
    "path",
    "command",
    "query",
    "pattern",
    "url",
    "question",
  ]) {
    const value = record[key];
    if (typeof value === "string" && value.trim() !== "") return oneLine(value);
  }
  const first = Object.values(record).find(
    (value): value is string =>
      typeof value === "string" && value.trim() !== "",
  );
  return first === undefined ? undefined : oneLine(first);
}

function duration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`;
  return `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`;
}

function oneLine(text: string): string {
  const line = text.trim().split("\n")[0] ?? "";
  return line.length > 80 ? `${line.slice(0, 79)}…` : line;
}

function pretty(json: string): string {
  try {
    return JSON.stringify(JSON.parse(json), null, 2);
  } catch {
    return json;
  }
}
