import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, test } from "vitest";
import { fenceProblem } from "./fence-check.ts";

const base = mkdtempSync(join(tmpdir(), "ws-fence-"));
afterAll(() => rmSync(base, { recursive: true, force: true }));
const bwrap = (says: string): string => {
  const path = join(base, "bwrap");
  writeFileSync(path, `#!/bin/sh\n${says}\n`, { mode: 0o755 });
  return path;
};

test("tries bubblewrap, and does not only look whether it is there", async () => {
  assert.equal(await fenceProblem(bwrap("exit 0")), undefined);
  assert.match(
    (await fenceProblem(bwrap("echo no uid map >&2; exit 1")))?.title ?? "",
    /blocks bubblewrap/,
  );
  assert.match(
    (await fenceProblem(join(base, "none")))?.title ?? "",
    /missing/,
  );
});
