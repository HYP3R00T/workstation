// The steps of one answer, beside the chat: what the agent said it would do, and under it each thought, command, file and
// question, with what went wrong marked. Everything Core kept of a step is here: its whole input, output and reason.
// The chat's own line opens it (AgentTurn.tsx); the grouping is in activity.ts.
import type { Item, Live, Workspace } from "@workstation/protocol";
import {
  CodeBlock,
  CodeBlockContent,
  cn,
  IconButton,
  PanelHeader,
  Spinner,
} from "@workstation/ui";
import {
  AlertTriangleIcon,
  BotIcon,
  BrainIcon,
  CheckIcon,
  FileIcon,
  GlobeIcon,
  type LucideIcon,
  MessageCircleQuestionIcon,
  MessageSquareIcon,
  SquareTerminalIcon,
  WrenchIcon,
  XIcon,
} from "lucide-react";
import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { studioCard, useStudios } from "@/features/studios/runtime.ts";
import { useNow } from "@/lib/use-now.ts";
import { useShell } from "@/state/shell.ts";
import { useShownAnswer } from "@/state/shown-answer.ts";
import { placeOf } from "@/state/workspace.ts";
import { ActivityMessage } from "./ActivityMessage.tsx";
import { AdminCard, isAdminStep } from "./AdminCard.tsx";
import {
  type ActivityPart,
  type ActivityStep,
  activityOf,
  waitedFor,
} from "./activity.ts";
import { DelegateCard } from "./DelegateCard.tsx";
import { fieldOf } from "./delegate-args.ts";
import { StudioToolCard } from "./StudioToolCard.tsx";
import { answerIn, type StepKind } from "./step-words.ts";
import { isHandoff, pretty, type ToolStep } from "./ToolSteps.tsx";
import { More } from "./transcript-parts.tsx";
import { elapsedWork, turns, workingFor, workTime } from "./work-groups.ts";

/** What the panel reads of a conversation. */
export type ActivitySource = {
  conversationId: number | undefined;
  workspace: Workspace | undefined;
  items: readonly Item[];
  live: Live;
  text: { text: string } | undefined;
  loadFull: (id: number) => Promise<void>;
};

const KINDS: Record<StepKind, { label: string; Icon: LucideIcon }> = {
  thinking: { label: "Thinking", Icon: BrainIcon },
  command: { label: "Commands", Icon: SquareTerminalIcon },
  file: { label: "Files", Icon: FileIcon },
  web: { label: "Web", Icon: GlobeIcon },
  helper: { label: "Helpers", Icon: BotIcon },
  question: { label: "Questions", Icon: MessageCircleQuestionIcon },
  tool: { label: "Other tools", Icon: WrenchIcon },
  message: { label: "Messages", Icon: MessageSquareIcon },
  error: { label: "Errors", Icon: AlertTriangleIcon },
};

/** How much of the window's width sentences and commands need to be read well, in percent. */
const SHARE = 36;

type Filter = StepKind | "failed";

export function ActivityPanel({
  conversation,
  covers = false,
  onClose,
}: {
  conversation: ActivitySource;
  /** It lies over the chat, so it makes room for a question. */
  covers?: boolean;
  onClose: () => void;
}) {
  const { conversationId, items, live, workspace } = conversation;
  const picked = useShownAnswer(conversationId);
  const { items: own, newest } = useMemo(
    () => answerWith(items, picked, live.busy),
    [items, picked, live.busy],
  );
  const working = newest && live.busy;
  const asks = live.asks?.length ?? 0;
  const tools = working ? live.tools : undefined;
  const parts = useMemo(() => activityOf(own, tools), [own, tools]);
  const now = useNow(working && asks === 0 ? 1000 : 60_000);
  const busySince = placeOf(workspace, conversationId).conversation?.busySince;
  const took =
    working && busySince !== undefined
      ? workingFor(own, items, busySince, now)
      : elapsedWork(own);
  const waited = waitedFor(parts);

  const shell = useRef(useShell());
  useEffect(() => {
    if (covers) return;
    const { widen } = shell.current;
    widen(true, SHARE);
    return () => widen(false);
  }, [covers]);

  const before = useRef(asks);
  useEffect(() => {
    if (covers && asks > before.current) onClose();
    before.current = asks;
  }, [covers, asks, onClose]);

  return (
    <aside aria-label="Activity" className="flex h-full min-h-0 flex-col">
      <PanelHeader
        title={
          <>
            Activity
            <span className="ml-2 font-normal text-muted-foreground tabular-nums">
              {[
                took === undefined ? undefined : workTime(took),
                waited < 1000
                  ? undefined
                  : `${workTime(waited)} waiting for you`,
              ]
                .filter((text) => text !== undefined)
                .join(" · ")}
            </span>
          </>
        }
        {...(covers ? { onBack: onClose, backLabel: "Back to the chat" } : {})}
        {...(covers
          ? {}
          : {
              actions: (
                <IconButton label="Close" onClick={onClose}>
                  <XIcon />
                </IconButton>
              ),
            })}
      />
      <Steps
        // Another answer starts folded, and at its own end.
        key={picked ?? "newest"}
        parts={parts}
        working={working}
        writing={working ? conversation.text?.text : undefined}
        loadFull={conversation.loadFull}
      />
    </aside>
  );
}

