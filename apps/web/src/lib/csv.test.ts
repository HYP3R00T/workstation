import assert from "node:assert/strict";
import { test } from "node:test";
import { parseCsv } from "./csv.ts";

test("quoted values keep separators, quotes and line breaks", () => {
  assert.deepEqual(
    parseCsv('\uFEFFName,Note\r\n"Bo, B.","said ""hi""\nthen left"\n\nAda,\n'),
    [
      ["Name", "Note"],
      ["Bo, B.", 'said "hi"\nthen left'],
      ["Ada", ""],
    ],
  );
  assert.deepEqual(parseCsv("a\tb", "\t"), [["a", "b"]]);
});
