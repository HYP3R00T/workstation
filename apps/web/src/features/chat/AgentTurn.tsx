// What the agent did in one turn: its words, and its thoughts and tool calls folded into groups.

import {
  CARD_TOOL,
  type Item,
  type Live,
  type Text,
  WIDGETS_TOOL,
} from "@workstation/protocol";
import {
  IconButton,
  Message,
  MessageContent,
  MessageFooter,
  Spinner,
  STATUS,
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@workstation/ui";
import {
  ChartGanttIcon,
  CheckIcon,
  CopyIcon,
  GitBranchIcon,
  ListTreeIcon,
} from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { Markdown } from "@/components/Markdown.tsx";
import { CardView } from "@/features/cards/CardView.tsx";
import { cardFrom } from "@/features/cards/card.ts";
import { ReadAloud } from "@/features/media/ReadAloud.tsx";
import { shownWidget, WidgetInChat } from "@/features/widgets/WidgetInChat.tsx";
import { askedTrace } from "@/state/trace.ts";
import { ActivityMessage } from "./ActivityMessage.tsx";
import { isHandoffCall } from "./delegate-args.ts";
import { ErrorGroupRow } from "./ErrorGroupRow.tsx";
import { answeredAfter, type ErrorEntry, groupErrors } from "./error-groups.ts";
import { RunCard } from "./RunCard.tsx";
import { type ToolStep, ToolSteps } from "./ToolSteps.tsx";
import { More, Notice, Thinking, TRACE_BODY } from "./transcript-parts.tsx";
import {
  elapsedWork,
  finalAnswer,
  splitActivity,
  workingFor,
  workTime,
} from "./work-groups.ts";

export function AgentMessage({ children }: { children: ReactNode }) {
  return (
    <Message>
      <MessageContent className="gap-3 text-(length:--chat-text)">
        {children}
      </MessageContent>
    </Message>
  );
}

/** Group a reply's activity so the conversation shows the result and one place to inspect the work. */
export function AgentTurn({
  conversationId,
  items,
  liveTools = [],
  working = false,
  waiting = false,
  busySince,
  earlier = [],
  loadFull,
  onBranch,
  onRetry,
}: {
  /** Where it is, for its steps; none for a turn shown without a conversation. */
  conversationId?: number | undefined;
  items: Item[];
  /** Tries the last answer again; given to the newest turn when the conversation is idle and failed. */
  onRetry?: () => void;
  /** Calls under way now: a call already in the transcript shows its progress from here. */
  liveTools?: Live["tools"];
  working?: boolean;
  waiting?: boolean;
  /** When the conversation began to work, while it does. */
  busySince?: number | undefined;
  /** The conversation's items, to tell this answer's time from that of the one before it. */
  earlier?: readonly Item[];
  loadFull: (id: number) => Promise<void>;
  onBranch?: (at: number, edited?: string) => void;
}) {
  const answer = working ? undefined : finalAnswer(items);
  const results = new Map<string, Extract<Item, { kind: "toolResult" }>>();
  for (const item of items)
    if (item.kind === "toolResult") results.set(item.callId, item);
  const called = new Set<string>();
  const parts: Part[] = [];
  let steps: ToolStep[] = [];
  // Runs of the same error become one row, put in place when something else comes after them.
  let failures: ErrorEntry[] = [];
  const history = items.flatMap((item) =>
    item.kind === "assistant"
      ? [
          {
            id: item.id,
            error: item.error,
            hasText: item.blocks.some(
              (block) => block.type === "text" && block.text.text.trim() !== "",
            ),
          },
        ]
      : [],
  );
  const flushErrors = () => {
    const groups = groupErrors(failures);
    groups.forEach((group, index) => {
      const quiet = answeredAfter(group, history);
      const newest = index === groups.length - 1 && failures.length > 0;
      parts.push({
        key: group.key,
        // What ended the turn stays in sight; the errors before it are part of its work.
        answer: newest && !quiet && !working,
        render: () => (
          <ErrorGroupRow
            group={group}
            quiet={quiet}
            onRetry={newest && !quiet ? onRetry : undefined}
          />
        ),
      });
    });
    failures = [];
  };
  const flush = () => {
    if (steps.length > 0) {
      const run = steps;
      parts.push({
        key: `steps-${run[0]?.callId}`,
        work: run,
        render: (flat) => <ToolSteps steps={run} flat={flat} />,
      });
      steps = [];
    }
    flushErrors();
  };
  const stepOf = (
    callId: string,
    name: string,
    args: Text | undefined,
  ): ToolStep => {
    const result = results.get(callId);
    const underway =
      result === undefined
        ? liveTools.find((tool) => tool.callId === callId)
        : undefined;
    const parts = result?.steps ?? underway?.steps;
    return {
      callId,
      name,
      ...(parts === undefined ? {} : { steps: parts }),
      ...(underway === undefined
        ? {}
        : {
            // One that sleeps until an agent or a step has ended is at work.
            running:
              underway.status === "running" ||
              underway.status === "waiting" ||
              (underway.status === "sleeping" &&
                isHandoffCall(name, args?.text)),
            ...(underway.output === undefined
              ? {}
              : {
                  result: {
                    isError: false,
                    output: {
                      ...underway.output,
                      text: `${underway.output.truncated ? "…" : ""}${underway.output.text}`,
                    },
                  },
                }),
          }),
      ...(args === undefined ? {} : { arguments: args }),
      ...(result === undefined
        ? {}
        : {
            result,
            more: (
              <More text={result.output} onMore={() => loadFull(result.id)} />
            ),
          }),
    };
  };
  for (const item of items) {
    if (item.kind === "toolResult") {
      // A result whose call is on an older page.
      if (!called.has(item.callId))
        steps.push(stepOf(item.callId, item.name, undefined));
      continue;
    }
    if (item.kind === "user" && item.from !== undefined) {
      flush();
      const from = item.from;
      parts.push({
        key: `activity-${item.id}`,
        render: () => (
          <ActivityMessage text={item.text.text} from={from}>
            <More text={item.text} onMore={() => loadFull(item.id)} />
          </ActivityMessage>
        ),
      });
      continue;
    }
    if (item.kind !== "assistant") continue;
    item.blocks.forEach((block, index) => {
      const key = `${item.id}-${index}`;
      if (block.type === "toolCall") {
        flushErrors();
        called.add(block.callId);
        // A card is part of the answer, not of the work; one that was refused stays a step with its reason.
        const card =
          block.name === CARD_TOOL &&
          results.get(block.callId)?.isError === false
            ? cardFrom(block.arguments)
            : undefined;
        if (card !== undefined) {
          flush();
          parts.push({
            key: block.callId,
            answer: true,
            render: () => (
              <CardView callId={block.callId} itemId={item.id} card={card} />
            ),
          });
          return;
        }
        const run = stepOf(block.callId, block.name, block.arguments);
        const runSteps = run.steps;
        if (runSteps !== undefined) {
          flush();
          parts.push({
            key: block.callId,
            // In sight while it works and after, as it is work of its own.
            answer: true,
            render: () => <RunCard step={run} steps={runSteps} />,
          });
          return;
        }
        const shown =
          block.name === WIDGETS_TOOL &&
          results.get(block.callId)?.isError === false
            ? shownWidget(block.arguments)
            : undefined;
        if (shown !== undefined) {
          flush();
          parts.push({
            key: block.callId,
            answer: true,
            render: () => <WidgetInChat id={shown} />,
          });
          return;
        }
        steps.push(stepOf(block.callId, block.name, block.arguments));
        return;
      }
      if (block.type === "text") {
        if (block.text.text.trim() === "") return;
        flush();
        parts.push({
          key,
          answer: item.id === answer?.id,
          render: () => (
            <div>
              <Markdown text={block.text.text} />
              <More text={block.text} onMore={() => loadFull(item.id)} />
            </div>
          ),
        });
        return;
      }
      // Some models send an empty thinking block even when they did not reason: show nothing for it.
      if (block.text.text.trim() === "") return;
      flush();
      parts.push({
        key,
        work: [],
        render: () => <Thinking text={block.text.text} />,
      });
    });
    if (item.stopReason === "aborted") {
      flush();
      parts.push({
        key: `${item.id}-stopped`,
        render: () => <Notice tone="warning">This answer was stopped.</Notice>,
      });
    }
    if (item.error !== undefined) {
      if (steps.length > 0) flush();
      failures.push({ id: item.id, error: item.error });
    }
  }
  for (const tool of liveTools)
    if (!called.has(tool.callId) && !results.has(tool.callId))
      steps.push(stepOf(tool.callId, tool.name, undefined));
  flush();
  const { activity, reply } = splitActivity(parts);
  const words =
    answer?.blocks
      .flatMap((block) => (block.type === "text" ? [block.text.text] : []))
      .join("\n\n") ?? "";
  const last = items.findLast((item) => item.kind === "assistant");
  const status = waiting
    ? STATUS.waiting.label
    : working
      ? "Working"
      : answer !== undefined
        ? "Worked"
        : last?.stopReason === "aborted"
          ? "Stopped"
          : last?.error !== undefined
            ? STATUS.failed.label
            : "Activity";
  return (
    <Message className="group/turn flex-col">
      <MessageContent className="gap-3 text-(length:--chat-text)">
        {activity.length > 0 || working ? (
          <WorkGroup
            parts={activity}
            took={elapsedWork(items)}
            status={status}
            running={
              busySince === undefined
                ? undefined
                : (now) => workingFor(items, earlier, busySince, now)
            }
          />
        ) : null}
        {reply.map((part) => (
          <div key={part.key}>{part.render(false)}</div>
        ))}
      </MessageContent>
      {working || last === undefined ? null : (
        <MessageFooter className="-mt-1 -ml-1.5 gap-0.5 px-0">
          {words === "" ? null : <CopyAction text={words} />}
          {words === "" ? null : <ReadAloud text={words} />}
          {conversationId === undefined ? null : (
            <IconButton
              className="text-muted-foreground"
              label="Steps, times and tokens"
              onClick={() => askedTrace.set({ conversationId, entry: last.id })}
            >
              <ChartGanttIcon />
            </IconButton>
          )}
          {onBranch === undefined || answer === undefined ? null : (
            <IconButton
              className="text-muted-foreground"
              label="Branch in a new conversation"
              onClick={() => onBranch(answer.id)}
            >
              <GitBranchIcon />
            </IconButton>
          )}
        </MessageFooter>
      )}
    </Message>
  );
}

type Part = {
  key: string;
  answer?: boolean;
  work?: ToolStep[];
  render: (flat: boolean) => ReactNode;
};

function WorkGroup({
  parts,
  took,
  status,
  running,
}: {
  parts: readonly Part[];
  took: number | undefined;
  status: string;
  /** How long it has worked at a moment, while it does. */
  running: ((now: number) => number) | undefined;
}) {
  const current = parts
    .flatMap((part) => part.work ?? [])
    .findLast((step) => step.running);
  const [now, setNow] = useState(Date.now);
  const ticking = status === "Working" && running !== undefined;
  useEffect(() => {
    if (!ticking) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [ticking]);
  const soFar = ticking ? running(now) : 0;
  const title =
    status === "Worked" && took !== undefined
      ? `Worked for ${workTime(took)}`
      : soFar >= 1000
        ? `Working for ${workTime(soFar)}`
        : status;
  const line = (
    <TraceLine>
      <TraceIcon>
        {status === "Working" ? (
          <Spinner className="size-3.5" />
        ) : (
          <ListTreeIcon className="size-3.5" />
        )}
      </TraceIcon>
      <TraceTitle
        title={
          status === "Worked" && took !== undefined
            ? "Elapsed run time, including waits within the run"
            : undefined
        }
      >
        {title}
      </TraceTitle>
      {current === undefined || status !== "Working" ? null : (
        <span className="truncate text-muted-foreground">
          {current.name === "admin_delegate"
            ? "Handing off to the project"
            : "Using tools"}
        </span>
      )}
    </TraceLine>
  );
  return (
    <Trace>
      {parts.length === 0 ? (
        line
      ) : (
        <TraceCollapsible>
          <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
          <TraceCollapsibleContent className={`${TRACE_BODY} gap-1.5`}>
            {parts.map((part) => (
              <div key={part.key}>{part.render(true)}</div>
            ))}
          </TraceCollapsibleContent>
        </TraceCollapsible>
      )}
    </Trace>
  );
}

export function CopyAction({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <IconButton
      className="text-muted-foreground"
      label={copied ? "Copied" : "Copy"}
      onClick={() =>
        void navigator.clipboard
          .writeText(text)
          .then(() => setCopied(true))
          .catch(() => undefined)
      }
    >
      {copied ? <CheckIcon /> : <CopyIcon />}
    </IconButton>
  );
}
