// An update that was started counts as running from the first, before its own process holds the lock.
import assert from "node:assert/strict";
import type { ChildProcess } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { silentLogger } from "../../base/logging/logger.ts";
import { resolveHome } from "../../base/storage/home.ts";
import { Updates } from "./updates.ts";

const processes = vi.hoisted((): ChildProcess[] => []);

// Never the real update: a program that waits, and never takes the lock.
vi.mock("node:child_process", async (original) => {
  const real = await original<typeof import("node:child_process")>();
  return {
    ...real,
    spawn: () => {
      const waiting = real.spawn(
        process.execPath,
        ["-e", "setInterval(() => {}, 1000)"],
        { stdio: "ignore" },
      );
      processes.push(waiting);
      return waiting;
    },
  };
});
vi.mock("../../base/storage/app.ts", async (original) => ({
  ...(await original<typeof import("../../base/storage/app.ts")>()),
  APP: {},
}));

test("an update runs from its start, before it has the lock, until its process ends", async () => {
  const base = await mkdtemp(join(tmpdir(), "updates-"));
  const home = resolveHome(base);
  const updates = new Updates(home, silentLogger);
  try {
    assert.equal((await updates.state()).running, false);
    await updates.run();
    assert.equal(existsSync(join(home.core, "update.lock")), false);
    assert.equal((await updates.state()).running, true);
    await expect(updates.run()).rejects.toThrow("An update is running.");
    assert.equal(processes.length, 1);

    const [update] = processes;
    assert.ok(update);
    const ended = once(update, "exit");
    update.kill();
    await ended;
    assert.equal((await updates.state()).running, false);
  } finally {
    for (const one of processes) one.kill();
    await rm(base, { recursive: true, force: true });
  }
});
