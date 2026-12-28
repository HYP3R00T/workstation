import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "vitest";

const root = fileURLToPath(new URL("../..", import.meta.url));
const IMPORT = /(from|import|require)\s*\(?\s*["']@earendil-works\//;

async function files(dir: string): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...(await files(path)));
    else if (entry.name.endsWith(".ts")) found.push(path);
  }
  return found;
}

// Pi's packages change; Core meets them in one place, so an upgrade is fixed there (docs/designs/core-and-protocol.md).
test("only the engine folder imports Pi packages", async () => {
  const offenders: string[] = [];
  for (const file of await files(root)) {
    const name = relative(root, file);
    if (name.startsWith("models/engine/")) continue;
    const text = await readFile(file, "utf8");
    if (text.split("\n").some((line) => IMPORT.test(line)))
      offenders.push(name);
  }
  assert.deepEqual(offenders, []);
});
