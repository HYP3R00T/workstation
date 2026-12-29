// What a new worktree gets before a worker starts there: files that git leaves out, and one command.
import assert from "node:assert/strict";
import {
  access,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "vitest";
import { type Dev, devWorktree, git } from "./checkouts.ts";
import { makeReady } from "./prepare.ts";
import { bringIn, ownTree } from "./worker-trees.ts";

const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

/** A repository whose files `.env*`, `local/` and `made.db` git leaves out, and its dev worktree. */
async function project(run: (repo: string, dev: Dev) => Promise<void>) {
  const base = await mkdtemp(join(tmpdir(), "workstation-ready-test-"));
  try {
    const repo = join(base, "repo");
    await git(base, ["init", "-q", "-b", "main", repo]);
    await git(repo, ["config", "user.name", "t"]);
    await git(repo, ["config", "user.email", "t@t"]);
    await writeFile(join(repo, ".gitignore"), ".env*\nlocal/\nmade.db\n");
    await mkdir(join(repo, "app"));
    await writeFile(join(repo, "app/page.txt"), "a\n");
    await git(repo, ["add", "."]);
    await git(repo, ["commit", "-qm", "start"]);
    await writeFile(join(repo, ".env"), "PORT=1\n");
    await mkdir(join(repo, "local/deep"), { recursive: true });
    await writeFile(join(repo, "local/deep/a b.json"), "{}\n");
    const dev = await devWorktree(repo);
    assert.ok(dev);
    await run(repo, dev);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
}

const text = (...path: string[]) => readFile(join(...path), "utf8");

test("files that git leaves out are copied, the command runs, and it is told", () =>
  project(async (repo, dev) => {
    const one = await ownTree(dev, "1");
    const said = await makeReady(repo, one, {
      copy: [".env", "local"],
      run: "cat .env > made.db",
    });
    assert.equal(
      said,
      "Copied from the project's folder, and not in git: .env, local/deep/a b.json. `cat .env > made.db` was run there and ended well.",
    );
    assert.equal(await text(one.path, "local/deep/a b.json"), "{}\n");
    assert.equal(await text(one.path, "made.db"), "PORT=1\n");
  }));

test("what was there from the start does not keep a worktree that is done, unless it was changed", () =>
  project(async (repo, dev) => {
    const want = { copy: [".env", "local"], run: "echo 1 > made.db" };
    const one = await ownTree(dev, "1");
    await makeReady(repo, one, want);
    assert.equal(await bringIn(dev, one), "It committed nothing.");
    assert.equal(await exists(one.path), false);

    const two = await ownTree(dev, "2");
    await makeReady(repo, two, want);
    await writeFile(join(two.path, ".env"), "PORT=22\n");
    await writeFile(join(two.path, "local/new.json"), "{}\n");
    assert.match(
      await bringIn(dev, two),
      /stay in .*: \.env, local\/new\.json\.$/,
    );
    assert.equal(await text(two.path, ".env"), "PORT=22\n");
  }));

test("what a worker made stays its own when the worktree is made ready again", () =>
  project(async (repo, dev) => {
    const own = await ownTree(dev, "1");
    await makeReady(repo, own, { copy: [".env"] });
    await writeFile(join(own.path, "made.db"), "work\n");
    await writeFile(join(own.path, ".env"), "PORT=22\n");
    await makeReady(repo, own, { copy: [".env", "local"] });
    assert.match(await bringIn(dev, own), /stay in .*: \.env, made\.db\.$/);
  }));

test("two at once make a worktree ready one time", () =>
  project(async (repo, dev) => {
    const run = "echo x >> made.db";
    await Promise.all([1, 2].map(() => makeReady(repo, dev, { run })));
    assert.equal(await text(dev.path, "made.db"), "x\n");
  }));

test("a worktree is made ready once, and again when what is set changes", () =>
  project(async (repo, dev) => {
    const run = "echo x >> made.db";
    const first = await makeReady(repo, dev, { run });
    assert.equal(await makeReady(repo, dev, { run }), first);
    assert.equal(await text(dev.path, "made.db"), "x\n");
    await writeFile(join(dev.path, ".env"), "MINE=1\n");
    await makeReady(repo, dev, { run, copy: [".env"] });
    assert.equal(await text(dev.path, "made.db"), "x\nx\n");
    // What is there already is never overwritten.
    assert.equal(await text(dev.path, ".env"), "MINE=1\n");
    assert.equal(await makeReady(repo, dev, undefined), undefined);
  }));

test("only what git leaves out is copied, no link, and nothing from elsewhere", () =>
  project(async (repo, dev) => {
    await writeFile(join(repo, "..", "outside.txt"), "no");
    await symlink(join(repo, "..", "outside.txt"), join(repo, ".env.link"));
    await symlink(join(repo, ".."), join(repo, "local/up"));
    await writeFile(join(repo, "loose.txt"), "not ignored");
    const said = await makeReady(repo, dev, {
      copy: [".env.link", "local/up/outside.txt", "loose.txt", "app"],
    });
    assert.doesNotMatch(said ?? "", /Copied/);
    assert.match(
      said ?? "",
      /has no such file that git ignores: .*loose\.txt, app\.$/,
    );
    for (const name of [".env.link", "local", "loose.txt"])
      assert.equal(await exists(join(dev.path, name)), false, name);
  }));

test("a command that fails is told, with the end of what it said", () =>
  project(async (repo, dev) => {
    const said = await makeReady(repo, dev, {
      run: "echo looking; echo no shelf >&2; exit 3",
    });
    assert.match(
      said ?? "",
      /failed with code 3\. Do what is missing yourself\..*\nlooking\n+no shelf$/,
    );
  }));

test("a project in a folder of the repository gets its files there", () =>
  project(async (repo, dev) => {
    await writeFile(join(repo, "app/.env"), "APP=1\n");
    const said = await makeReady(join(repo, "app"), dev, {
      copy: [".env"],
      run: "test -f page.txt",
    });
    assert.match(said ?? "", /: \.env\. .*ended well/);
    assert.equal(await text(dev.path, "app/.env"), "APP=1\n");
    assert.equal(await exists(join(dev.path, ".env")), false);
  }));
