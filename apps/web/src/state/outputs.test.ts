import assert from "node:assert/strict";
import { test } from "node:test";
import type { Item } from "@workstation/protocol";
import { outputsOf } from "./outputs.ts";

const text = (value: string) => ({
  text: value,
  truncated: false,
  length: value.length,
});
const call = (
  id: number,
  callId: string,
  name: string,
  path: string,
): Item => ({
  kind: "assistant",
  id,
  stopReason: "toolUse",
  blocks: [
    {
      type: "toolCall",
      callId,
      name,
      arguments: text(JSON.stringify({ path, content: "x" })),
    },
  ],
});

test("files written or edited, once each, newest last, failures marked", () => {
  const items: Item[] = [
    call(1, "a", "write", "src/a.ts"),
    call(2, "b", "read", "src/b.ts"),
    call(3, "c", "edit", "src/c.ts"),
    call(4, "d", "edit", "src/a.ts"),
    {
      kind: "toolResult",
      id: 5,
      callId: "d",
      name: "edit",
      isError: true,
      output: text("no match"),
    },
  ];
  assert.deepEqual(outputsOf(items), [
    { path: "src/c.ts", tool: "edit", count: 1, failed: false },
    { path: "src/a.ts", tool: "edit", count: 2, failed: true },
  ]);
});
