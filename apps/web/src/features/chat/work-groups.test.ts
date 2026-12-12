import assert from "node:assert/strict";
import { test } from "node:test";
import { type Folded, foldWork } from "./work-groups.ts";

type Part = { key: string; work?: unknown };
const work = (key: string): Part => ({ key, work: [] });
const words = (key: string): Part => ({ key });
const shape = (parts: Folded<Part>[]) =>
  parts.map((item) =>
    item.kind === "group"
      ? item.parts.map((part) => part.key).join("+")
      : item.part.key,
  );

test("thought, tool, thought, tool between answers is one group", () => {
  const folded = foldWork([
    work("thought-1"),
    work("tool-1"),
    work("thought-2"),
    work("tool-2"),
    words("answer"),
  ]);
  assert.deepEqual(shape(folded), [
    "thought-1+tool-1+thought-2+tool-2",
    "answer",
  ]);
});

test("a lone thought or tool run is not wrapped", () => {
  assert.deepEqual(
    shape(foldWork([work("thought"), words("a"), work("tool"), words("b")])),
    ["thought", "a", "tool", "b"],
  );
});

test("words split the runs; each run folds on its own", () => {
  assert.deepEqual(
    shape(
      foldWork([
        work("t1"),
        work("s1"),
        words("between"),
        work("t2"),
        work("s2"),
        words("end"),
      ]),
    ),
    ["t1+s1", "between", "t2+s2", "end"],
  );
});

test("a part that is not work, such as a handoff card or an error, ends a run", () => {
  assert.deepEqual(
    shape(
      foldWork([work("a"), work("b"), words("card"), work("c"), work("d")]),
    ),
    ["a+b", "card", "c+d"],
  );
});
