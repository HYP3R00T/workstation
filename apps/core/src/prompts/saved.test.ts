import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { PromptShelf } from "./saved.ts";

test("a prompt is kept as a file, renamed, and never put over another", async () => {
  const folder = join(
    await mkdtemp(join(tmpdir(), "workstation-prompts-")),
    "p",
  );
  const shelf = new PromptShelf(folder);
  assert.deepEqual(await shelf.list(), { prompts: [] });

  await shelf.save({ name: "Weekly report!", text: "Write the report." });
  assert.equal(
    await readFile(join(folder, "weekly-report.md"), "utf8"),
    "Write the report.\n",
  );
  await assert.rejects(
    shelf.save({ name: "weekly report", text: "Other" }),
    /already a prompt/,
  );
  await assert.rejects(shelf.save({ name: "??", text: "x" }), /letters/);

  const renamed = await shelf.save({
    name: "monthly",
    text: "Write more.",
    was: "weekly-report",
  });
  assert.deepEqual(renamed.prompts, [{ name: "monthly", text: "Write more." }]);

  // A file with a name that cannot be typed is not theirs to list or remove, nor is a path outside.
  await writeFile(join(folder, "Not This.md"), "x");
  assert.equal((await shelf.list()).prompts.length, 1);
  for (const name of ["Not This", "../p/monthly"])
    await assert.rejects(shelf.remove(name), /There is no prompt/);
  assert.deepEqual(await shelf.remove("monthly"), { prompts: [] });
});
