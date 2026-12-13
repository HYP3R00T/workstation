import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const INSIDE =
  /from\s+["'](?:\.\.\/)+builtins\/(?!kernel\.ts|index\.ts)[^"']+["']/;

async function files(dir: string): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...(await files(path)));
    else if (entry.name.endsWith(".ts")) found.push(path);
  }
  return found;
}

// The kernel reaches a built-in only through builtins/kernel.ts (docs/discovery/engine-seam-and-layers.md).
test("outside builtins/, only kernel.ts and index.ts are imported", async () => {
  const offenders: string[] = [];
  for (const file of await files(root)) {
    const name = relative(root, file);
    if (name.startsWith("builtins/") || name.endsWith(".test.ts")) continue;
    const text = await readFile(file, "utf8");
    if (INSIDE.test(text)) offenders.push(name);
  }
  assert.deepEqual(offenders, []);
});
