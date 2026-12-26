import assert from "node:assert/strict";
import { test } from "vitest";
import { answerIn, wordsOf } from "./step-words.ts";

const args = (value: object) => {
  const text = JSON.stringify(value, null, 2);
  return { text, length: text.length, truncated: false };
};

test("a step is named in plain words, by the agent's own where it gave some", () => {
  assert.equal(
    wordsOf("bash", args({ command: "ls -la", description: "List files" })),
    "List files",
  );
  assert.equal(wordsOf("bash", args({ command: "ls -la\npwd" })), "ls -la");
  assert.equal(wordsOf("edit", args({ path: "/a/b.ts" })), "Change b.ts");
  assert.equal(wordsOf("generate_image", undefined), "Generate image");
  assert.equal(wordsOf("read", undefined), "Read a file");
  assert.equal(
    wordsOf(
      "claude_step",
      args({ tool: "Skill", input: { skill: "humanizer" } }),
    ),
    "Skill: humanizer",
  );
});

test("a call that was cut short still says what it was about", () => {
  const { text } = args({ path: "/a/long.md", content: "x".repeat(50) });
  assert.equal(
    wordsOf("write", { text: text.slice(0, 40), length: 90, truncated: true }),
    "Write long.md",
  );
});

test("an answered question carries the answer", () => {
  assert.equal(answerIn("The person answered: Yes\nTheir note: ok"), "Yes");
  assert.equal(answerIn("The question expired unanswered."), undefined);
});
