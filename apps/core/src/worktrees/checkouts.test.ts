// The dev worktree: one per repository, beside its main tree on `dev`, synced from the main branch when clean.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { access, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import {
  DEV_BRANCH,
  devState,
  devWorktree,
  existingDevWorktree,
  syncDev,
} from "./checkouts.ts";
import { folderState } from "./dev.ts";

const run = promisify(execFile);
const git = (cwd: string, ...args: string[]) =>
  run("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@t", ...args]);
const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

test("the dev worktree is made once beside the repository, synced when clean, and never removed", async () => {
  const base = await mkdtemp(join(tmpdir(), "workstation-dev-test-"));
  try {
    const repo = join(base, "repo");
    await run("git", ["init", "-q", "-b", "main", repo]);
    await writeFile(join(repo, "a.txt"), "a\n");
    await git(repo, "add", ".");
    await git(repo, "commit", "-qm", "first");
    const dev = await devWorktree(join(repo));
    assert.deepEqual(dev, { path: join(base, "repo-dev"), branch: DEV_BRANCH });
    assert.ok(await exists(join(base, "repo-dev", "a.txt")));
    // Asked from inside the dev worktree, it is the same one.
    assert.deepEqual(await devWorktree(join(base, "repo-dev")), dev);

    // The main branch moves on; a clean dev worktree takes it.
    await writeFile(join(repo, "b.txt"), "b\n");
    await git(repo, "add", ".");
    await git(repo, "commit", "-qm", "second");
    assert.equal((await devState(dev))?.behind, 1);
    assert.match(await syncDev(dev), /Synced 1 commit from main/);
    assert.ok(await exists(join(base, "repo-dev", "b.txt")));

    // Uncommitted work stops a sync.
    await writeFile(join(repo, "c.txt"), "c\n");
    await git(repo, "add", ".");
    await git(repo, "commit", "-qm", "third");
    await writeFile(join(base, "repo-dev", "wip.txt"), "wip\n");
    assert.match(await syncDev(dev), /Not synced: 1 uncommitted change/);
    assert.ok(await exists(dev.path));
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

test("with dev in the main tree, a dev worktree left from before does not count", async () => {
  const base = await mkdtemp(join(tmpdir(), "workstation-dev-test-"));
  try {
    const repo = join(base, "repo");
    await run("git", ["init", "-q", "-b", "main", repo]);
    await git(repo, "commit", "-q", "--allow-empty", "-m", "first");
    await devWorktree(repo);
    assert.ok(await existingDevWorktree(repo));
    await git(join(base, "repo-dev"), "switch", "-q", "--detach");
    await git(repo, "switch", "-q", DEV_BRANCH);
    assert.equal(await existingDevWorktree(repo), undefined);

    const runs = (await git(repo, "rev-parse", "HEAD")).stdout.trim();
    await git(repo, "commit", "-q", "--allow-empty", "-m", "second");
    await writeFile(join(repo, "a.txt"), "a\n");
    assert.match(
      await folderState(repo, runs),
      /on the branch dev, at \w+ second\. 1 commit not in main\. 1 commit not in what the owner runs\. 1 uncommitted file,/,
    );
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

test("a folder outside git, or a repository without a commit, gets none", async () => {
  const base = await mkdtemp(join(tmpdir(), "workstation-dev-test-"));
  try {
    assert.equal(await devWorktree(base), undefined);
    const empty = join(base, "empty");
    await run("git", ["init", "-q", empty]);
    assert.equal(await devWorktree(empty), undefined);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});
