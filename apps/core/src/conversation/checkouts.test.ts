// A worker's own checkout: a git worktree on a branch of its own, made once per start and removed only when clean.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { access, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { makeCheckout, removeCheckout } from "./checkouts.ts";

const run = promisify(execFile);
const git = (cwd: string, ...args: string[]) =>
  run("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@t", ...args]);
const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

test("a checkout is made on its own branch, once, and removed when clean", async () => {
  const base = await mkdtemp(join(tmpdir(), "workstation-checkout-test-"));
  try {
    const repo = join(base, "repo");
    await run("git", ["init", "-q", repo]);
    await writeFile(join(repo, "a.txt"), "a\n");
    await git(repo, "add", ".");
    await git(repo, "commit", "-qm", "first");
    const made = await makeCheckout(repo, join(base, "checkouts"), "task:7");
    assert.ok(made);
    assert.equal(made.branch, "workstation/worker-task-7");
    assert.ok(await exists(join(made.path, "a.txt")));
    const branch = (await git(made.path, "branch", "--show-current")).stdout;
    assert.equal(branch.trim(), made.branch);
    // The same start gets the same checkout.
    assert.deepEqual(
      await makeCheckout(repo, join(base, "checkouts"), "task:7"),
      made,
    );
    // Uncommitted work keeps it; once committed, it goes and its branch stays.
    await writeFile(join(made.path, "b.txt"), "b\n");
    assert.equal(await removeCheckout(made), false);
    assert.ok(await exists(made.path));
    await git(made.path, "add", ".");
    await git(made.path, "commit", "-qm", "work");
    assert.equal(await removeCheckout(made), true);
    assert.equal(await exists(made.path), false);
    const branches = (await git(repo, "branch", "--list", made.branch)).stdout;
    assert.match(branches, /workstation\/worker-task-7/);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

test("a folder outside git, or a repository without a commit, gets none", async () => {
  const base = await mkdtemp(join(tmpdir(), "workstation-checkout-test-"));
  try {
    assert.equal(await makeCheckout(base, join(base, "c"), "1"), undefined);
    const empty = join(base, "empty");
    await run("git", ["init", "-q", empty]);
    assert.equal(await makeCheckout(empty, join(base, "c"), "2"), undefined);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});
