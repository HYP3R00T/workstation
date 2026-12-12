import assert from "node:assert/strict";
import { test } from "node:test";
import type { Item } from "@workstation/protocol";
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

test("lists skills from load_skill calls and the owner's mentions, once each, in order", () => {
  const known = new Set(["audit", "draft", "polish"]);
  const items = [
    user(1, "use $draft for this, it costs $5"),
    call(2, "load_skill", '{"name":"audit"}'),
    call(3, "load_skill", '{"name":"draft"}'),
    user(4, "/skill:polish the intro"),
    call(5, "bash", '{"name":"audit"}'),
    call(6, "load_skill", "{not json"),
    user(7, "$nothing here"),
  ];
  assert.deepEqual(loadedSkills(items, known), ["draft", "audit", "polish"]);
  assert.deepEqual(loadedSkills([], known), []);
});
