// The answers of one conversation or schedule, newest first, a few at a time. Each opens to who asked, which account it ran
// on, how long it took and what it ran.
import type { WorkAnswer, WorkAnswers, WorkSteps } from "@workstation/protocol";
import { Button, cn, ErrorLine } from "@workstation/ui";
import { useState } from "react";
import { useFetched } from "@/lib/use-fetched.ts";
import { elapsed } from "@/state/conversations/run-state.ts";
import { Ran } from "./Ran.tsx";
import { fullName, type ThingOf } from "./things.tsx";
import { useWork } from "./use-work.ts";
import { More, useShown, WorkLine } from "./WorkLine.tsx";
import { ASKED, tokensText, whenText } from "./words.ts";

/** How many show at first. */
const FEW = 5;
const STEPS = 20;

export function Answers({
  query,
  again,
  now,
  thingOf,
  onOpen,
}: {
  /** The filters and the group, as Core reads them. */
  query: string;
  again: string;
  now: number;
  thingOf: ThingOf;
  onOpen: (id: number) => void;
}) {
  const { count, rest } = useShown(FEW);
  const [open, setOpen] = useState<number>();
  const { value, failed } = useWork<WorkAnswers>(
    `/api/work/answers?${query}&count=${count}`,
    again,
  );
  if (value === undefined)
    return failed ? (
      <ErrorLine className="ml-3 text-sm">
        Core did not answer with this work.
      </ErrorLine>
    ) : null;
  return (
    <>
      <ul>
        {value.answers.map((answer) => (
          <li key={answer.id}>
            <Answer
              answer={answer}
              now={now}
              thingOf={thingOf}
              open={open === answer.id}
              onFlip={() => setOpen(open === answer.id ? undefined : answer.id)}
              onOpen={onOpen}
            />
          </li>
        ))}
      </ul>
      {rest(value.answers.length + value.left)}
    </>
  );
}

/** Its last words stand for it: the title is the same each time. */
function Answer({
  answer,
  now,
  thingOf,
  open,
  onFlip,
  onOpen,
}: {
  answer: WorkAnswer;
  now: number;
  thingOf: ThingOf;
  open: boolean;
  onFlip: () => void;
  onOpen: (id: number) => void;
}) {
  const { text, outcome, ran } = answer;
  const models = [...new Set(ran.map(({ model }) => model))]
    .filter((key) => key !== "")
    .map((key) => thingOf("model", { key }));
  return (
    <>
      <WorkLine
        icon={models[0]?.icon("size-4.5")}
        title={
          text ??
          answer.title ??
          (answer.open ? "No words" : "A deleted conversation")
        }
        titleBad={outcome === "failed"}
        facts={[
          answer.helper ? "a helper" : undefined,
          models.map(({ name }) => name).join(", "),
          outcome === "stopped" ? "stopped" : undefined,
          whenText(answer.at, now),
        ]
          .filter(Boolean)
          .join(" · ")}
        tokens={answer.tokens}
        open={open}
        onClick={onFlip}
      />
      {open ? (
        <Detail answer={answer} thingOf={thingOf} onOpen={onOpen} />
      ) : null}
    </>
  );
}

/** "Claude Code, Account 1"; where several took turns, each with its tokens. */
function accountsText(ran: WorkAnswer["ran"], thingOf: ThingOf): string {
  const spent = new Map<string, number>();
  for (const { account, tokens } of ran)
    if (account !== "") spent.set(account, (spent.get(account) ?? 0) + tokens);
  return [...spent]
    .map(([key, tokens]) => {
      const name = fullName(thingOf("account", { key }));
      return spent.size === 1 ? name : `${name}: ${tokensText(tokens)}`;
    })
    .join(" · ");
}

function Detail({
  answer,
  thingOf,
  onOpen,
}: {
  answer: WorkAnswer;
  thingOf: ThingOf;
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
        <span className="tabular-nums">
          {accountsText(answer.ran, thingOf)}
        </span>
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
