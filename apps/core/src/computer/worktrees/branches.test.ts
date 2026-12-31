// Switching a folder's branch, on real repositories: what it does, and that it stays where it is when something of the
// owner's would be lost.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, test } from "vitest";
import {
  NotSwitched,
  parseWorktrees,
  repositoryIn,
  switchTo,
  whyNot,
  worktreeOf,
} from "./branches.ts";

let base: string;
let count = 0;
let shop: string;

const at =
  (folder: string) =>
  (...args: string[]) =>
    execFileSync(
      "git",
      [
        ...["-C", folder, "-c", "user.name=Test"],
        ...["-c", "user.email=test@example.com", ...args],
      ],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    ).trim();
const git = (...args: string[]) => at(shop)(...args);
const here = () => git("symbolic-ref", "--short", "HEAD");
const put = (name: string, text: string) => writeFile(join(shop, name), text);
const read = (name: string) => readFile(join(shop, name), "utf8");
const refused = (ref: string, why: RegExp) =>
  assert.rejects(switchTo(shop, ref), (error) => {
    assert.ok(error instanceof NotSwitched);
    assert.match(error.message, why);
    return true;
  });

beforeAll(async () => {
  base = await realpath(await mkdtemp(join(tmpdir(), "ws-branches-")));
});
afterAll(() => rm(base, { recursive: true, force: true }));

/** `main` has page.txt, and `other` another text in it. */
beforeEach(async () => {
  count += 1;
  shop = join(base, `shop-${count}`);
  await mkdir(shop);
  git("init", "-q", "-b", "main");
  await put("page.txt", "main\n");
  git("add", ".");
  git("commit", "-q", "-m", "First");
  git("switch", "-q", "-c", "other");
  await put("page.txt", "other\n");
  git("commit", "-q", "-am", "Other");
  git("switch", "-q", "main");
});

test("a local branch is checked out, and changes that do no harm come along", async () => {
  await put("notes.txt", "mine\n");
  await switchTo(shop, "refs/heads/other");
  assert.equal(here(), "other");
  assert.equal(await read("page.txt"), "other\n");
  assert.equal(await read("notes.txt"), "mine\n");
});

test("changes the other branch would overwrite stay, and so does the branch", async () => {
  await put("page.txt", "not committed\n");
  await refused(
    "refs/heads/other",
    /^page\.txt would lose changes that are not committed/,
  );
  assert.equal(here(), "main");
  assert.equal(await read("page.txt"), "not committed\n");
  assert.equal(git("stash", "list"), "");
});

test("a file git does not track, or ignores, is not overwritten either", async () => {
  git("switch", "-q", "other");
  await put("local.env", "from the branch\n");
  git("add", ".");
  git("commit", "-q", "-m", "A file");
  git("switch", "-q", "main");
  await put("local.env", "mine\n");
  await refused("refs/heads/other", /^local\.env would be overwritten/);
  await writeFile(join(shop, ".git/info/exclude"), "local.env\n");
  await refused("refs/heads/other", /^local\.env would be overwritten/);
  assert.equal(await read("local.env"), "mine\n");
  assert.equal(here(), "main");
});

test("a branch open in another worktree is named with its place, and refused", async () => {
  const beside = join(base, `beside-${count}`);
  git("worktree", "add", "-q", beside, "other");
  const found = await repositoryIn(shop);
  assert.deepEqual(
    found?.worktrees.map(({ path, branch }) => [path, branch]),
    [
      [shop, "main"],
      [beside, "other"],
    ],
  );
  assert.equal(
    found?.local.find(({ name }) => name === "other")?.openIn,
    beside,
  );
  await refused(
    "refs/heads/other",
    new RegExp(`other is open in beside-${count}`),
  );
  assert.equal((await repositoryIn(beside))?.top, beside);
});

test("a remote's branch gets a local one that follows it, and is listed only until then", async () => {
  const remote = join(base, `remote-${count}`);
  at(base)("init", "-q", "--bare", remote);
  git("remote", "add", "team/origin", remote);
  git("push", "-q", "team/origin", "main", "other", "other:feature/new");
  git("branch", "-qD", "other");
  const names = async () =>
    (await repositoryIn(shop))?.remote.map(({ name }) => name).sort();
  assert.deepEqual(await names(), [
    "team/origin/feature/new",
    "team/origin/other",
  ]);
  await switchTo(shop, "refs/remotes/team/origin/feature/new");
  assert.equal(here(), "feature/new");
  assert.equal(
    git("rev-parse", "--abbrev-ref", "@{upstream}"),
    "team/origin/feature/new",
  );
  assert.deepEqual(await names(), ["team/origin/other"]);
});

test("from a detached HEAD it switches, unless commits there would be lost", async () => {
  git("switch", "-q", "--detach");
  await switchTo(shop, "refs/heads/other");
  assert.equal(here(), "other");
  git("switch", "-q", "--detach");
  git("commit", "-q", "--allow-empty", "-m", "On no branch");
  await refused("refs/heads/main", /on no branch/);
  git("branch", "kept");
  await switchTo(shop, "refs/heads/main");
  assert.equal(here(), "main");
});

test("only a branch of the list is taken, never an option or a commit", async () => {
  const commit = git("rev-parse", "HEAD");
  git("update-ref", "refs/heads/-f", commit);
  await put("page.txt", "not committed\n");
  for (const ref of ["refs/heads/-f", "-f", "other", commit, "refs/heads/no"])
    await refused(ref, /not there any more/);
  assert.equal(await read("page.txt"), "not committed\n");
});

test("a project that is a part of its repository, and a merge under way, are left alone", async () => {
  await mkdir(join(shop, "part"));
  await assert.rejects(
    switchTo(join(shop, "part"), "refs/heads/other"),
    /only a part of the repository/,
  );
  await put("page.txt", "again\n");
  git("commit", "-q", "-am", "Again");
  assert.throws(() => git("merge", "other"));
  await refused("refs/heads/other", /in the middle of/);
});

test("a folder belongs to the innermost worktree around it", async () => {
  const trees = [{ path: "/a" }, { path: "/a/b" }, { path: "/ab" }];
  assert.equal(await worktreeOf("/a/b/c", trees), "/a/b");
  assert.equal(await worktreeOf("/a/x", trees), "/a");
  assert.equal(await worktreeOf("/abc", trees), undefined);
});

test("worktrees without files or whose folder is gone are left out", () => {
  const text = [
    "worktree /r.git\nbare",
    "worktree /gone\nHEAD 1111111111\nbranch refs/heads/x\nprunable gone",
    "worktree /here\nHEAD 2222222222\ndetached",
  ].join("\n\n");
  assert.deepEqual(parseWorktrees(`${text}\n\n`), [
    { path: "/here", commit: "2222222" },
  ]);
});

test("what git says that nobody foresaw is passed on in its own words", () => {
  assert.equal(whyNot("fatal: something odd\n"), "Git: something odd");
  assert.equal(whyNot(""), "Git could not switch the branch.");
});
