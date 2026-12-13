// cmdk's parts (input, list, item, group) read the store of the Command root above them and throw
// "Cannot read properties of undefined (reading 'subscribe')" without one. CommandDialog is only a dialog and does
// not supply that root, so any file that renders those parts must also render <Command>.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));

function* sources(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* sources(path);
    else if (/\.tsx$/.test(entry.name)) yield path;
  }
}

test("files that render cmdk parts also render a Command root", () => {
  const parts = /<Command(?:Input|List|Item|Group|Empty)\b/;
  const rootTag = /<(?:Command|CommandRoot)[\s>]/;
  const missing = [...sources(root)].filter((file) => {
    const text = readFileSync(file, "utf8");
    return parts.test(text) && !rootTag.test(text);
  });
  assert.deepEqual(missing, []);
});
