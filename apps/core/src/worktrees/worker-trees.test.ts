// A worker's own worktree: made from dev, merged back, and kept whenever removing it would lose something.
import assert from "node:assert/strict";
import {
  access,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { type Checkout, type Dev, devWorktree, git } from "./checkouts.ts";
import { bringIn, closeTree, openTree, ownTree } from "./worker-trees.ts";

const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

async function repository(
  run: (dev: Dev, commit: typeof change) => Promise<void>,
) {
  const base = await mkdtemp(join(tmpdir(), "workstation-trees-test-"));
  try {
    const repo = join(base, "repo");
    await git(base, ["init", "-q", "-b", "main", repo]);
    await git(repo, ["config", "user.name", "t"]);
    await git(repo, ["config", "user.email", "t@t"]);
    await change({ path: repo, branch: "main" }, "a.txt", "a\n");
    const dev = await devWorktree(repo);
    assert.ok(dev);
    await run(dev, change);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
}

async function change(tree: Checkout, file: string, text: string) {
  await writeFile(join(tree.path, file), text);
  await git(tree.path, ["add", "."]);
  await git(tree.path, ["commit", "-qm", file]);
}

test("two workers' commits come together in dev, and their worktrees go", () =>
  repository(async (dev, commit) => {
    const one = await ownTree(dev, "1");
    const two = await ownTree(dev, "2");
    assert.deepEqual(one, { path: `${dev.path}-1`, branch: "worker/1" });
    await commit(one, "one.txt", "1\n");
    await commit(two, "two.txt", "2\n");
    assert.match(await bringIn(dev, one), /^Its 1 commit is merged into dev/);
    assert.match(await bringIn(dev, two), /^Its 1 commit is merged into dev/);
    assert.ok(await exists(join(dev.path, "one.txt")));
    assert.ok(await exists(join(dev.path, "two.txt")));
    assert.equal(await exists(one.path), false);
    assert.equal(await exists(two.path), false);
    // Sent more work, it is made again from dev as it is now.
    await openTree(dev, one);
    assert.ok(await exists(join(one.path, "two.txt")));
    assert.equal(await bringIn(dev, one), "It committed nothing.");
  }));

test("a conflict names the files, leaves dev as it was, and is merged once settled", () =>
  repository(async (dev, commit) => {
    const one = await ownTree(dev, "1");
    await commit(one, "a.txt", "one\n");
    await commit(dev, "a.txt", "dev\n");
    const said = await bringIn(dev, one);
    assert.match(said, /^Not merged: it conflicts with dev in a\.txt\./);
    assert.equal(await readFile(join(dev.path, "a.txt"), "utf8"), "dev\n");
    assert.equal(await git(dev.path, ["status", "--porcelain"]), "");
    await git(one.path, ["merge", "-X", "ours", "--no-edit", "dev"]);
    assert.match(await bringIn(dev, one), /merged into dev/);
    assert.equal(await readFile(join(dev.path, "a.txt"), "utf8"), "one\n");
  }));

test("work that is not in dev is never removed", () =>
  repository(async (dev, commit) => {
    const one = await ownTree(dev, "1");
    await commit(one, "one.txt", "1\n");
    await closeTree(dev, one);
    assert.ok(await exists(one.path), "unmerged commits");
    await writeFile(join(one.path, "wip.txt"), "wip\n");
    assert.match(await bringIn(dev, one), /It left 1 uncommitted change in/);
    assert.ok(await exists(join(one.path, "wip.txt")));
  }));

test("dev in the owner's own folder: workers beside it, and what the owner has there stays", () =>
  repository(async (side, commit) => {
    const repo = side.path.replace(/-dev$/, "");
    await git(repo, ["worktree", "remove", side.path]);
    await git(repo, ["switch", "-q", "dev"]);
    const dev = await devWorktree(repo);
    assert.deepEqual(dev, { path: repo, branch: "dev", owners: true });
    const one = await ownTree(dev, "1");
    assert.equal(one.path, `${repo}-dev-1`);
    // Work of the owner's elsewhere is no hindrance, and is left as it is.
    await writeFile(join(repo, "mine.txt"), "mine\n");
    await commit(one, "one.txt", "1\n");
    assert.match(await bringIn(dev, one), /^Its 1 commit is merged into dev/);
    assert.equal(await git(repo, ["status", "--porcelain"]), "?? mine.txt");
    // In the same file git refuses, and nothing is lost on either side.
    const two = await ownTree(dev, "2");
    await commit(two, "a.txt", "2\n");
    await writeFile(join(repo, "a.txt"), "mine\n");
    const said = await bringIn(dev, two);
    assert.match(said, /^Not merged into dev: .*overwritten by merge: a\.txt/);
    assert.equal(await readFile(join(repo, "a.txt"), "utf8"), "mine\n");
    assert.ok(await exists(two.path));
    await git(repo, ["checkout", "a.txt"]);
    // A merge the owner is in the middle of is theirs to end.
    await git(repo, ["branch", "theirs", "HEAD~1"]);
    await git(repo, ["switch", "-q", "theirs"]);
    await rm(join(repo, "mine.txt"));
    await commit({ path: repo, branch: "theirs" }, "b.txt", "b\n");
    await git(repo, ["switch", "-q", "dev"]);
    await git(repo, ["merge", "--no-commit", "--no-ff", "theirs"]);
    assert.match(await bringIn(dev, two), /^Not merged into dev: /);
    assert.ok(await exists(join(repo, ".git", "MERGE_HEAD")));
  }));

test("a worktree with a file that .gitignore names stays, but not for what builds make", () =>
  repository(async (dev, commit) => {
    await commit(dev, ".gitignore", "*.sqlite\nnode_modules\n");
    const one = await ownTree(dev, "1");
    await commit(one, "one.txt", "1\n");
    await mkdir(join(one.path, "node_modules"));
    await writeFile(join(one.path, "node_modules/x"), "x");
    await writeFile(join(one.path, "found.sqlite"), "x");
    assert.match(await bringIn(dev, one), /merged into dev.*found\.sqlite\.$/);
    assert.ok(await exists(join(one.path, "found.sqlite")));
    await rm(join(one.path, "found.sqlite"));
    await bringIn(dev, one);
    assert.equal(await exists(one.path), false);
  }));
