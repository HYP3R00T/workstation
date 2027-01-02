import assert from "node:assert/strict";
import type { Item, Live } from "@workstation/protocol";
import { test } from "vitest";
import { startedTask } from "@/features/conversation/chat/workers/delegate-args.ts";
import { answerWith } from "./ActivityPanel.tsx";
import {
  activityOf,
  countFailed,
  countSteps,
  helperParts,
  isAnswer,
  LONG_TEXT,
  nowDoing,
  waitedFor,
} from "./activity.ts";

type Assistant = Extract<Item, { kind: "assistant" }>;
type Block = Assistant["blocks"][number];

const text = (words: string) => ({
  text: words,
  length: words.length,
  truncated: false,
});
const says = (
  words: string,
  phase?: "commentary" | "final_answer",
): Extract<Block, { type: "text" }> => ({
  type: "text",
  text: text(words),
  ...(phase === undefined ? {} : { phase }),
});
const calls = (callId: string, name: string, args: object = {}): Block => ({
  type: "toolCall",
  callId,
  name,
  arguments: text(JSON.stringify(args, null, 2)),
});
const agent = (
  id: number,
  stopReason: string,
  blocks: Block[],
  more: Partial<Assistant> = {},
): Assistant => ({ kind: "assistant", id, stopReason, blocks, ...more });
const came = (
  id: number,
  callId: string,
  name: string,
  output: string,
  more: { isError?: boolean; durationMs?: number } = {},
): Item => ({
  kind: "toolResult",
  id,
  callId,
  name,
  isError: false,
  output: text(output),
  ...more,
});
const answers = (item: Assistant) =>
  item.blocks.map((block) => block.type === "text" && isAnswer(item, block));

test("a text with a step after it is part of the work, and one that ends the turn is the answer", () => {
  const step = agent(1, "toolUse", [says("I look."), calls("a", "bash")]);
  assert.deepEqual(answers(step), [false, false]);
  assert.deepEqual(answers(agent(2, "stop", [says("Done.")])), [true]);
  assert.deepEqual(answers(agent(3, "length", [says("Cut")])), [true]);
  assert.deepEqual(answers(agent(4, "aborted", [says("Half")])), [false]);
});

test("a long text is never hidden, and the provider's mark for an answer counts first", () => {
  const long = says("x".repeat(LONG_TEXT + 1));
  assert.deepEqual(answers(agent(1, "toolUse", [long, calls("a", "bash")])), [
    true,
    false,
  ]);
  assert.deepEqual(
    answers(
      agent(2, "toolUse", [says("Yes.", "final_answer"), calls("a", "bash")]),
    ),
    [true, false],
  );
  assert.deepEqual(
    answers(
      agent(3, "toolUse", [says("I look.", "commentary"), calls("a", "bash")]),
    ),
    [false, false],
  );
});

test("steps stand under what was said before them, with what failed and how long the owner was waited for", () => {
  const parts = activityOf([
    agent(
      1,
      "toolUse",
      [
        { type: "thinking", text: text("Where is it? Let me see.") },
        says("I look for it."),
        calls("a", "bash", {
          command: "ls /x",
          description: "List the folder",
        }),
      ],
      { workStartedAt: 0, workFinishedAt: 4000 },
    ),
    came(2, "a", "bash", "No such folder", { isError: true, durationMs: 900 }),
    agent(3, "toolUse", [
      says("I ask."),
      calls("b", "ask_human", { title: "Which folder?" }),
    ]),
    came(4, "b", "ask_human", "The person answered: /y", {
      durationMs: 60_000,
    }),
    agent(5, "stop", [says("It is in /y.")]),
  ]);
  assert.deepEqual(
    parts.map(({ heading, ms, steps }) => ({
      heading,
      ms,
      steps: steps.map(({ kind, title, failed }) => [kind, title, failed]),
    })),
    [
      {
        heading: "I look for it.",
        ms: 4000,
        steps: [
          ["thinking", "Where is it?", false],
          ["command", "List the folder", true],
        ],
      },
      {
        heading: "I ask.",
        ms: undefined,
        steps: [["question", "Which folder?", false]],
      },
    ],
  );
  assert.equal(countSteps(parts), 2);
  assert.equal(countFailed(parts), 1);
  assert.equal(waitedFor(parts), 60_000);
  const failed = parts[0]?.steps[1];
  assert.equal(failed?.call?.result?.output.text, "No such folder");
  assert.match(failed?.call?.arguments?.text ?? "", /ls \/x/);
});

