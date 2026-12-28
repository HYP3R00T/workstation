// What the agent answered in one turn, with one line over it that opens the steps it took.

import {
  ARTIFACT_TOOL,
  artifactIn,
  CARD_TOOL,
  failureOf,
  type Item,
  type Live,
  WIDGETS_TOOL,
} from "@workstation/protocol";
import {
  cn,
  IconButton,
  Message,
  MessageContent,
  MessageFooter,
  Spinner,
  STATUS,
} from "@workstation/ui";
import {
  ChartGanttIcon,
  CheckIcon,
  CopyIcon,
  GitBranchIcon,
  ListTreeIcon,
} from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { Markdown } from "@/components/Markdown.tsx";
import { ArtifactCard } from "@/features/apps/artifacts/ArtifactCard.tsx";
import {
  shownWidget,
  WidgetInChat,
} from "@/features/apps/widgets/WidgetInChat.tsx";
import { CardView } from "@/features/conversation/cards/CardView.tsx";
import { cardFrom } from "@/features/conversation/cards/card.ts";
import {
  type ActivityPart,
  activityOf,
  countSteps,
  errorsIn,
  isAnswer,
  nowDoing,
  resultsIn,
  stepOf,
  wentBehind,
} from "@/features/conversation/chat/steps/activity.ts";
import { RunCard } from "@/features/conversation/chat/steps/RunCard.tsx";
import {
  elapsedWork,
  finalAnswer,
  workingFor,
  workTime,
} from "@/features/conversation/chat/steps/work-groups.ts";
import { fieldOf } from "@/features/conversation/chat/workers/delegate-args.ts";
import { FileCard } from "@/features/conversation/files/viewer.tsx";
import { ReadAloud } from "@/features/conversation/media/ReadAloud.tsx";
import { kindOf } from "@/lib/file-kinds.ts";
import { showAnswer, useShownAnswer } from "@/state/window/shown-answer.ts";
import { useTools } from "@/state/window/side-tools.ts";
import { askedTrace } from "@/state/window/trace.ts";
import { ErrorGroupRow, PassedLimit } from "./ErrorGroupRow.tsx";
import { More, Notice } from "./transcript-parts.tsx";

export function AgentMessage({ children }: { children: ReactNode }) {
  return (
    <Message>
      <MessageContent className="gap-3 text-(length:--chat-text)">
        {children}
      </MessageContent>
    </Message>
  );
}

/**
 * An answer in the chat: one line that says how long it took, and what is for the owner to read. The steps that led to
 * it are beside the chat (ActivityPanel.tsx); which is which is decided in activity.ts.
 */
