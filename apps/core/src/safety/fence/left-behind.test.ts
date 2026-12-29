// A Core that runs inside a fence whose maker has ended, as Workstation Dev does: the command that starts it is gone by then,
// and with it what that fence was made with. What this Core starts still has to run.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, test } from "vitest";
import { openFence } from "./fence.ts";

const state = await openFence();
const base = mkdtempSync(join(tmpdir(), "ws-left-"));
afterAll(() => rmSync(base, { recursive: true, force: true }));

const program = fileURLToPath(
  new URL("../../testing/fence-in-fence.ts", import.meta.url),
);

test("a fence can be made inside one whose maker has ended", {
  skip: !state.on,
}, async () => {
  const out = join(base, "out");
  execFileSync(process.execPath, [program, "outer", out], { timeout: 90_000 });
  const deadline = Date.now() + 90_000;
  let said = "";
  while (said === "" && Date.now() < deadline) {
    await new Promise((done) => setTimeout(done, 100));
    try {
      said = readFileSync(out, "utf8");
    } catch {
      // Not yet.
    }
  }
  assert.equal(said, "ran\n");
});
