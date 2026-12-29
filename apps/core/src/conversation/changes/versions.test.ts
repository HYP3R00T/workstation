// Versions of the owner's folder, through whole conversations and a real repository.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, describe, test } from "vitest";
import { rootOf } from "../../computer/files/snapshots.ts";
import { allItems, until } from "../../testing/helpers.ts";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../testing/scripted-core.ts";

describe("versions of the owner's folder", () => {
  let s: ScriptedCore;
  let root = "";
  let id = 0;
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      ["-C", root, "-c", "user.name=Owner", "-c", "user.email=o@o", ...args],
      { encoding: "utf8" },
    ).trim();
  const commits = () => Number(git("rev-list", "--count", "HEAD"));
  const last = () =>
    git("show", "--format=", "--name-only", "HEAD").split("\n").sort();
  const keep = async (on: boolean) => {
    const { revision } = (
      await s.request<{ revision: string }>("GET", "/api/preferences")
    ).body;
    await s.request("PATCH", "/api/preferences", {
      revision,
      set: { "workstation.versions": on },
    });
  };
  const bash = async (command: string) => {
    const said = await s.tool(id, "bash", { command });
    await until(async () =>
      (await s.workspace()).conversations.some(
        (item) => item.id === id && !item.busy,
      )
        ? true
        : undefined,
    );
    return said;
  };

  beforeAll(async () => {
    s = await scriptedCore();
    root = s.core.data.root;
    id = (await s.request<{ id: number }>("POST", "/api/conversations", {}))
      .body.id;
  });
  afterAll(() => s.close());

  test("nothing is a repository until the owner wants it", async () => {
    await bash(`mkdir -p ${root}/mcp; echo {} > ${root}/mcp/one.json`);
    assert.equal(existsSync(join(root, ".git")), false);
    const offers = async () =>
      (await allItems(s.core.url, s.cookie, 100, id)).filter(
        (item) => item.kind === "user" && /Keep versions/.test(item.text.text),
      ).length;
    assert.equal(await offers(), 1);
    await bash(`echo one > ${root}/skills/one.md; rm ${root}/mcp/one.json`);
    await bash(`echo more > ${root}/skills/more.md; rm ${root}/skills/more.md`);
    await bash(`echo once > ${root}/skills/once.md`);
    assert.equal(await offers(), 1, "offered once");
  });

  test("a turn's changes are one commit, and only those", async () => {
    await s.request("PUT", "/api/secrets/TEST_KEY", { value: "hush-hush-77" });
    await keep(true);
    await bash(`echo two > ${root}/skills/two.md`);
    await until(async () => (commits() === 2 ? true : undefined));
    assert.deepEqual(last(), ["skills/two.md"]);
    assert.match(
      git("log", "-1", "--format=%an|%s|%b"),
      /^Workstation\|Change skills\/two\.md\|Conversation: /,
    );
    assert.match(git("ls-files"), /skills\/one\.md/);
    assert.doesNotMatch(git("ls-files"), /^(state|conversations|data)\//m);

    // The owner's own work in progress, and what must never be kept.
    await writeFile(join(root, "hooks/mine.md"), "mine\n");
    git("add", "hooks/mine.md");
    await writeFile(
      join(root, ".git/hooks/pre-commit"),
      "#!/bin/sh\nexit 1\n",
      { mode: 0o755 },
    );
    await mkdir(join(root, "studio/other"), { recursive: true });
    execFileSync("git", ["init", "-q", join(root, "studio/other")]);
    await bash(
      `cd ${root}; echo 2 >> skills/two.md; rm skills/one.md; mkdir -p studio/a/node_modules; echo x > studio/a/index.ts; echo x > studio/a/node_modules/x; echo hush-hush-77 > studio/a/key.txt; echo A=1 > studio/a/.env; head -c 11000000 /dev/zero > studio/a/big.bin; echo x > studio/other/x`,
    );
    await until(async () => (commits() === 3 ? true : undefined));
    assert.deepEqual(last(), [
      "skills/one.md",
      "skills/two.md",
      "studio/a/index.ts",
    ]);
    assert.equal(git("diff", "--cached", "--name-only"), "hooks/mine.md");
  });

  test("a turn that changes nothing makes no commit, and a conversation's own files can still be undone", async () => {
    await bash("echo hello");
    await bash("echo hello > note.txt");
    assert.equal(commits(), 3);
    const { folder = "" } = (
      await s.request<{ folder?: string }>("GET", `/api/conversations/${id}`)
    ).body;
    if (folder !== "") assert.equal(await rootOf(folder), folder);
  });

  test("switched off, nothing more is committed", async () => {
    await keep(false);
    await bash(`echo three > ${root}/skills/three.md`);
    assert.equal(commits(), 3);
  });
});
