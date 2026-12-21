import assert from "node:assert/strict";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { findCommands } from "./commands.ts";

test("finds an executable on the PATH, first folder first, and leaves the rest unfound", async () => {
  const one = await mkdtemp(join(tmpdir(), "ws-path-"));
  const two = await mkdtemp(join(tmpdir(), "ws-path-"));
  try {
    for (const folder of [one, two]) {
      await writeFile(join(folder, "tool"), "#!/bin/sh\n");
      await chmod(join(folder, "tool"), 0o755);
    }
    await writeFile(join(two, "plain"), "not executable");
    const found = await findCommands(
      [
        { name: "tool", for: "a" },
        { name: "plain", for: "b" },
        { name: "missing", for: "c" },
      ],
      [one, two].join(delimiter),
    );
    assert.equal(found[0]?.path, join(one, "tool"));
    assert.equal(found[1]?.path, undefined);
    assert.equal(found[2]?.path, undefined);
  } finally {
    await rm(one, { recursive: true, force: true });
    await rm(two, { recursive: true, force: true });
  }
});
