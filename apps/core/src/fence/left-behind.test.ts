// A Core that runs inside a fence whose maker has ended, as a preview does: the script that starts it is gone by then,
// and with it what that fence was made with. What this Core starts still has to run.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { openFence } from "./fence.ts";

const state = await openFence();
const base = mkdtempSync(join(tmpdir(), "ws-left-"));
after(() => rmSync(base, { recursive: true, force: true }));

const program = fileURLToPath(
  new URL("../testing/fence-in-fence.ts", import.meta.url),
);

test("a fence can be made inside one whose maker has ended", {
  skip: state.on ? false : state.why,
}, async () => {
  const out = join(base, "out");
  execFileSync(process.execPath, [program, "outer", out], { timeout: 30_000 });
  const deadline = Date.now() + 20_000;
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
