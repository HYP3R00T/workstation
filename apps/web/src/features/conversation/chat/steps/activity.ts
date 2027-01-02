// What an answer is made of: the steps that led to it, grouped under what the agent said it would do, and what stays in
// the chat. Pure, so that the chat's one line and the panel beside it (ActivityPanel.tsx) can never disagree.
// docs/develop/ui-conventions.md, "Steps and answers".
import type { Item, Live, Text } from "@workstation/protocol";
import {
  answeredAfter,
  type ErrorGroup,
  groupErrors,
} from "@/features/conversation/chat/transcript/error-groups.ts";
import {
  delegateArgs,
  fieldOf,
  isHandoffCall,
  startedTask,
} from "@/features/conversation/chat/workers/delegate-args.ts";
import { kindOfStep, type StepKind, wordsOf } from "./step-words.ts";
import type { ToolStep } from "./ToolSteps.tsx";
import { elapsedWork } from "./work-groups.ts";

type Assistant = Extract<Item, { kind: "assistant" }>;
type Result = Extract<Item, { kind: "toolResult" }>;
type Block = Assistant["blocks"][number];

/**
 * A text this long is never only a step, whatever comes after it: it is shown in the chat as soon as it is this long,
 * and stays there. What agents say between steps is far shorter.
 */
export const LONG_TEXT = 300;

/**
 * Whether a text belongs in the chat, rather than being said on the way to it. The provider's own mark counts first.
 * Without one, a text that ended the turn is the answer, and one with a step after it is part of the work.
 */
export function isAnswer(
  item: Assistant,
  block: Extract<Block, { type: "text" }>,
): boolean {
  if (block.text.text.trim() === "") return false;
  if (block.phase === "final_answer" || block.text.length > LONG_TEXT)
    return true;
  return (
    item.error === undefined &&
    (item.stopReason === "stop" || item.stopReason === "length") &&
    !item.blocks.some((other) => other.type === "toolCall")
  );
}

export type ActivityStep = {
  key: string;
  kind: StepKind;
  title: string;
  /** The entry it is in, to load the whole of what was cut. */
  itemId: number | undefined;
  failed: boolean;
  running: boolean;
  ms?: number | undefined;
  /** A thought, whole. */
  text?: Text;
  call?: ToolStep;
  /** The entry of what the call returned. */
  resultId?: number;
  message?: Extract<Item, { kind: "user" }>;
  error?: ErrorGroup;
};

export type ActivityPart = {
  key: string;
  /** What the agent said before these steps; none for steps it took without a word. */
  heading: string | undefined;
  steps: ActivityStep[];
  /** How long it took, once it is over. */
  ms: number | undefined;
};

