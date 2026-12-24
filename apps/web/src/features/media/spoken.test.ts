import assert from "node:assert/strict";
import { test } from "node:test";
import { spoken } from "./spoken.ts";

test("an answer is read without its marks, code and addresses", () => {
  assert.equal(
    spoken(
      [
        "## Done",
        "",
        "- **Two** files in `src`, see [the guide](https://a.example/b).",
        "- An *odd* one, and snake_case_name stays.",
        "",
        "```ts",
        "const a = 1;",
        "```",
        "",
        "| A | B |",
        "| - | - |",
        "| 1 | 2 |",
      ].join("\n"),
    ),
    "Done\n\nTwo files in src, see the guide.\nAn odd one, and snake_case_name stays.\n\nA, B\n\n1, 2",
  );
});
