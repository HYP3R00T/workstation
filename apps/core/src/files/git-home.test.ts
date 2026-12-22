import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { dayOf, gitActivity, parseLog, parseSearch } from "./git-home.ts";

test("parseLog reads each commit and its shortstat", () => {
  const text = [
    "@aaa 1700000000",
    "",
    " 3 files changed, 10 insertions(+), 2 deletions(-)",
    "@bbb 1700000100",
    "",
    " 1 file changed, 1 deletion(-)",
    "@ccc 1700000200",
  ].join("\n");
  assert.deepEqual(parseLog(text), [
    { hash: "aaa", at: 1700000000000, additions: 10, deletions: 2 },
    { hash: "bbb", at: 1700000100000, additions: 0, deletions: 1 },
    { hash: "ccc", at: 1700000200000, additions: 0, deletions: 0 },
  ]);
});

test("parseSearch maps gh's JSON", () => {
  const text = JSON.stringify([
    {
      number: 7,
      title: "Fix it",
      repository: { nameWithOwner: "me/app" },
      url: "https://github.com/me/app/pull/7",
      updatedAt: "2026-01-02T03:04:05Z",
      isDraft: true,
    },
  ]);
  assert.deepEqual(parseSearch(text), [
    {
      number: 7,
      title: "Fix it",
      repository: "me/app",
      url: "https://github.com/me/app/pull/7",
      updatedAt: Date.parse("2026-01-02T03:04:05Z"),
      draft: true,
    },
  ]);
});

test("dayOf is the local calendar day", () => {
  assert.equal(dayOf(new Date(2026, 11, 5, 23, 30).getTime()), "2026-12-05");
});

test("commits are split by project, and one in two projects counts once", async () => {
  const base = await mkdtemp(join(tmpdir(), "workstation-git-home-"));
  try {
    const repository = (name: string, commits: number) => {
      const folder = join(base, name);
      const run = (...args: string[]) =>
        execFileSync("git", args, { stdio: "ignore" });
      run("init", "-q", "-b", "main", folder);
      run("-C", folder, "config", "user.email", "me@example.com");
      run("-C", folder, "config", "user.name", "Me");
      for (let index = 0; index < commits; index++)
        run(
          "-C",
          folder,
          "commit",
          "-q",
          "--allow-empty",
          "--no-verify",
          "-m",
          `${name} ${index}`,
        );
      return folder;
    };
    const small = repository("small", 1);
    const large = repository("large", 3);
    const found = await gitActivity(
      [
        { name: "Small", folders: [small] },
        { name: "Large", folders: [large] },
        { name: "Again", folders: [large] },
      ],
      14,
    );
    assert.equal(found.commits, 4);
    assert.deepEqual(found.projects, [
      { name: "Large", commits: 3 },
      { name: "Small", commits: 1 },
    ]);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});
