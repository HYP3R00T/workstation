// A worker's own worktree: made from dev, merged back, and kept whenever removing it would lose something.
import assert from "node:assert/strict";
import { access, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { type Checkout, devWorktree, git } from "./checkouts.ts";
import { bringIn, closeTree, openTree, ownTree } from "./worker-trees.ts";

const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

async function repository(
  run: (dev: Checkout, commit: typeof change) => Promise<void>,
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
    // Uncommitted work in dev itself is not merged over.
    const two = await ownTree(dev, "2");
    await commit(two, "two.txt", "2\n");
    await writeFile(join(dev.path, "mine.txt"), "mine\n");
    assert.match(
      await bringIn(dev, two),
      /^Not merged into dev: .*uncommitted/,
    );
    assert.ok(await exists(two.path));
  }));
