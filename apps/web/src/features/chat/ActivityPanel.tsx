// The steps of one answer, beside the chat: what the agent said it would do, and under it each thought, command, file and
// question, with what went wrong marked. Everything Core kept of a step is here: its whole input, output and reason.
// The chat's own line opens it (AgentTurn.tsx); the grouping is in activity.ts.
import type { HelperPage, Item, Live, Workspace } from "@workstation/protocol";
import {
  cn,
  ErrorLine,
  IconButton,
  PanelHeader,
  Spinner,
} from "@workstation/ui";
import {
  AlertTriangleIcon,
  CheckIcon,
  type LucideIcon,
  SquareIcon,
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
import { Markdown } from "@/components/Markdown.tsx";
import { call } from "@/lib/api.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import { useNow } from "@/lib/use-now.ts";
import { useShell } from "@/state/shell.ts";
import {
  type ShownHelper,
  showHelper,
  useShownAnswer,
  useShownHelper,
} from "@/state/shown-answer.ts";
import { placeOf } from "@/state/workspace.ts";
import { KINDS, StepRow } from "./ActivityStepRow.tsx";
import {
  type ActivityPart,
  type ActivityStep,
  activityOf,
  helperParts,
  waitedFor,
} from "./activity.ts";
import { OpenHandoff, useOpenHandoff } from "./open-handoff.ts";
import type { StepKind } from "./step-words.ts";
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
  const helper = useShownHelper(conversationId);
  const openWork = useOpenHandoff(conversationId, workspace);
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
  const { busySince, helpers } =
    placeOf(workspace, conversationId).conversation ?? {};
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

  if (helper !== undefined && conversationId !== undefined)
    return (
      <HelperActivity
        key={helper.id}
        conversationId={conversationId}
        helper={helper}
        starting={live.tools.some(({ callId }) => callId === helper.id)}
        behind={(helpers ?? []).some(
          ({ id, step }) => id === helper.id || step === helper.id,
        )}
        onBack={() => showHelper(conversationId, undefined)}
        onClose={covers ? undefined : onClose}
      />
    );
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
      <OpenHandoff.Provider value={openWork}>
        <Steps
          // Another answer starts folded, and at its own end.
          key={picked ?? "newest"}
          parts={parts}
          working={working}
          writing={working ? conversation.text?.text : undefined}
          behind={helpers?.map(({ step }) => step)}
          loadFull={conversation.loadFull}
        />
      </OpenHandoff.Provider>
    </aside>
  );
}

/** What one of Claude Code's helpers was asked, does and answered, read again every two seconds while it works. */
function HelperActivity({
  conversationId,
  helper,
  starting,
  behind,
  onBack,
  onClose,
}: {
  conversationId: number;
  helper: ShownHelper;
  /** Its step still runs, so there is more to come even when nothing is saved yet. */
  starting: boolean;
  /** It goes on while the conversation is free, so it can be stopped by itself. */
  behind: boolean;
  onBack: () => void;
  onClose: (() => void) | undefined;
}) {
  const [whole, setWhole] = useState<readonly number[]>([]);
  const [ended, setEnded] = useState(false);
  const [problem, setProblem] = useState<string>();
  const at = `/api/conversations/${conversationId}/helpers/${helper.id}`;
  const { value, failed } = useFetched<HelperPage>(
    whole.length === 0 ? at : `${at}?whole=${whole.join(",")}`,
    ended && !starting && !behind ? 0 : 2000,
  );
  // The page with a text uncut is another address: what was read stays until it is there.
  const last = useRef(value);
  if (value !== undefined) last.current = value;
  const page = last.current;
  const running = page?.running === true;
  const over = page === undefined ? failed : !running;
  useEffect(() => setEnded(over), [over]);
  const now = useNow(running ? 1000 : 60_000);
  const { parts, answer } = useMemo(
    () => helperParts(page?.items ?? [], running),
    [page, running],
  );
  const until = page?.items.at(-1);
  const took =
    page === undefined
      ? undefined
      : running
        ? now - page.since
        : until?.kind === "assistant" && until.workFinishedAt !== undefined
          ? until.workFinishedAt - page.since
          : undefined;
  return (
    <aside aria-label="Helper" className="flex h-full min-h-0 flex-col">
      <PanelHeader
        title={
          <>
            {page?.title ?? (helper.title || "Helper")}
            {took === undefined ? null : (
              <span className="ml-2 font-normal text-muted-foreground tabular-nums">
                {workTime(Math.max(0, took))}
              </span>
            )}
          </>
        }
        onBack={onBack}
        backLabel="Back to the answer"
        actions={
          <>
            {running && behind ? (
              <IconButton
                label="Stop this helper"
                onClick={() =>
                  void call(
                    "POST",
                    `/api/conversations/${conversationId}/helpers/${page.id}/stop`,
                  ).then(setProblem)
                }
              >
                <SquareIcon />
              </IconButton>
            ) : null}
            {onClose === undefined ? null : (
              <IconButton label="Close" onClick={onClose}>
                <XIcon />
              </IconButton>
            )}
          </>
        }
      />
      <ErrorLine>{problem}</ErrorLine>
      {page === undefined ? (
        <p className="px-4 text-sm text-muted-foreground">
          {failed && !starting && !behind
            ? "What this helper did was not kept."
            : "It is starting…"}
        </p>
      ) : (
        <Steps
          parts={parts}
          working={running}
          writing={undefined}
          loadFull={async (id) => setWhole((ids) => [...ids, id])}
          answer={
            answer === undefined ? undefined : (
              <div className="border-t px-2 pt-3 text-sm">
                <Markdown text={answer.text.text} />
                <More
                  text={answer.text}
                  onMore={() => setWhole((ids) => [...ids, answer.itemId])}
                />
              </div>
            )
          }
        />
      )}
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
  behind,
  answer,
  loadFull,
}: {
  parts: readonly ActivityPart[];
  working: boolean;
  writing: string | undefined;
  /** The steps whose work goes on after them. */
  behind?: readonly (string | undefined)[] | undefined;
  /** What it all led to, where no chat beside it says so. */
  answer?: ReactNode;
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
                      step={
                        behind?.includes(step.key) === true
                          ? { ...step, running: true }
                          : step
                      }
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
        {chosen === undefined ? answer : null}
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
