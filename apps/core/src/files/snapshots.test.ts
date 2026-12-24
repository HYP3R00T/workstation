// Copies of a folder before and after a change: what they see, what they leave out, and putting files back.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  readlink,
  realpath,
  rm,
  stat,
  symlink,
  truncate,
  writeFile,
} from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, test } from "vitest";
import { FolderLeftOut, rootOf, Snapshots } from "./snapshots.ts";

describe("snapshots of a folder", () => {
  let base: string;
  let root: string;
  let snapshots: Snapshots;
  const file = (path: string) => join(root, path);
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      ["-c", "user.name=t", "-c", "user.email=t@t", "-C", root, ...args],
      { encoding: "utf8" },
    );

  beforeAll(async () => {
    base = await realpath(
      await mkdtemp(join(tmpdir(), "workstation-snapshots-")),
    );
  });
  afterAll(() => rm(base, { recursive: true, force: true }));
  beforeEach(async () => {
    root = await mkdtemp(join(base, "project-"));
    snapshots = new Snapshots(join(base, "restore"));
  });

  const changesOf = async (work: () => Promise<unknown>, only?: string) => {
    const one = await snapshots.take(root, only);
    await work();
    const two = await snapshots.take(root, only);
    return snapshots.between(root, one.tree, two.tree);
  };

  test("sees files added, changed and removed, and puts each back", async () => {
    await writeFile(file("a.txt"), "one\ntwo\n");
    await writeFile(file("gone.txt"), "here\n");
    await writeFile(file("run.sh"), "x\n");
    await chmod(file("run.sh"), 0o755);
    const changes = await changesOf(async () => {
      await writeFile(file("a.txt"), "one\n2\n");
      await rm(file("gone.txt"));
      await chmod(file("run.sh"), 0o644);
      await mkdir(file("new/deep"), { recursive: true });
      await writeFile(file("new/deep/b.txt"), "b\n");
      await symlink("a.txt", file("link"));
    });
    assert.deepEqual(
      changes.map((change) => [
        change.path,
        change.before !== undefined,
        change.after !== undefined,
      ]),
      [
        ["a.txt", true, true],
        ["gone.txt", true, false],
        ["link", false, true],
        ["new/deep/b.txt", false, true],
        ["run.sh", true, true],
      ],
    );
    const [a] = changes;
    assert.deepEqual([a?.added, a?.removed], [1, 1]);
    assert.match(
      (await snapshots.diff(root, a?.before, a?.after)) ?? "",
      /^@@.*\n one\n-two\n\+2\n$/,
    );
    for (const change of changes)
      assert.equal(
        await snapshots.put(root, change.path, change.after, change.before),
        true,
        change.path,
      );
    assert.equal(await readFile(file("a.txt"), "utf8"), "one\ntwo\n");
    assert.equal(await readFile(file("gone.txt"), "utf8"), "here\n");
    assert.equal((await stat(file("run.sh"))).mode & 0o777, 0o755);
    await assert.rejects(stat(file("new")), "the folders it made go too");
    await assert.rejects(readlink(file("link")));
  });

  test("leaves a file alone that is not as it was left", async () => {
    await writeFile(file("a.txt"), "one\n");
    const [change] = await changesOf(() => writeFile(file("a.txt"), "two\n"));
    await writeFile(file("a.txt"), "the person's\n");
    assert.equal(
      await snapshots.put(root, "a.txt", change?.after, change?.before),
      false,
    );
    assert.equal(await readFile(file("a.txt"), "utf8"), "the person's\n");
  });

  test("never writes through a link out of the folder", async () => {
    await mkdir(file("d"));
    await writeFile(file("d/a.txt"), "one\n");
    const [change] = await changesOf(() => rm(file("d/a.txt")));
    const elsewhere = await mkdtemp(join(base, "elsewhere-"));
    await rm(file("d"), { recursive: true });
    await symlink(elsewhere, file("d"));
    assert.equal(
      await snapshots.put(root, "d/a.txt", undefined, change?.before),
      false,
    );
    await assert.rejects(stat(join(elsewhere, "a.txt")));
  });

  test("leaves out what the project ignores, large files and other repositories, and the project's git alone", async () => {
    git("init", "-q");
    await writeFile(file(".gitignore"), "ignored.txt\n");
    await writeFile(file(".git/info/exclude"), "mine.txt\n");
    // The project's own rewriting of line ends and filters does not touch the copies.
    await writeFile(file(".gitattributes"), "* text eol=crlf\n*.f filter=no\n");
    await writeFile(file("staged.txt"), "staged\n");
    git("add", "staged.txt");
    git("commit", "-qm", "one");
    await writeFile(file("staged.txt"), "staged again\n");
    git("add", "staged.txt");
    const index = await readFile(file(".git/index"));
    const status = git("status", "--porcelain", "--branch");
    await mkdir(file("other"));
    execFileSync("git", ["init", "-q", file("other")]);
    await writeFile(file("big.bin"), "");
    let large: string[] = [];
    const changes = await changesOf(async () => {
      await writeFile(file("ignored.txt"), "x");
      await writeFile(file("mine.txt"), "x");
      await writeFile(file("other/a.txt"), "x");
      await writeFile(file("crlf.f"), "a\r\nb\n");
      await truncate(file("big.bin"), 11 * 1024 * 1024);
      large = (await snapshots.take(root)).large.map((item) => item.path);
    });
    assert.deepEqual(
      changes.map((change) => change.path),
      ["crlf.f"],
    );
    assert.deepEqual(large, ["big.bin"]);
    await rm(file("crlf.f"));
    await snapshots.put(root, "crlf.f", undefined, changes[0]?.after);
    assert.equal(await readFile(file("crlf.f"), "utf8"), "a\r\nb\n");
    await rm(file("crlf.f"));
    await rm(file("big.bin"));
    await rm(file("other"), { recursive: true });
    assert.deepEqual(await readFile(file(".git/index")), index);
    assert.equal(git("status", "--porcelain", "--branch"), status);
    assert.equal(git("for-each-ref").trim().split("\n").length, 1);
    assert.equal(git("stash", "list"), "");
  });

  test("one named file is seen without looking through the folder", async () => {
    await writeFile(file("a.txt"), "one\n");
    const changes = await changesOf(async () => {
      await writeFile(file("a.txt"), "two\n");
      await writeFile(file("b.txt"), "someone else's\n");
    }, "a.txt");
    assert.deepEqual(
      changes.map((change) => change.path),
      ["a.txt"],
    );
  });

  test("does not copy the home folder", async () => {
    await assert.rejects(snapshots.take(homedir()), FolderLeftOut);
    await assert.rejects(snapshots.take("/"), FolderLeftOut);
  });

  test("the top of the repository is the folder", async () => {
    git("init", "-q");
    await mkdir(file("src"));
    assert.equal(await rootOf(file("src")), root);
    await rm(file(".git"), { recursive: true });
    assert.equal(await rootOf(file("src")), file("src"));
  });

  test("what is old, or whose folder is gone, is dropped", async () => {
    await writeFile(file("a.txt"), "one\n");
    const [change] = await changesOf(() => writeFile(file("a.txt"), "two\n"));
    await snapshots.tidy();
    assert.equal(
      await snapshots.put(root, "a.txt", change?.after, change?.before),
      true,
    );
    await rm(root, { recursive: true });
    await snapshots.tidy();
    await mkdir(root);
    await assert.rejects(snapshots.diff(root, change?.before, change?.after));
  });
});