/** A call with what came back or how far it is. */
export function stepOf(
  callId: string,
  name: string,
  args: Text | undefined,
  result: Result | undefined,
  liveTools: Live["tools"],
): ToolStep {
  const underway =
    result === undefined
      ? liveTools.find((tool) => tool.callId === callId)
      : undefined;
  const steps = result?.steps ?? underway?.steps;
  return {
    callId,
    name,
    ...(steps === undefined ? {} : { steps }),
    ...(args === undefined ? {} : { arguments: args }),
    ...(result === undefined ? {} : { result }),
    ...(underway === undefined
      ? {}
      : {
          // One that sleeps until an agent or a step has ended is at work.
          running:
            underway.status === "running" ||
            underway.status === "waiting" ||
            (underway.status === "sleeping" && isHandoffCall(name, args?.text)),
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
  };
}

export const resultsIn = (items: readonly Item[]): Map<string, Result> =>
  new Map(
    items.flatMap((item) =>
      item.kind === "toolResult" ? [[item.callId, item] as const] : [],
    ),
  );

/** The errors of a turn, runs of the same one together, and whether an answer came after each. */
export function errorsIn(
  items: readonly Item[],
): { group: ErrorGroup; answered: boolean }[] {
  const said = items.flatMap((item) =>
    item.kind === "assistant" ? [item] : [],
  );
  const history = said.map((item) => ({
    id: item.id,
    error: item.error,
    hasText: item.blocks.some(
      (block) => block.type === "text" && block.text.text.trim() !== "",
    ),
  }));
  return groupErrors(
    said.flatMap(({ id, error }) =>
      error === undefined ? [] : [{ id, error }],
    ),
  ).map((group) => ({ group, answered: answeredAfter(group, history) }));
}

/** The steps of one answer, `items`, in parts that each begin with what the agent said. */
export function activityOf(
  items: readonly Item[],
  liveTools: Live["tools"] = [],
): ActivityPart[] {
  const results = resultsIn(items);
  const errors = new Map(
    errorsIn(items).map(({ group }) => [group.firstId, group]),
  );
  const called = new Set<string>();
  const parts: { part: ActivityPart; from: Item[] }[] = [];
  const begin = (key: string, heading: string | undefined) => {
    const made = {
      part: { key, heading, steps: [], ms: undefined } as ActivityPart,
      from: [] as Item[],
    };
    parts.push(made);
    return made;
  };
  const add = (step: ActivityStep) =>
    (parts.at(-1) ?? begin("start", undefined)).part.steps.push(step);
  const call = (
    callId: string,
    name: string,
    args: Text | undefined,
    itemId: number | undefined,
  ) => {
    const result = results.get(callId);
    const made = stepOf(callId, name, args, result, liveTools);
    called.add(callId);
    add({
      key: callId,
      kind: kindOfStep(name),
      // What works on by itself is not a helper of this answer.
      title:
        name === "agent" && startedTask(result?.output.text) !== undefined
          ? `Handed over: ${firstSentence(delegateArgs(args?.text).task ?? "a task")}`
          : wordsOf(name, args),
      itemId,
      failed: result?.isError === true,
      running: made.running === true,
      ms: result?.durationMs,
      call: made,
      ...(result === undefined ? {} : { resultId: result.id }),
    });
  };
  for (const item of items) {
    if (item.kind === "toolResult") {
      // A result whose call is on an older page.
      if (!called.has(item.callId))
        call(item.callId, item.name, undefined, undefined);
    } else if (item.kind === "user") {
      add({
        key: `message-${item.id}`,
        kind: "message",
        title: item.from?.source.name ?? "Workstation",
        itemId: item.id,
        failed: false,
        running: false,
        message: item,
      });
    } else if (item.kind === "assistant") {
      const texts = item.blocks.flatMap((block) =>
        block.type === "text" && block.text.text.trim() !== "" ? [block] : [],
      );
      // An answer has its place in the chat. One that is long and goes on to steps is also what those steps are about.
      const goesOn = item.blocks.some((block) => block.type === "toolCall");
      const headings = texts.filter((text) => goesOn || !isAnswer(item, text));
      if (headings.length > 0)
        begin(
          `part-${item.id}`,
          headings.map((block) => block.text.text.trim()).join("\n\n"),
        );
      else if (parts.length === 0) begin("start", undefined);
      parts.at(-1)?.from.push(item);
      item.blocks.forEach((block, index) => {
        if (block.type === "toolCall")
          call(block.callId, block.name, block.arguments, item.id);
        // Some models send an empty thinking block even when they did not reason: show nothing for it.
        else if (block.type === "thinking" && block.text.text.trim() !== "")
          add({
            key: `thought-${item.id}-${index}`,
            kind: "thinking",
            title: firstSentence(block.text.text),
            itemId: item.id,
            failed: false,
            running: false,
            text: block.text,
          });
      });
      const error = errors.get(item.id);
      if (error !== undefined)
        add({
          key: error.key,
          kind: "error",
          title:
            error.count > 1 ? `${error.title} (${error.count}×)` : error.title,
          itemId: item.id,
          failed: true,
          running: false,
          error,
        });
    }
  }
  for (const tool of liveTools)
    if (!called.has(tool.callId))
      call(tool.callId, tool.name, undefined, undefined);
  return parts
    .map(({ part, from }) => ({ ...part, ms: elapsedWork(from) }))
    .filter((part) => part.heading !== undefined || part.steps.length > 0);
}

/** A helper's saved work as the steps of an answer, and the answer it gave, which no chat shows. */
export function helperParts(
  items: readonly Item[],
  running: boolean,
): {
  parts: ActivityPart[];
  answer: { text: Text; itemId: number } | undefined;
} {
  const results = resultsIn(items);
  // A step that has not come back is under way, or was cut off with it.
  const underway = !running
    ? []
    : items.flatMap((item) =>
        item.kind !== "assistant"
          ? []
          : item.blocks.flatMap((block) =>
              block.type === "toolCall" && !results.has(block.callId)
                ? [
                    {
                      callId: block.callId,
                      name: block.name,
                      status: "running" as const,
                    },
                  ]
                : [],
            ),
      );
  const last = items.at(-1);
  const said =
    last?.kind === "assistant"
      ? last.blocks.findLast(
          (block) => block.type === "text" && isAnswer(last, block),
        )
      : undefined;
  return {
    parts: activityOf(items, underway),
    answer:
      last !== undefined && said?.type === "text"
        ? { text: said.text, itemId: last.id }
        : undefined,
  };
}

function firstSentence(text: string): string {
  const plain = text.trim().replace(/[*`#]/g, "");
  const end = /[.!?](?=\s)|\n/.exec(plain);
  const first = end === null ? plain : plain.slice(0, end.index + 1).trim();
  return first.length > 160 ? `${first.slice(0, 159)}…` : first;
}

/** What the agent did, thoughts and messages aside. */
const stepsOf = (parts: readonly ActivityPart[]) =>
  parts
    .flatMap((part) => part.steps)
    .filter(({ kind }) => kind !== "thinking" && kind !== "message");

export const countSteps = (parts: readonly ActivityPart[]): number =>
  stepsOf(parts).length;

export const countFailed = (parts: readonly ActivityPart[]): number =>
  stepsOf(parts).filter(({ failed }) => failed).length;

/** How long an answer waited for the owner. */
export const waitedFor = (parts: readonly ActivityPart[]): number =>
  parts
    .flatMap((part) => part.steps)
    .reduce(
      (total, step) =>
        step.kind === "question" ? total + (step.ms ?? 0) : total,
      0,
    );

const describes = (call: ToolStep | undefined): boolean =>
  fieldOf(call?.arguments?.text ?? "", "description") !== undefined;

/** What Claude Code says of a step that went on in the background when the owner wrote. */
export const wentBehind = (items: readonly Item[]): boolean =>
  items.some(
    (item) =>
      item.kind === "toolResult" &&
      /^(Command was manually backgrounded by user|Async agent launched)/.test(
        item.output.text,
      ),
  );

/** What the agent does at this moment, for the line in the chat. */
export function nowDoing(
  parts: readonly ActivityPart[],
  writing: string | undefined,
): string {
  const step = parts
    .flatMap((part) => part.steps)
    .findLast(({ running }) => running);
  // A command says what it is for only where the agent said so: else what it said before, never the command itself.
  if (step?.kind === "command" && !describes(step.call))
    return (
      parts
        .findLast(({ heading }) => heading !== undefined)
        ?.heading?.split("\n")[0] ?? "Running a command"
    );
  if (step !== undefined) return step.title;
  if (writing === undefined || writing === "") return "Thinking";
  return writing.length > LONG_TEXT ? "Writing the answer" : "Writing";
}