test("errors it went on from are steps that failed, once for a run of the same", () => {
  const broke = { error: "529 overloaded" };
  const steps = activityOf([
    agent(1, "error", [], broke),
    agent(2, "error", [], broke),
    agent(3, "stop", [says("Here.")]),
  ]).flatMap((part) => part.steps);
  assert.equal(steps.length, 1);
  assert.equal(steps[0]?.failed, true);
  assert.equal(steps[0]?.error?.count, 2);
});

test("the line says what runs, then that it writes", () => {
  const items = [
    agent(1, "toolUse", [
      says("I look."),
      calls("a", "read", { path: "/p/plan.md" }),
    ]),
  ];
  const live = [
    { callId: "a", name: "read", status: "running" },
  ] as unknown as Live["tools"];
  assert.equal(nowDoing(activityOf(items, live), undefined), "Read plan.md");
  assert.equal(nowDoing(activityOf(items), undefined), "Thinking");
  // A command that says nothing of itself is not shown as it is typed.
  const command = (words: Block[], args: object) => [
    agent(1, "toolUse", [...words, calls("a", "bash", args)]),
  ];
  const doing = (items: Item[]) => nowDoing(activityOf(items, live), undefined);
  assert.equal(doing(command([], { command: "ls -la" })), "Running a command");
  assert.equal(
    doing(command([says("I look at the files.")], { command: "ls -la" })),
    "I look at the files.",
  );
  assert.equal(
    doing(command([], { command: "ls -la", description: "List the files" })),
    "List the files",
  );
  assert.equal(nowDoing([], "Now"), "Writing");
  assert.equal(nowDoing([], "x".repeat(LONG_TEXT + 1)), "Writing the answer");
});

test("the panel shows the answer that was pressed, else the newest, also before it wrote anything", () => {
  const ask = (id: number): Item => ({ kind: "user", id, text: text("?") });
  const first = agent(2, "stop", [says("One.")]);
  const second = agent(4, "stop", [says("Two.")]);
  const items = [ask(1), first, ask(3), second];
  assert.deepEqual(answerWith(items, 2, false), {
    items: [first],
    newest: false,
  });
  assert.deepEqual(answerWith(items, undefined, false).items, [second]);
  assert.deepEqual(answerWith([...items, ask(5)], undefined, true), {
    items: [],
    newest: true,
  });
});

test("a helper's saved work: steps that have not come back run while it does, and its last words are its answer", () => {
  const begun = [
    agent(2, "toolUse", [says("I look."), calls("a", "bash")]),
    came(3, "a", "bash", "ok"),
    agent(4, "toolUse", [calls("b", "read")]),
  ];
  const runs = (items: Item[], running: boolean) => {
    const { parts, answer } = helperParts(items, running);
    return {
      running: parts.flatMap((part) => part.steps.map((step) => step.running)),
      answer: answer?.text.text,
    };
  };
  assert.deepEqual(runs(begun, true), {
    running: [false, true],
    answer: undefined,
  });
  assert.deepEqual(runs(begun, false).running, [false, false]);
  const done = [
    ...begun,
    came(5, "b", "read", "text"),
    agent(6, "stop", [says("It is fine.")]),
  ];
  assert.equal(runs(done, false).answer, "It is fine.");
});

test("a task handed over in the background is known by what its call answered", () => {
  assert.equal(startedTask("Background agent 12 queued. It works in"), 12);
  assert.equal(startedTask("The answer about Background agent 12"), undefined);
  assert.equal(startedTask(undefined), undefined);
  const [part] = activityOf([
    agent(1, "toolUse", [calls("a", "agent", { task: "Add subtitles" })]),
    came(2, "a", "agent", "Background agent 12 queued."),
  ]);
  assert.equal(part?.steps[0]?.title, "Handed over: Add subtitles");
});
