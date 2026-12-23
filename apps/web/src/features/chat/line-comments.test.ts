import assert from "node:assert/strict";
import { test } from "node:test";
import { commentsMessage, numbered } from "./line-comments.ts";

test("each line has its number in the file, a removed one in the old file", () => {
  assert.deepEqual(
    numbered(
      "@@ -3,3 +3,3 @@ f\n a\n-b\n+B\n c\n\\ No newline at end of file\n@@ -20 +20,2 @@\n+x\n y",
    ).map(({ line }) => line),
    [undefined, 3, 4, 4, 5, undefined, undefined, 20, 21],
  );
});

test("comments become one message, in the order of the files", () => {
  const at = (path: string, line: number, code: string, text: string) => ({
    ...{ path, line, code, text },
    at: line,
  });
  assert.equal(
    commentsMessage("About dev:", [
      at("b.ts", 2, "-  old", "Why?"),
      at("a.ts", 9, "+const a = `x`;", "Name it."),
      at("a.ts", 4, " ", "Too long."),
    ]),
    "About dev:\n\n`a.ts`, line 4\nToo long.\n\n`a.ts`, line 9: `` const a = `x`; ``\nName it.\n\n`b.ts`, removed line 2: `old`\nWhy?",
  );
});
