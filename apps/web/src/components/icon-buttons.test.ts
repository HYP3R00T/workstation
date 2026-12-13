// Icon-first (docs/discovery/ui-conventions.md): a button that shows only an icon must say what it does, with an
// aria-label (ControlButton and the message box's BoxButton take a required label and add the tooltip). This scan
// fails on an icon-sized button whose opening tag has no aria-label.
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";

const SRC = new URL("..", import.meta.url).pathname;
/** The app's sources and the shared components'. */
const ROOTS = [
  SRC,
  new URL(".", import.meta.resolve("@workstation/ui")).pathname,
];

async function sources(dir: string): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (path.endsWith("/ui")) continue;
      found.push(...(await sources(path)));
    } else if (entry.name.endsWith(".tsx")) found.push(path);
  }
  return found;
}

/** The opening tags of `<Button`, `<InputGroupButton` and `<SidebarMenuButton` elements, with their line. */
function openingTags(text: string): { tag: string; line: number }[] {
  const tags: { tag: string; line: number }[] = [];
  const start = /<(Button|InputGroupButton|SidebarMenuButton)\b/g;
  for (let match = start.exec(text); match !== null; match = start.exec(text)) {
    let depth = 0;
    let end = match.index;
    for (; end < text.length; end++) {
      const char = text[end];
      if (char === "{") depth++;
      else if (char === "}") depth--;
      else if (char === ">" && depth === 0) break;
    }
    tags.push({
      tag: text.slice(match.index, end + 1),
      line: text.slice(0, match.index).split("\n").length,
    });
  }
  return tags;
}

test("every icon-only button has an aria-label", async () => {
  const missing: string[] = [];
  for (const file of (await Promise.all(ROOTS.map(sources))).flat()) {
    const text = await readFile(file, "utf8");
    for (const { tag, line } of openingTags(text))
      if (/size=["{][^}"]*icon/.test(tag) && !/aria-label/.test(tag))
        missing.push(
          `${file.replace(/^.*\/(apps|packages)\//, "$1/")}:${line}`,
        );
  }
  assert.deepEqual(missing, []);
});
