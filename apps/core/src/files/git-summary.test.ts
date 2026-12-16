import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { parseStatus, repositorySummary } from "./git-summary.ts";

test("status lines give the branch, upstream distance and changed files", () => {
  assert.deepEqual(
    parseStatus("## dev...origin/dev [ahead 2, behind 1]\n M a.ts\n?? b.ts\n"),
    { branch: "dev", upstream: "origin/dev", ahead: 2, behind: 1, changes: 2 },
  );
  assert.deepEqual(parseStatus("## main\n"), {
    branch: "main",
    ahead: 0,
    behind: 0,
    changes: 0,
  });
  assert.deepEqual(parseStatus("## HEAD (no branch)\n"), {
    ahead: 0,
    behind: 0,
    changes: 0,
  });
});

test("a repository's summary, and nothing for a plain folder", async () => {
  const folder = await mkdtemp(join(tmpdir(), "workstation-git-"));
  try {
    assert.equal(await repositorySummary(folder), undefined);
    const run = (...args: string[]) =>
      execFileSync("git", ["-C", folder, ...args], { stdio: "ignore" });
    run("init", "-q", "-b", "main");
    await writeFile(join(folder, "a.txt"), "a");
    run("add", "a.txt");
    run(
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.com",
      "commit",
      "-q",
      "-m",
      "First commit",
    );
    await writeFile(join(folder, "b.txt"), "b");
    const summary = await repositorySummary(folder);
    assert.equal(summary?.branch, "main");
    assert.equal(summary?.changes, 1);
    assert.equal(summary?.commits.length, 1);
    assert.equal(summary?.commits[0]?.subject, "First commit");
    assert.equal(summary?.commits[0]?.author, "Test");
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
