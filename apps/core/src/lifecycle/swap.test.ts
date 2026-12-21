import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { dataFolderAt, resolveHome } from "../storage/home.ts";
import { restoreData, snapshotData, swapTo } from "./swap.ts";

const git = (cwd: string, ...args: string[]) =>
  execFileSync(
    "git",
    ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@t", ...args],
    { encoding: "utf8" },
  ).trim();

test("a snapshot of the conversation store can be put back, and only the last few are kept", async () => {
  const base = await mkdtemp(join(tmpdir(), "ws-swap-"));
  try {
    const data = dataFolderAt(join(base, "data"));
    await mkdir(data.state, { recursive: true });
    assert.equal(snapshotData(data, "none"), undefined);
    const db = new DatabaseSync(data.durable);
    db.exec("CREATE TABLE t (v TEXT); INSERT INTO t VALUES ('before');");
    db.close();
    const snapshot = snapshotData(data, "abc");
    assert.ok(snapshot !== undefined);
    const later = new DatabaseSync(data.durable);
    later.exec("UPDATE t SET v = 'after'");
    later.close();
    restoreData(data, snapshot);
    const back = new DatabaseSync(data.durable, { readOnly: true });
    assert.deepEqual(
      { ...back.prepare("SELECT v FROM t").get() },
      { v: "before" },
    );
    back.close();
    for (let index = 0; index < 7; index++) snapshotData(data, `n${index}`);
    assert.equal((await readdir(join(data.state, "snapshots"))).length, 5);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

test("a swap fast-forwards and prepares, and goes back when preparing fails", async () => {
  const base = await mkdtemp(join(tmpdir(), "ws-swap-"));
  const before = process.env.WORKSTATION_DATA;
  try {
    const repo = join(base, "repo");
    await mkdir(repo);
    git(repo, "init", "-q", "-b", "main");
    await writeFile(join(repo, "a.txt"), "one\n");
    git(repo, "add", "-A");
    git(repo, "commit", "-q", "-m", "one");
    const one = git(repo, "rev-parse", "HEAD");
    git(repo, "switch", "-q", "-c", "next");
    await writeFile(join(repo, "a.txt"), "two\n");
    git(repo, "commit", "-q", "-am", "two");
    const two = git(repo, "rev-parse", "HEAD");
    git(repo, "switch", "-q", "main");
    const home = resolveHome(join(base, "machine"));
    process.env.WORKSTATION_DATA = join(base, "data");

    const failed = await swapTo({
      repo,
      target: two,
      what: "Moved",
      home,
      prepare: () => {
        if (git(repo, "rev-parse", "HEAD") === two) throw new Error("no");
      },
    });
    assert.equal(failed.ok, false);
    assert.equal(failed.step, "prepare");
    assert.equal(git(repo, "rev-parse", "HEAD"), one);

    const prepared: string[] = [];
    const moved = await swapTo({
      repo,
      target: two,
      what: "Moved",
      home,
      prepare: () => prepared.push(git(repo, "rev-parse", "HEAD")),
    });
    assert.equal(moved.ok, true, moved.detail);
    assert.match(moved.detail, /No Core was running/);
    assert.equal(git(repo, "rev-parse", "HEAD"), two);
    assert.deepEqual(prepared, [two]);
  } finally {
    if (before === undefined) delete process.env.WORKSTATION_DATA;
    else process.env.WORKSTATION_DATA = before;
    await rm(base, { recursive: true, force: true });
  }
});
