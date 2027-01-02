import assert from "node:assert/strict";
import type { MachineDetail, MachineLoad } from "@workstation/protocol";
import { test } from "vitest";
import { scriptedCore } from "../../testing/scripted-core.ts";
import { cpuBetween, LoadHistory } from "./load.ts";
import { busiest, parseStat, programName, type Reading } from "./programs.ts";

test("CPU use is the busy share of the time between two looks", () => {
  assert.equal(
    cpuBetween({ total: 1000, idle: 900 }, { total: 2000, idle: 1150 }),
    75,
  );
  assert.equal(
    cpuBetween({ total: 1000, idle: 900 }, { total: 1000, idle: 900 }),
    undefined,
  );
});

test("the history follows a load that starts and ends, and keeps five minutes", () => {
  const times = { total: 0, idle: 0 };
  const load = new LoadHistory(
    () => ({ ...times }),
    () => 5,
  );
  const step = (busy: number) => {
    times.total += 100;
    times.idle += 100 - busy;
  };
  step(75);
  assert.equal(load.cpu(), 75, "before the first look");
  load.look(1000);
  step(2);
  load.look(2000);
  assert.equal(load.cpu(), 2, "at once when the load has ended");
  assert.deepEqual(load.history(2000), [
    { at: 1000, cpu: 75, memory: 5 },
    { at: 2000, cpu: 2, memory: 5 },
  ]);
  assert.deepEqual(load.recent(2000), load.history(2000));
  for (let at = 3000; at <= 400_000; at += 1000) {
    step(10);
    load.look(at);
  }
  const all = load.history(400_000);
  assert.equal(all.length, 300);
  assert.deepEqual(load.recent(400_000), all.slice(-30), "the newest ones");
  assert.equal(load.history(900_000).length, 0, "nothing old after a sleep");
  assert.equal(load.recent(900_000).length, 0);
});

test("a program is named by its file, never by its arguments", () => {
  assert.equal(programName("/opt/brave-bin/brave", "brave"), "Brave");
  assert.equal(programName("/usr/bin/python3.13", "python"), "Python");
  assert.equal(programName("/x/versions/2.1.3", "claude"), "Claude Code");
  assert.equal(programName("/usr/bin/foo (deleted)", "foo"), "foo");
  assert.equal(programName(undefined, "sshd"), "sshd");
});

test("a process name may hold brackets and spaces", () => {
  const rest = "S 7 1 1 0 -1 0 0 0 0 0 30 12 0 0 20 0 1 0 777 0";
  assert.deepEqual(parseStat(`42 (a) b (c) ${rest}`), {
    comm: "a) b (c",
    parent: 7,
    ticks: 42,
    started: "777",
  });
});

test("the busiest programs come first, and the rest adds up to the machine", () => {
  const reading = (
    at: number,
    total: number,
    idle: number,
    list: [number, string, number, number][],
  ): Reading => ({
    at,
    cpu: { total, idle },
    processes: list.map(([pid, name, ticks, memory]) => ({
      pid,
      name,
      ticks,
      memory,
    })),
  });
  // One second on four CPUs: 4000 ms, half of it busy.
  const before = reading(0, 0, 0, [
    [1, "a", 10, 10],
    [2, "a", 0, 10],
    [3, "b", 5, 30],
    [4, "c", 0, 1],
    [5, "d", 0, 2],
  ]);
  const after = reading(1000, 4000, 2000, [
    [1, "a", 50, 10],
    [2, "a", 40, 10],
    [3, "b", 5, 30],
    [4, "c", 0, 1],
    [5, "d", 0, 2],
    [6, "e", 900, 1],
  ]);
  const { top, rest } = busiest(before, after, 60, 100);
  assert.deepEqual(top, [
    { name: "a", cpu: 20, memory: 20 },
    { name: "b", cpu: 0, memory: 30 },
    { name: "d", cpu: 0, memory: 2 },
    { name: "c", cpu: 0, memory: 1 },
    { name: "e", cpu: 0, memory: 1 },
  ]);
  assert.deepEqual(rest, { name: "Everything else", cpu: 30, memory: 6 });
});

test("the machine answers with its load, and in detail without command lines", async () => {
  const s = await scriptedCore();
  try {
    const now = await s.request<MachineLoad>("GET", "/api/machine");
    assert.ok(Array.isArray(now.body.recent));
    assert.ok(now.body.cpu >= 0 && now.body.cpu <= 100);
    assert.ok(now.body.memoryUsed < now.body.memoryTotal);
    const { body } = await s.request<MachineDetail>(
      "GET",
      "/api/machine/detail",
    );
    assert.ok(Array.isArray(body.history));
    if (process.platform !== "linux") return;
    // A busy machine has more of them than an idle one.
    assert.ok(body.programs !== undefined && body.programs.top.length > 0);
    for (const item of [...body.programs.top, body.programs.rest])
      assert.deepEqual(
        Object.keys(item)
          .filter((key) => key !== "disk")
          .sort(),
        ["cpu", "memory", "name"],
      );
  } finally {
    await s.close();
  }
});
