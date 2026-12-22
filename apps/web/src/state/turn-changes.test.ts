import assert from "node:assert/strict";
import { test } from "node:test";
import type { Item } from "@workstation/protocol";
import { during, spanOf, withSeen } from "./outputs.ts";

const answer = (id: number, workStartedAt?: number): Item => ({
  id,
  kind: "assistant",
  stopReason: "stop",
  blocks: [],
  ...(workStartedAt === undefined ? {} : { workStartedAt }),
});
const call = (at: number, tool: string, ...paths: string[]) => ({
  at,
  tool,
  files: paths.map((path) => ({ path, kind: "changed" as const })),
});

test("a turn goes on until the next one starts", () => {
  assert.deepEqual(spanOf([answer(1, 10)], [answer(2, 20)]), {
    from: 10,
    to: 20,
  });
  assert.deepEqual(spanOf([answer(1, 10)], undefined), { from: 10 });
  assert.equal(spanOf([answer(1)], undefined), undefined);
  const calls = [
    call(9, "bash", "/a"),
    call(10, "bash", "/b"),
    call(20, "bash", "/c"),
  ];
  assert.deepEqual(during(calls, { from: 10, to: 20 }), [calls[1]]);
});

test("a file a call named and Core saw is one file", () => {
  const output = (path: string, failed = false) => ({
    path,
    tool: "write",
    count: 1,
    failed,
  });
  assert.deepEqual(
    withSeen(
      [output("./src/a.ts"), output("b.ts", true)],
      [
        call(1, "write", "/p/src/a.ts"),
        call(2, "bash", "/p/src/a.ts", "/p/c.ts"),
      ],
    ),
    [
      output("b.ts", true),
      { path: "/p/src/a.ts", tool: "bash", count: 2, failed: false },
      { path: "/p/c.ts", tool: "bash", count: 1, failed: false },
    ],
  );
});