/** The answer an entry is in, or the newest one. While work goes on that wrote nothing yet, the newest one is empty. */
export function answerWith(
  items: readonly Item[],
  entry: number | undefined,
  busy: boolean,
): { items: readonly Item[]; newest: boolean } {
  const all = turns(items);
  const last = all.at(-1);
  const found =
    entry === undefined
      ? undefined
      : all.find(
          (turn) =>
            turn.kind === "agent" &&
            turn.items.some((item) => item.id === entry),
        );
  if (found?.kind === "agent")
    return { items: found.items, newest: found === last };
  if (busy && last?.kind !== "agent") return { items: [], newest: true };
  const agent = all.findLast((turn) => turn.kind === "agent");
  return { items: agent?.kind === "agent" ? agent.items : [], newest: true };
}

function Steps({
  parts,
  working,
  writing,
  loadFull,
}: {
  parts: readonly ActivityPart[];
  working: boolean;
  writing: string | undefined;
  loadFull: (id: number) => Promise<void>;
}) {
  const [filter, setFilter] = useState<Filter>();
  /** The parts and steps opened or closed by hand. */
  const [turned, setTurned] = useState<ReadonlyMap<string, boolean>>(new Map());
  const turn = (key: string, open: boolean) =>
    setTurned((now) => new Map(now).set(key, open));
  const list = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  // Follows the work while the end is in sight, and stays where the owner reads.
  // biome-ignore lint/correctness/useExhaustiveDependencies: anything new may have moved the end
  useLayoutEffect(() => {
    const box = list.current;
    if (working && atEnd.current && box !== null)
      box.scrollTop = box.scrollHeight;
  }, [parts, writing, working]);

  const all = parts.flatMap((part) => part.steps);
  const failed = all.filter((step) => step.failed).length;
  const kinds = (Object.keys(KINDS) as StepKind[]).flatMap((kind) => {
    const count = all.filter((step) => step.kind === kind).length;
    return count === 0 || kind === "error" ? [] : [{ kind, count }];
  });
  // A filter whose last step went, as errors do when it tries again, would leave an empty list.
  const chosen =
    filter === "failed"
      ? failed > 0
        ? filter
        : undefined
      : kinds.some(({ kind }) => kind === filter)
        ? filter
        : undefined;
  const fits = (step: ActivityStep) =>
    chosen === undefined ||
    (chosen === "failed" ? step.failed : step.kind === chosen);
  const says = writing?.trim() ?? "";
  return (
    <>
      {all.length < 2 ? null : (
        <div className="flex shrink-0 flex-wrap gap-1 px-3 pb-2">
          {failed === 0 ? null : (
            <Chip
              Icon={AlertTriangleIcon}
              label="Failed"
              count={failed}
              pressed={chosen === "failed"}
              warning
              onPress={() =>
                setFilter(chosen === "failed" ? undefined : "failed")
              }
            />
          )}
          {kinds.map(({ kind, count }) => (
            <Chip
              key={kind}
              {...KINDS[kind]}
              count={count}
              pressed={chosen === kind}
              onPress={() => setFilter(chosen === kind ? undefined : kind)}
            />
          ))}
        </div>
      )}
      <div
        ref={list}
        onScroll={({ currentTarget: box }) => {
          atEnd.current =
            box.scrollHeight - box.scrollTop - box.clientHeight < 40;
        }}
        className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-2 pb-6"
      >
        {parts.length === 0 && says === "" ? (
          <p className="px-2 text-sm text-muted-foreground">
            {working ? "Thinking…" : "It took no steps for this answer."}
          </p>
        ) : null}
        {parts.map((part, index) => {
          const steps = part.steps.filter(fits);
          if (chosen !== undefined && steps.length === 0) return null;
          const current = working && says === "" && index === parts.length - 1;
          const open =
            part.heading === undefined ||
            (turned.get(part.key) ??
              (chosen !== undefined || current || parts.length === 1));
          return (
            <section key={part.key} className="flex shrink-0 flex-col">
              {part.heading === undefined ? null : (
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => turn(part.key, !open)}
                  className="flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="flex h-5 shrink-0 items-center">
                    {current ? (
                      <Spinner className="size-4" />
                    ) : (
                      <CheckIcon className="size-4 text-muted-foreground" />
                    )}
                  </span>
                  <span
                    className={cn(
                      "min-w-0 flex-1 break-words",
                      open ? "whitespace-pre-wrap" : "line-clamp-2",
                    )}
                  >
                    {part.heading.replace(/[`*]/g, "")}
                  </span>
                  <span className="flex h-5 shrink-0 items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
                    {part.steps.some((step) => step.failed) ? (
                      <AlertTriangleIcon
                        role="img"
                        aria-label="Something failed here"
                        className="size-3.5 text-warning"
                      />
                    ) : null}
                    {current || part.ms === undefined
                      ? null
                      : workTime(part.ms)}
                  </span>
                </button>
              )}
              {!open
                ? null
                : steps.map((step) => (
                    <StepRow
                      key={step.key}
                      step={step}
                      open={turned.get(step.key) ?? false}
                      onTurn={(next) => turn(step.key, next)}
                      loadFull={loadFull}
                    />
                  ))}
            </section>
          );
        })}
        {says === "" || chosen !== undefined ? null : (
          <p className="flex shrink-0 items-start gap-2 px-2 py-1.5 text-sm">
            <span className="flex h-5 shrink-0 items-center">
              <Spinner className="size-4" />
            </span>
            <span className="line-clamp-4 min-w-0 flex-1 break-words">
              {says}
            </span>
          </p>
        )}
      </div>
    </>
  );
}

function Chip({
  Icon,
  label,
  count,
  pressed,
  warning = false,
  onPress,
}: {
  Icon: LucideIcon;
  label: string;
  count: number;
  pressed: boolean;
  warning?: boolean;
  onPress: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onPress}
      className={cn(
        "flex h-7 items-center gap-1.5 rounded-full bg-muted px-2.5 text-xs tabular-nums outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
        warning ? "text-warning" : "text-muted-foreground",
        pressed && "bg-foreground text-background hover:bg-foreground",
      )}
    >
      <Icon className="size-3.5" />
      {label} {count}
    </button>
  );
}

function StepRow({
  step,
  open,
  onTurn,
  loadFull,
}: {
  step: ActivityStep;
  open: boolean;
  onTurn: (open: boolean) => void;
  loadFull: (id: number) => Promise<void>;
}) {
  if (step.message?.from !== undefined)
    return (
      <div className="py-1 pl-8">
        <ActivityMessage text={step.message.text.text} from={step.message.from}>
          <More
            text={step.message.text}
            onMore={() => step.itemId !== undefined && loadFull(step.itemId)}
          />
        </ActivityMessage>
      </div>
    );
  const { Icon } = KINDS[step.kind];
  const output = step.call?.result?.output.text;
  const answer =
    step.kind === "question" && output !== undefined
      ? answerIn(output)
      : undefined;
  const why = step.failed ? whyIn(step.kind, output) : undefined;
  return (
    <div className="flex flex-col">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => onTurn(!open)}
        className={cn(
          "flex w-full items-start gap-2 rounded-md py-1 pr-2 pl-8 text-left text-xs leading-5 text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
          (open || step.running) && "text-foreground",
        )}
      >
        <span className="flex h-5 shrink-0 items-center">
          <Icon
            role="img"
            aria-label={KINDS[step.kind].label}
            className="size-3.5"
          />
        </span>
        <span className="min-w-0 flex-1 break-words">
          <span className={cn(step.kind === "thinking" && "italic")}>
            {step.title}
          </span>
          {answer === undefined ? null : (
            <span className="ml-1.5 text-success">{answer}</span>
          )}
          {why === undefined || open ? null : (
            <span className="block truncate text-warning">{why}</span>
          )}
        </span>
        <span className="flex h-5 shrink-0 items-center gap-1.5 tabular-nums">
          {step.running || step.ms === undefined || step.ms < 1000
            ? null
            : workTime(step.ms)}
          {step.running ? (
            <Spinner className="size-3.5" />
          ) : step.failed ? (
            <AlertTriangleIcon
              role="img"
              aria-label="Failed"
              className="size-3.5 text-warning"
            />
          ) : step.call?.result === undefined ? null : (
            <CheckIcon className="size-3.5 opacity-60" />
          )}
        </span>
      </button>
      {open ? (
        <div className="flex min-w-0 flex-col gap-1.5 pt-1 pr-2 pb-2 pl-14">
          <Details step={step} loadFull={loadFull} />
        </div>
      ) : null}
    </div>
  );
}

/** The line of an output that says what went wrong: a command ends with it, anything else begins with it. */
function whyIn(kind: StepKind, output = ""): string | undefined {
  const lines = output.split("\n").filter((line) => line.trim() !== "");
  return kind === "command" ? lines.at(-1) : lines[0];
}

/** All that was kept of a step. */
function Details({
  step,
  loadFull,
}: {
  step: ActivityStep;
  loadFull: (id: number) => Promise<void>;
}) {
  const { loaded } = useStudios();
  const load = (id: number | undefined) => () => {
    if (id !== undefined) void loadFull(id);
  };
  if (step.error !== undefined) return <Box failed>{step.error.text}</Box>;
  if (step.text !== undefined)
    return (
      <div className="text-xs leading-5 whitespace-pre-wrap text-muted-foreground">
        {step.text.text}
        <More text={step.text} onMore={load(step.itemId)} />
      </div>
    );
  const { call } = step;
  if (call === undefined) return null;
  const raw = (
    <>
      <Input call={call} />
      {call.arguments === undefined ? null : (
        <More text={call.arguments} onMore={load(step.itemId)} />
      )}
      {call.result === undefined || call.result.output.text === "" ? null : (
        <Box failed={step.failed}>{call.result.output.text}</Box>
      )}
      {call.result === undefined || step.resultId === undefined ? null : (
        <More text={call.result.output} onMore={load(step.resultId)} />
      )}
      {call.result?.diagnostics?.map(({ severity, message }) => (
        <p
          key={`${severity}:${message}`}
          className={cn(
            "text-xs",
            severity === "error" ? "text-warning" : "text-muted-foreground",
          )}
        >
          {message}
        </p>
      ))}
    </>
  );
  if (isHandoff(call))
    return (
      <>
        {isAdminStep(call) ? (
          <AdminCard step={call} />
        ) : (
          <DelegateCard step={call} />
        )}
        {step.failed ? raw : null}
      </>
    );
  if (studioCard(call.name, loaded) !== undefined && !step.failed)
    return <StudioToolCard step={call} fallback={raw} />;
  return raw;
}

/** What a call was given: a command as it was typed, anything else as data. */
function Input({ call }: { call: ToolStep }) {
  const given = call.arguments?.text;
  if (given === undefined || given === "" || given === "{}") return null;
  const command =
    call.name === "bash" || call.name === "run_there"
      ? fieldOf(given, "command")
      : undefined;
  return <Box>{command ?? pretty(given)}</Box>;
}

function Box({
  children,
  failed = false,
}: {
  children: ReactNode;
  failed?: boolean;
}) {
  return (
    <CodeBlock size="sm" className={cn(failed && "ring-1 ring-warning/50")}>
      <CodeBlockContent wrap className="max-h-80 text-xs">
        {children}
      </CodeBlockContent>
    </CodeBlock>
  );
}