export function AgentTurn({
  conversationId,
  items,
  liveTools = [],
  writing,
  working = false,
  waiting = false,
  newest = false,
  steered = false,
  busySince,
  earlier = [],
  loadFull,
  onBranch,
  onRetry,
  onSteps,
}: {
  /** Where it is, for its steps; none for a turn shown without a conversation. */
  conversationId?: number | undefined;
  items: Item[];
  /** Tries the last answer again; given to the newest turn when the conversation is idle and failed. */
  onRetry?: () => void;
  /** Calls under way now: a call already in the transcript shows its progress from here. */
  liveTools?: Live["tools"];
  /** What is being written now. */
  writing?: string | undefined;
  working?: boolean;
  waiting?: boolean;
  /** The conversation's newest answer, which the panel follows while it shows it. */
  newest?: boolean;
  /** The owner wrote while it worked, and it went on with that. */
  steered?: boolean;
  /** When the conversation began to work, while it does. */
  busySince?: number | undefined;
  /** The conversation's items, to tell this answer's time from that of the one before it. */
  earlier?: readonly Item[];
  loadFull: (id: number) => Promise<void>;
  onBranch?: (at: number, edited?: string) => void;
  /** Shows the steps where there is no panel beside this. */
  onSteps?: () => void;
}) {
  const answer = working ? undefined : finalAnswer(items);
  const parts = useMemo(() => activityOf(items, liveTools), [items, liveTools]);
  const reply = replyOf({
    conversationId,
    items,
    liveTools,
    working,
    loadFull,
    onRetry,
    past: !newest,
  });
  const words =
    answer?.blocks
      .flatMap((block) => (block.type === "text" ? [block.text.text] : []))
      .join("\n\n") ?? "";
  const last = items.findLast((item) => item.kind === "assistant");
  const status = waiting
    ? STATUS.waiting.label
    : working
      ? "Working"
      : answer !== undefined || (steered && last?.stopReason === "toolUse")
        ? "Worked"
        : // One that was stopped between two steps ends with the step before.
          last?.stopReason === "aborted" || last?.stopReason === "toolUse"
          ? "Stopped"
          : last?.error !== undefined
            ? STATUS.failed.label
            : "Activity";
  // Nothing else came of it.
  if (
    !newest &&
    last?.error !== undefined &&
    failureOf(last.error).kind === "limit" &&
    items.every((item) => item.kind === "assistant" && item.blocks.length === 0)
  )
    return <PassedLimit text={last.error} />;
  return (
    <Message className="group/turn flex-col">
      <MessageContent className="gap-3 text-(length:--chat-text)">
        {parts.length > 0 || working ? (
          <TimeLine
            conversationId={conversationId}
            entry={newest ? undefined : items.at(-1)?.id}
            newest={newest}
            has={(id) => items.some((item) => item.id === id)}
            parts={parts}
            writing={writing}
            took={elapsedWork(items)}
            behind={steered && wentBehind(items)}
            status={status}
            onSteps={onSteps}
            running={
              busySince === undefined
                ? undefined
                : (now) => workingFor(items, earlier, busySince, now)
            }
          />
        ) : null}
        {reply.map((part) => (
          <div key={part.key}>{part.shown}</div>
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
  shown: ReactNode;
  /** The artifact it is of. */
  artifact?: string;
};

/** What stays in the chat: answers, cards, files made to be looked at, and why an answer ended without one. */
function replyOf({
  conversationId,
  items,
  liveTools,
  working,
  loadFull,
  onRetry,
  past,
}: {
  conversationId: number | undefined;
  items: readonly Item[];
  liveTools: Live["tools"];
  working: boolean;
  loadFull: (id: number) => Promise<void>;
  onRetry: (() => void) | undefined;
  /** Something came after it. */
  past: boolean;
}): Part[] {
  const results = resultsIn(items);
  const parts: Part[] = [];
  const files: string[] = [];
  /** The files that are artifacts, which have a card of their own. */
  const shown: string[] = [];
  /** The last thing said on the way, for an answer that never came. */
  let said: Part | undefined;
  let answered = false;
  for (const item of items) {
    if (item.kind !== "assistant") continue;
    item.blocks.forEach((block, index) => {
      if (block.type === "text") {
        if (block.text.text.trim() === "") return;
        const part = {
          key: `${item.id}-${index}`,
          shown: (
            <>
              <Markdown text={block.text.text} />
              <More text={block.text} onMore={() => loadFull(item.id)} />
            </>
          ),
        };
        if (isAnswer(item, block)) {
          parts.push(part);
          answered = true;
          said = undefined;
        } else said = part;
        return;
      }
      if (block.type !== "toolCall") return;
      const { callId: key, name } = block;
      const result = results.get(key);
      const step = stepOf(key, name, block.arguments, result, liveTools);
      if (step.steps !== undefined) {
        // In sight while it works and after, as it is work of its own.
        const more =
          result === undefined
            ? {}
            : {
                more: (
                  <More
                    text={result.output}
                    onMore={() => loadFull(result.id)}
                  />
                ),
              };
        parts.push({
          key,
          shown: <RunCard step={{ ...step, ...more }} steps={step.steps} />,
        });
        return;
      }
      // One that was refused stays a step with its reason.
      if (result?.isError !== false) return;
      const card = name === CARD_TOOL ? cardFrom(block.arguments) : undefined;
      if (card !== undefined)
        parts.push({
          key,
          shown: <CardView callId={key} itemId={item.id} card={card} />,
        });
      const widget =
        name === WIDGETS_TOOL ? shownWidget(block.arguments) : undefined;
      if (widget !== undefined)
        parts.push({ key, shown: <WidgetInChat id={widget} /> });
      const artifact =
        name === ARTIFACT_TOOL ? artifactIn(result.output.text) : undefined;
      if (artifact !== undefined) {
        // One card for all its versions in this answer.
        const at = parts.findIndex((part) => part.artifact === artifact.id);
        if (at >= 0) parts.splice(at, 1);
        parts.push({
          key,
          artifact: artifact.id,
          shown: <ArtifactCard {...artifact} conversationId={conversationId} />,
        });
        shown.push(fieldOf(block.arguments.text, "file") ?? "");
      }
      const file =
        name === "write" ? fieldOf(block.arguments.text, "path") : undefined;
      if (file !== undefined && toLookAt(file) && !files.includes(file))
        files.push(file);
    });
  }
  if (working) return parts;
  const end = items.findLast((item) => item.kind === "assistant");
  if (said !== undefined && (!answered || end?.stopReason === "aborted"))
    parts.push(said);
  // Many files are a change to a project, which has its own card under the answer.
  const alone = files.filter((path) => !shown.includes(path));
  if (alone.length <= MOST_FILES)
    for (const path of alone)
      parts.push({ key: `file-${path}`, shown: <FileCard path={path} /> });
  if (end?.stopReason === "aborted")
    parts.push({
      key: "stopped",
      shown: <Notice tone="warning">This answer was stopped.</Notice>,
    });
  // What ended the answer stays in sight; the errors it went on from are among its steps.
  const error = errorsIn(items).at(-1);
  if (error !== undefined && !error.answered && end?.error !== undefined)
    parts.push({
      key: error.group.key,
      shown:
        past && error.group.kind === "limit" ? (
          <PassedLimit text={error.group.text} />
        ) : (
          <ErrorGroupRow group={error.group} onRetry={onRetry} />
        ),
    });
  return parts;
}

const MOST_FILES = 3;

/** Whether a file is made to be looked at, rather than code or notes. */
const toLookAt = (path: string): boolean => {
  const kind = kindOf(path);
  return kind !== undefined && kind !== "code" && kind !== "text";
};

/** The line over an answer: how long it took, and what is being done now. It opens the steps. */
function TimeLine({
  conversationId,
  entry,
  newest,
  has,
  parts,
  writing,
  took,
  behind,
  status,
  running,
  onSteps,
}: {
  conversationId: number | undefined;
  entry: number | undefined;
  newest: boolean;
  has: (entry: number) => boolean;
  parts: readonly ActivityPart[];
  writing: string | undefined;
  took: number | undefined;
  /** A step of it went on in the background. */
  behind: boolean;
  status: string;
  /** How long it has worked at a moment, while it does. */
  running: ((now: number) => number) | undefined;
  onSteps: (() => void) | undefined;
}) {
  const tools = useTools(conversationId);
  const picked = useShownAnswer(conversationId);
  const open =
    onSteps === undefined &&
    tools.view === "activity" &&
    (picked === undefined ? newest : has(picked));
  const [now, setNow] = useState(Date.now);
  const working = status === "Working";
  const ticking = working && running !== undefined;
  useEffect(() => {
    if (!ticking) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [ticking]);
  const soFar = ticking ? running(now) : 0;
  const title =
    status === "Worked" && took !== undefined
      ? `Worked for ${workTime(took)}`
      : status === "Stopped" && took !== undefined
        ? `Stopped after ${workTime(took)}`
        : soFar >= 1000
          ? workTime(soFar)
          : status;
  const steps = countSteps(parts);
  const doing = working
    ? nowDoing(parts, writing)
    : steps === 0
      ? undefined
      : `· ${steps} ${steps === 1 ? "step" : "steps"}${behind ? ", one moved to the background" : ""}`;
  const press = () => {
    if (onSteps !== undefined) return onSteps();
    if (conversationId === undefined) return;
    if (open) return tools.close();
    showAnswer(conversationId, entry);
    tools.open("activity");
  };
  return (
    <button
      type="button"
      aria-expanded={open}
      title={open ? "Hide the steps" : "Show the steps"}
      onClick={press}
      className={cn(
        "-mx-2 flex h-8 w-fit max-w-[calc(100%+1rem)] items-center gap-2 rounded-lg px-2 text-left text-sm text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
        open && "bg-muted text-foreground",
      )}
    >
      {working ? (
        <Spinner className="size-4 shrink-0" />
      ) : (
        <ListTreeIcon className="size-4 shrink-0" />
      )}
      <span className="shrink-0 font-medium tabular-nums">{title}</span>
      {doing === undefined ? null : (
        <span className="min-w-0 truncate">{doing}</span>
      )}
    </button>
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
