// The owner's shells: one runs in the folder asked for, echoes what is typed, keeps its output for a later follower,
// and ends when closed.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { TerminalError, Terminals } from "./terminals.ts";

test("a shell runs in its folder, answers what is typed, and keeps its output", async () => {
  const home = await mkdtemp(join(tmpdir(), "workstation-terminal-test-"));
  const shells = new Terminals({ home, shell: "/bin/sh" });
  try {
    const folder = join(home, "missing");
    const info = await shells.create({ cwd: folder, cols: 80, rows: 24 });
    // A folder that does not exist falls back to home.
    assert.equal(info.cwd, home);
    let seen = "";
    const stop = shells.follow(info.id, (event) => {
      if (event.type === "output") seen += event.data;
    });
    shells.write(info.id, "echo $((40 + 2)); pwd\n");
    const deadline = Date.now() + 10_000;
    while (
      !(seen.includes("42") && seen.includes(home)) &&
      Date.now() < deadline
    )
      await new Promise((resolve) => setTimeout(resolve, 50));
    assert.match(seen, /42/);
    stop();
    shells.resize(info.id, 100, 30);
    let later = "";
    shells.follow(info.id, (event) => {
      if (event.type === "output") later += event.data;
    })();
    assert.match(later, /42/);
    assert.equal(shells.list().length, 1);
    await shells.close(info.id);
    assert.equal(shells.list().length, 0);
    assert.throws(() => shells.write(info.id, "x"), TerminalError);
    // A saved command runs as the first line, and names the tab.
    const ran = await shells.create({
      cols: 80,
      rows: 24,
      run: { command: "echo saved-$((1 + 1))", title: "Check" },
    });
    assert.equal(ran.title, "Check");
    let out = "";
    shells.follow(ran.id, (event) => {
      if (event.type === "output") out += event.data;
    });
    const until = Date.now() + 10_000;
    while (!out.includes("saved-2") && Date.now() < until)
      await new Promise((resolve) => setTimeout(resolve, 50));
    assert.match(out, /saved-2/);
  } finally {
    // Waits for every shell's process to end, so none outlives the test.
    await shells.closeAll();
    await rm(home, { recursive: true, force: true });
  }
});

test("a shell that lives through the hang-up is killed, so closing always ends it", async () => {
  const home = await mkdtemp(join(tmpdir(), "workstation-terminal-test-"));
  const shells = new Terminals({ home, shell: "/bin/sh" });
  try {
    const stubborn = await shells.create({
      cols: 80,
      rows: 24,
      run: { command: "trap '' HUP; echo ready-$((2 + 3))", title: "Stubborn" },
    });
    let out = "";
    let exitCode: number | undefined;
    shells.follow(stubborn.id, (event) => {
      if (event.type === "output") out += event.data;
      else exitCode = event.exitCode;
    });
    const until = Date.now() + 10_000;
    while (!out.includes("ready-5") && Date.now() < until)
      await new Promise((resolve) => setTimeout(resolve, 50));
    assert.match(out, /ready-5/);
    const started = Date.now();
    await shells.close(stubborn.id);
    // Settled because the process ended, after the grace period and well before the test's own limit.
    assert.ok(Date.now() - started < 5_000);
    assert.equal(shells.list().length, 0);
    assert.equal(exitCode, undefined, "listeners were dropped on close");
  } finally {
    await shells.closeAll();
    await rm(home, { recursive: true, force: true });
  }
});
