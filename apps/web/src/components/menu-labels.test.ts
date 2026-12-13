// Base UI throws when a menu's group label is not inside a group, and the throw blanked the whole app when a
// project's menu opened (2026-12-11). Every label in our code must sit inside its menu's group.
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
    if (entry.isDirectory()) found.push(...(await sources(path)));
    else if (entry.name.endsWith(".tsx") && !path.includes("/ui/"))
      found.push(path);
  }
  return found;
}

test("every menu label is inside a menu group", async () => {
  const wrong: string[] = [];
  for (const file of (await Promise.all(ROOTS.map(sources))).flat()) {
    const text = await readFile(file, "utf8");
    for (const kind of ["DropdownMenu", "ContextMenu"]) {
      const label = `<${kind}Label`;
      let at = text.indexOf(label);
      while (at !== -1) {
        const before = text.slice(0, at);
        const opened = before.split(`<${kind}Group`).length - 1;
        const closed = before.split(`</${kind}Group>`).length - 1;
        if (opened <= closed)
          wrong.push(
            `${file.replace(/^.*\/(apps|packages)\//, "$1/")}:${before.split("\n").length}`,
          );
        at = text.indexOf(label, at + 1);
      }
    }
  }
  assert.deepEqual(wrong, []);
});
