// The answers of one group, newest first, a few at a time. Each opens to who asked, how long it took and what it ran.
import type {
  WorkAnswer,
  WorkAnswers,
  WorkGrouping,
  WorkSteps,
} from "@workstation/protocol";
import { Button, cn, ErrorLine } from "@workstation/ui";
import { useState } from "react";
import { useFetched } from "@/lib/use-fetched.ts";
import { elapsed } from "@/state/conversations/run-state.ts";
import { Ran } from "./Ran.tsx";
import { useWork } from "./use-work.ts";
import { ASKED, tokensText, whenText } from "./words.ts";

/** How many show at first, and how many more with each click. */
const FEW = 5;
const STEPS = 20;

export const INSIDE = "mb-3 ml-2 border-l border-foreground/10 pl-2";

export const More = ({ onClick }: { onClick: () => void }) => (
  <Button
    variant="ghost"
    size="sm"
    className="ml-1 text-muted-foreground"
    onClick={onClick}
  >
    Show more
  </Button>
);

export function Answers({
  query,
  group,
  again,
  now,
  modelName,
  onOpen,
}: {
  /** The filters and the group, as Core reads them. */
  query: string;
  group: WorkGrouping;
  again: string;
  now: number;
  modelName: (key: string) => string;
  onOpen: (id: number) => void;
}) {
  const [count, setCount] = useState(FEW);
  const [open, setOpen] = useState<number>();
  const { value, failed } = useWork<WorkAnswers>(
    `/api/work/answers?${query}&count=${count}`,
    again,
  );
  if (value === undefined)
    return failed ? (
      <ErrorLine className="ml-8 text-sm">
        Core did not answer with this work.
      </ErrorLine>
    ) : null;
  return (
    <div className={INSIDE}>
      <ul>
        {value.answers.map((answer) => (
          <li key={answer.id}>
            <Answer
              answer={answer}
              group={group}
              now={now}
              modelName={modelName}
              open={open === answer.id}
              onFlip={() => setOpen(open === answer.id ? undefined : answer.id)}
              onOpen={onOpen}
            />
          </li>
        ))}
      </ul>
      {value.more ? <More onClick={() => setCount(count + FEW)} /> : null}
    </div>
  );
}

function Answer({
  answer,
  group,
  now,
  modelName,
  open,
  onFlip,
  onOpen,
}: {
  answer: WorkAnswer;
  group: WorkGrouping;
  now: number;
  modelName: (key: string) => string;
  open: boolean;
  onFlip: () => void;
  onOpen: (id: number) => void;
}) {
  const { text, outcome } = answer;
  const bad = outcome === "failed";
  const title = answer.title ?? "A deleted conversation";
  // In its own conversation's group, the words say more than the same title each time.
  const inOwn = group === "conversation" && text !== undefined;
  const meta = [
    answer.helper ? "a helper" : undefined,
    group === "project" || group === "conversation"
      ? undefined
      : answer.projectName,
    group === "model" ? undefined : answer.models.map(modelName).join(", "),
    outcome === "stopped" ? "stopped" : undefined,
    whenText(answer.at, now),
  ].filter(Boolean);
  const words = cn("truncate", bad && "text-destructive");
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        onClick={onFlip}
        className={cn(
          "grid w-full grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 rounded-lg px-3 py-2 text-left outline-none hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring @min-[38rem]:grid-cols-[minmax(0,1fr)_auto_4.5rem]",
          open && "bg-foreground/5",
        )}
      >
        <span className={cn("text-[14.5px]", inOwn ? words : "truncate")}>
          {inOwn ? text : title}
        </span>
        <span className="max-w-80 truncate text-[13px] text-muted-foreground tabular-nums @max-[38rem]:order-last @max-[38rem]:col-span-2 @max-[38rem]:max-w-full">
          {meta.join(" · ")}
        </span>
        <span className="text-right text-[13.5px] tabular-nums">
          {tokensText(answer.tokens)}
        </span>
        {/* Open, it is there in full. */}
        {inOwn || open || text === undefined ? null : (
          <span
            className={cn(
              "col-span-2 text-[13.5px]",
              bad ? words : "truncate text-muted-foreground",
            )}
          >
            {text}
          </span>
        )}
      </button>
      {open ? <Detail answer={answer} onOpen={onOpen} /> : null}
    </>
  );
}

function Detail({
  answer,
  onOpen,
}: {
  answer: WorkAnswer;
  onOpen: (id: number) => void;
}) {
  const { by, ms, steps, failedSteps, text } = answer;
  const [count, setCount] = useState(STEPS);
  const { value, failed } = useFetched<WorkSteps>(
    `/api/work/answers/${answer.id}?count=${count}`,
  );
  return (
    <div className="mx-1 mt-1 mb-3 text-[13.5px] text-muted-foreground">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 px-2 pb-1">
        {by === undefined ? null : <span>{ASKED[by]}</span>}
        {ms === undefined ? null : <span>Worked for {elapsed(ms)}</span>}
        {steps === 0 ? null : (
          <span className="tabular-nums">
            {steps} step{steps === 1 ? "" : "s"}
          </span>
        )}
        {failedSteps === 0 ? null : (
          <span className="text-destructive tabular-nums">
            {failedSteps} failed
          </span>
        )}
        {answer.open ? (
          <Button
            variant="secondary"
            size="sm"
            className="ml-auto"
            onClick={() => onOpen(answer.conversationId)}
          >
            Open
          </Button>
        ) : null}
      </div>
      {text === undefined ? null : (
        <p
          className={cn(
            "px-2 pb-2 [overflow-wrap:anywhere]",
            answer.outcome === "failed"
              ? "text-destructive"
              : "text-foreground/85",
          )}
        >
          {text}
        </p>
      )}
      {failed && value === undefined ? (
        <ErrorLine className="px-2">
          Core did not answer with its steps.
        </ErrorLine>
      ) : null}
      {(value?.entries ?? []).map((entry) => (
        <Ran key={entry.id} entry={entry} />
      ))}
      {value?.more ? (
        <More onClick={() => setCount(count + STEPS * 5)} />
      ) : null}
    </div>
  );
}
