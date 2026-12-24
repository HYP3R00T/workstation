import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, test } from "vitest";
import { branchChanges, branchDiff } from "./branch-changes.ts";

const base = mkdtempSync(join(tmpdir(), "workstation-branch-"));
afterAll(() => rmSync(base, { recursive: true, force: true }));

function repository(name: string) {
  const folder = join(base, name);
  execFileSync("git", ["init", "-q", "-b", "main", folder]);
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      ["-C", folder, "-c", "user.name=t", "-c", "user.email=t@t", ...args],
      { stdio: "ignore" },
    );
  const put = (path: string, text: string) =>
    writeFileSync(join(folder, path), text);
  const commit = (message: string) => {
    git("add", "-A");
    git("commit", "-qm", message);
  };
  return { folder, git, put, commit };
}

test("a branch: its commits, what is not committed, and new files", async () => {
  const { folder, git, put, commit } = repository("one");
  put("a.txt", "one\ntwo\n");
  put("gone.txt", "x\n");
  commit("start");
  git("switch", "-qc", "dev");
  put("a.txt", "one\n2\n");
  rmSync(join(folder, "gone.txt"));
  commit("on dev");
  // The main branch going on is no change of this one.
  git("switch", "-q", "main");
  put("main.txt", "m\n");
  commit("on main");
  git("switch", "-q", "dev");
  put("b*.txt", "new\nfile\n");
  put("photo", "\0\0");
  assert.deepEqual(await branchChanges(folder), {
    ...{ folder, branch: "dev", against: "main", commits: 1, more: 0 },
    files: [
      { path: "a.txt", kind: "changed", added: 1, removed: 1 },
      { path: "b*.txt", kind: "added", added: 2, removed: 0 },
      { path: "gone.txt", kind: "removed", added: 0, removed: 1 },
      { path: "photo", kind: "added" },
    ],
  });
  assert.equal(
    (await branchDiff(folder, "a.txt")).diff,
    "@@ -1,2 +1,2 @@\n one\n-two\n+2\n",
  );
  assert.equal(
    (await branchDiff(folder, "b*.txt")).diff,
    "@@ -0,0 +1,2 @@\n+new\n+file",
  );
  assert.deepEqual(await branchDiff(folder, "photo"), {});
  await assert.rejects(branchDiff(folder, "../../etc/passwd"));

  // One made from dev is compared with dev.
  git("add", "-A");
  git("commit", "-qm", "more");
  git("switch", "-qc", "worker/1");
  put("a.txt", "one\n3\n");
  commit("a worker's");
  const worker = await branchChanges(folder);
  assert.equal(worker.against, "dev");
  assert.deepEqual(
    worker.files.map(({ path }) => path),
    ["a.txt"],
  );
});

test("the main branch alone shows what is not committed", async () => {
  const { folder, put, commit } = repository("two");
  await assert.rejects(branchChanges(folder), /no repository with a commit/);
  put("a.txt", "a\n");
  commit("start");
  put("a.txt", "b\n");
  const found = await branchChanges(folder);
  assert.equal(found.against, undefined);
  assert.equal(found.files.length, 1);
  await assert.rejects(branchChanges(base), /no repository/);
});

test("a repository's own programs do not run", async () => {
  const { folder, git, put, commit } = repository("three");
  put("a.txt", "a\n");
  put(".gitattributes", "* diff=evil\n");
  commit("start");
  const ran = join(base, "ran");
  for (const name of [
    "diff.evil.textconv",
    "diff.evil.command",
    "diff.external",
    "core.fsmonitor",
  ])
    git("config", name, `sh -c 'touch ${ran}; cat "$1"' -`);
  put("a.txt", "b\n");
  await branchChanges(folder);
  await branchDiff(folder, "a.txt");
  assert.throws(() => execFileSync("test", ["-e", ran]));
});
