import assert from "node:assert/strict";
import { test } from "node:test";
import type { Item } from "@workstation/protocol";
import { filesOf, sourcesOf } from "./sources.ts";

const call = (id: number, name: string, path: string, callId: string) =>
  ({
    id,
    kind: "assistant",
    blocks: [
      {
        type: "toolCall",
        name,
        callId,
        arguments: { text: JSON.stringify({ path }) },
      },
    ],
  }) as unknown as Item;
const failure = (id: number, callId: string) =>
  ({ id, kind: "toolResult", callId, isError: true }) as unknown as Item;

test("files read, once each, without failed reads or writes", () => {
  const items = [
    call(1, "read", "a.md", "c1"),
    call(2, "read", "b.md", "c2"),
    call(3, "read", "a.md", "c3"),
    call(4, "write", "out.md", "c4"),
    call(5, "read", "gone.md", "c5"),
    failure(6, "c5"),
  ];
  assert.deepEqual(sourcesOf(items), [
    { path: "a.md", count: 2 },
    { path: "b.md", count: 1 },
  ]);
});

test("a file read and then changed is listed once, among the changed", () => {
  const { changed, read } = filesOf([
    call(1, "read", "a.md", "c1"),
    call(2, "read", "b.md", "c2"),
    call(3, "edit", "a.md", "c3"),
  ]);
  assert.deepEqual(
    changed.map((file) => file.path),
    ["a.md"],
  );
  assert.deepEqual(
    read.map((file) => file.path),
    ["b.md"],
  );
});
