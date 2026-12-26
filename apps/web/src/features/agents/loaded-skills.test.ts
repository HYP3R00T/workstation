import assert from "node:assert/strict";
import type { Item } from "@workstation/protocol";
import { test } from "vitest";
import { loadedSkills } from "./loaded-skills.ts";

const text = (value: string) => ({
  text: value,
  truncated: false,
  length: value.length,
});
const user = (id: number, value: string): Item => ({
  kind: "user",
  id,
  text: text(value),
});
const call = (id: number, name: string, args: string): Item => ({
  kind: "assistant",
  id,
  stopReason: "toolUse",
  blocks: [{ type: "toolCall", callId: `c${id}`, name, arguments: text(args) }],
});

test("lists skills from reads of a SKILL.md and the owner's mentions, once each, in order", () => {
  const known = new Set(["audit", "draft", "polish"]);
  const items = [
    user(1, "use $draft for this, it costs $5"),
    call(2, "read", '{"path":"/home/me/.agents/skills/audit/SKILL.md"}'),
    call(3, "read", '{"path":"/home/me/.agents/skills/draft/SKILL.md"}'),
    user(4, "/skill:polish the intro"),
    call(5, "bash", '{"path":"/x/audit/SKILL.md"}'),
    call(6, "read", '{"path":"/home/me/notes.md"}'),
    call(8, "read", "{not json"),
    user(7, "$nothing here"),
  ];
  assert.deepEqual(loadedSkills(items, known), ["draft", "audit", "polish"]);
  assert.deepEqual(loadedSkills([], known), []);
});

test("skills Claude Code ran itself count, and a plugin's go by both names", () => {
  const known = new Set(["audit", "egm:style"]);
  const items = [
    call(
      1,
      "claude_step",
      '{"tool":"Skill","input":{"skill":"ws:audit","args":"x"}}',
    ),
    call(2, "claude_step", '{"tool":"Skill","input":{"skill":"other"}}'),
    user(3, "now $egm:style: go"),
  ];
  assert.deepEqual(loadedSkills(items, known), ["audit", "egm:style"]);
});
