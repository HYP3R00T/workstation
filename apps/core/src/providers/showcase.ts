// The UI showcase: a fixed walk through every kind of thing the conversation view draws, so a cosmetic change can be
// judged on one page. `$ui-showcase` (skills/builtin/ui-showcase) tells a real model to do each step; the stub model
// does the same steps the same way every time. One step per assistant turn: some words, then at most one tool call whose
// result brings the next step. A step whose tool is not switched on says so and goes on.

import type { JsonObject } from "@earendil-works/pi-ai";
import {
  fauxText,
  fauxThinking,
  fauxToolCall,
} from "@earendil-works/pi-ai/providers/faux";

export type ShowcaseCall = {
  name: string;
  arguments: JsonObject;
};

export type ShowcaseStep = {
  /** What the step shows, for the skill's list and the tests. */
  id: string;
  /** The tool the step calls, when it calls one. */
  tool?: string;
  /** Thinking shown before the words, one block per level the model might reason at. */
  thinking?: string;
  text: string;
  call?: ShowcaseCall;
};

const HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Hello, Workstation</title>
    <style>
      body { font: 16px/1.5 system-ui, sans-serif; margin: 2rem; }
      h1 { color: #4f46e5; }
      button { padding: 0.4rem 0.9rem; }
    </style>
  </head>
  <body>
    <h1>Hello, Workstation</h1>
    <p>This page is written by the UI showcase.</p>
    <button onclick="document.querySelector('p').textContent = 'Scripts run when you allow them.'">Run a script</button>
  </body>
</html>
`;

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="120" viewBox="0 0 320 120">
  <rect width="320" height="120" rx="12" fill="#4f46e5" />
  <text x="160" y="68" font-family="sans-serif" font-size="28" fill="#ffffff" text-anchor="middle">Hello, Workstation</text>
</svg>
`;

const CODE = [
  "Code, highlighted by language:",
  "",
  "```ts",
  "type Step = { id: string; tool?: string };",
  "",
  "export function next(steps: Step[], done: number): Step | undefined {",
  "  return steps[done]; // undefined once every step has run",
  "}",
  "```",
  "",
  "```python",
  "def greet(name: str) -> str:",
  '    return f"Hello, {name}"',
  "```",
  "",
  "```bash",
  "mise run server && echo 'listening'",
  "```",
  "",
  "```json",
  '{ "ok": true, "steps": 12, "note": null }',
  "```",
  "",
  "```diff",
  "- const colour = 'grey';",
  "+ const colour = 'blue';",
  "```",
].join("\n");

const RICH = [
  "## 3. Text, lists, tables and links",
  "",
  "Plain text with **bold**, *italic*, ~~struck~~ and `inline code`, and a link to [the Workstation repository](https://github.com/HYP3R00T/workstation).",
  "",
  "- A bullet",
  "  - A nested bullet",
  "- Another bullet",
  "",
  "1. A numbered item",
  "2. Another one",
  "",
  "- [x] A finished task",
  "- [ ] An open task",
  "",
  "> A quotation, to see how the margin and colour look.",
  "",
  "| Element | Where it shows | Looks right? |",
  "| --- | --- | --- |",
  "| Table | Conversation | Check the header and the rules |",
  "| Code block | Conversation | Check the copy icon |",
  "| Tool card | Conversation | Check the one-line height |",
  "",
  "---",
  "",
  CODE,
].join("\n");

const LONG = Array.from(
  { length: 14 },
  (_, index) =>
    `Paragraph ${index + 1} of 14. This one is long on purpose, so the conversation has to scroll and the scroll position, the footer actions and the spacing between paragraphs can be judged. Nothing here is meant to be read.`,
).join("\n\n");

/** The steps, in order. A step that asks a human, or writes a file, is the same whichever model walks it. */
export function showcaseSteps(offered: ReadonlySet<string>): ShowcaseStep[] {
  const has = (tool: string) => offered.has(tool);
  const steps: ShowcaseStep[] = [
    {
      id: "thinking",
      thinking:
        "Thinking, first line.\n\nThinking, second paragraph: this is how a reasoning block looks when it is open, and how long ones wrap.",
      text: "## 1. Thinking and headings\n\n### A third-level heading\n\nThe block above is thinking. The next step is a tool call that succeeds.",
    },
    {
      id: "tool-success",
      tool: "stub_report",
      text: "## 2. A tool card that succeeds\n\nRunning a short report.",
      call: { name: "stub_report", arguments: { lines: 12 } },
    },
    {
      id: "tool-failed",
      tool: "stub_fail",
      text: "A tool card that fails:",
      call: {
        name: "stub_fail",
        arguments: { reason: "The showcase fails on purpose." },
      },
    },
    { id: "rich-text", text: RICH },
    {
      id: "ask-text",
      tool: "ask_human",
      text: "## 4. Questions for you\n\nA written answer:",
      call: {
        name: "ask_human",
        arguments: {
          title: "What should the showcase call you?",
          message: "A written answer, so the text card can be judged.",
          kind: "text",
        },
      },
    },
    {
      id: "ask-single",
      tool: "ask_human",
      text: "Pick one:",
      call: {
        name: "ask_human",
        arguments: {
          title: "Which accent colour looks best?",
          kind: "single",
          options: [
            { id: "indigo", label: "Indigo", reason: "The current one." },
            { id: "green", label: "Green", reason: "Reads as go." },
            { id: "grey", label: "Grey" },
          ],
          allowOther: true,
        },
      },
    },
    {
      id: "ask-multi",
      tool: "ask_human",
      text: "Pick several:",
      call: {
        name: "ask_human",
        arguments: {
          title: "Which pages should get the new style first?",
          kind: "multi",
          options: [
            { id: "chat", label: "Conversation" },
            { id: "prefs", label: "Preferences", reason: "Most rows." },
            { id: "sidebar", label: "Sidebar" },
          ],
        },
      },
    },
    {
      id: "ask-confirm",
      tool: "ask_human",
      text: "Yes or no:",
      call: {
        name: "ask_human",
        arguments: {
          title: "Keep going to the file steps?",
          kind: "confirm",
        },
      },
    },
  ];
  steps.push(
    has("write")
      ? {
          id: "file-html",
          tool: "write",
          text: "## 5. Files\n\nA web page, written to `ui-showcase/hello.html`:",
          call: {
            name: "write",
            arguments: { path: "ui-showcase/hello.html", content: HTML },
          },
        }
      : {
          id: "file-html",
          text: "## 5. Files\n\nFile cards need the Files tools and a project folder, so they are skipped here. Switch Files on in a project conversation and run this again to see them.",
        },
  );
  if (has("write"))
    steps.push({
      id: "file-image",
      tool: "write",
      text: "And a picture, `ui-showcase/hello.svg`:",
      call: {
        name: "write",
        arguments: { path: "ui-showcase/hello.svg", content: SVG },
      },
    });
  steps.push(
    has("subagent")
      ? {
          id: "subagent",
          tool: "subagent",
          text: "## 6. Handing work over\n\nA subagent:",
          call: {
            name: "subagent",
            arguments: { task: "Say hello in one short sentence." },
          },
        }
      : {
          id: "subagent",
          text: "## 6. Handing work over\n\nThe subagent card needs the Subagents tools, which are off here. Switch them on in the Tools sidebar and run this again to see it.",
        },
    {
      id: "long",
      text: `## 7. A long answer\n\n${LONG}`,
    },
    {
      id: "summary",
      text: "## 8. Summary\n\nThinking, headings, lists, a table, a quotation and code blocks above; tool cards that succeeded and failed; one question of each kind; files and a subagent when their tools are on; a long answer. If anything looked off, that is the page to compare against next time.",
    },
  );
  return steps;
}

/** One assistant turn: the words and thinking of the steps that call nothing, then a step that calls a tool (or the end). */
export type ShowcaseTurn = {
  ids: string[];
  thinking: string[];
  text: string;
  call?: ShowcaseCall;
};

/** The steps as turns: a step that calls no tool is written in the same turn as the step after it. */
export function showcaseTurns(offered: ReadonlySet<string>): ShowcaseTurn[] {
  const turns: ShowcaseTurn[] = [];
  let pending: ShowcaseTurn = { ids: [], thinking: [], text: "" };
  for (const step of showcaseSteps(offered)) {
    pending.ids.push(step.id);
    if (step.thinking !== undefined) pending.thinking.push(step.thinking);
    pending.text = [pending.text, step.text]
      .filter((part) => part !== "")
      .join("\n\n");
    if (step.call !== undefined) {
      turns.push({ ...pending, call: step.call });
      pending = { ids: [], thinking: [], text: "" };
    }
  }
  if (pending.ids.length > 0) turns.push(pending);
  return turns;
}

/** The turn's thinking, words and tool call as the faux provider's content blocks. */
export function turnBlocks(turn: ShowcaseTurn, id: string) {
  return [
    ...turn.thinking.map((thinking) => fauxThinking(thinking)),
    fauxText(turn.text),
    ...(turn.call === undefined
      ? []
      : [fauxToolCall(turn.call.name, turn.call.arguments, { id })]),
  ];
}

/** Whether a user message asks for the showcase: the skill's name anywhere in it. */
export const isShowcase = (text: string): boolean =>
  /\bui[- ]showcase\b/i.test(text);
