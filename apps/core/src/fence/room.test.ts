import { mkdtempSync, readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { tmpdir, totalmem } from "node:os";
import { join } from "node:path";
import { memorySteps } from "@workstation/protocol";
import { expect, test, vi } from "vitest";
import { silentLogger } from "../logging/logger.ts";
import { ASK_AGAIN_MS, Room } from "./room.ts";
import { Shares } from "./shares.ts";

const GB = 1024 ** 3;

/** A room of 1 GB, as 2 GB are with the app's own, whose use and clock the test sets. */
async function roomOf(on = true) {
  const room = new Room();
  const at = { used: 0, project: 0, now: 1_000_000, ended: 0 };
  const limits = { on, memory: 2, threads: 2, studio: 512 };
  room.measure = (group) =>
    (group.startsWith("project:") ? at.project : at.used) * GB;
  room.now = () => at.now;
  room.ended = () => at.ended;
  const file = join(mkdtempSync(join(tmpdir(), "room-")), "limits.json");
  // No systemd: nothing is made on this computer.
  vi.stubEnv("XDG_RUNTIME_DIR", undefined);
  await room.open({
    root: "/nowhere",
    limits: () => limits,
    shares: new Shares(file, (text) => writeFile(file, text)),
    log: silentLogger,
  });
  vi.unstubAllEnvs();
  return { room, at, limits, file };
}

test("new work waits from three quarters of the memory until there is clear room", async () => {
  const { room, at } = await roomOf();
  expect(room.admits(at.now)).toBe(true);
  at.used = 0.76;
  expect(room.admits(at.now)).toBe(false);
  at.used = 0.7;
  expect(room.admits(at.now)).toBe(false);
  at.used = 0.6;
  at.now += ASK_AGAIN_MS * 2;
  expect(room.admits(at.now)).toBe(true);
  await room.close();
});

test("above half of it, work starts one by one", async () => {
  const { room, at } = await roomOf();
  at.used = 0.55;
  expect(room.admits(at.now)).toBe(true);
  expect(room.admits(at.now)).toBe(false);
  at.now += 3_000;
  expect(room.admits(at.now)).toBe(true);
  await room.close();
});

test("work that waited ten minutes starts all the same, one a minute", async () => {
  const { room, at } = await roomOf();
  const since = at.now;
  at.used = 0.9;
  at.now += 10 * 60_000;
  expect(room.admits(since)).toBe(true);
  expect(room.admits(since)).toBe(false);
  at.now += 60_000;
  expect(room.admits(since)).toBe(true);
  await room.close();
});

test("while limits are off nothing waits, and what is used still shows", async () => {
  const { room, at } = await roomOf(false);
  at.used = 100;
  expect(room.admits(at.now)).toBe(true);
  expect(room.state()).toEqual({ used: 100 * GB, short: false });
  expect(room.ofStudio("s")).toEqual({});
  await room.close();
});

test("what nobody uses is closed only while memory is short", async () => {
  const { room, at } = await roomOf();
  const tidy = vi.fn();
  const stop = room.tidies(tidy);
  room.look();
  expect(tidy).not.toHaveBeenCalled();
  at.used = 0.8;
  room.look();
  expect(tidy).toHaveBeenCalledTimes(1);
  stop();
  room.look();
  expect(tidy).toHaveBeenCalledTimes(1);
  await room.close();
});

test("a program that was ended is told of once, by whoever ran it or by Core", async () => {
  const { room, at } = await roomOf();
  const told = vi.fn();
  room.onEnded = told;
  at.ended = 1;
  expect(room.ranOut()).toBe(true);
  expect(room.ranOut()).toBe(false);
  room.look();
  room.look();
  expect(told).not.toHaveBeenCalled();
  at.ended = 2;
  room.look();
  expect(told).not.toHaveBeenCalled();
  room.look();
  room.look();
  expect(told).toHaveBeenCalledTimes(1);
  await room.close();
});

test("the switch and the numbers count at once", async () => {
  const { room, at, limits } = await roomOf(false);
  at.used = 0.9;
  expect(room.admits(at.now)).toBe(true);
  limits.on = true;
  expect(room.admits(at.now)).toBe(false);
  limits.memory = 4;
  // Only where the computer has as much.
  if ((memorySteps(totalmem()).at(-1) ?? 2) >= 4)
    expect(room.admits(at.now + 60_000)).toBe(true);
  await room.close();
});

test("one project or studio has less, never more than all together", async () => {
  const { room, at, limits, file } = await roomOf();
  await room.change("project", "p", { memory: 512, threads: 1 }, "agent");
  expect(room.ofProject("p")).toEqual({ memory: 0.5 * GB, threads: 1 });
  expect(room.ofProject("other")).toEqual({});
  await expect(
    room.change("project", "p", { memory: 1025 }, "agent"),
  ).rejects.toThrow("1024 MB together");
  await expect(
    room.change("studio", "s", { threads: 4 }, "agent"),
  ).rejects.toThrow("2 threads together");
  expect(room.ofStudio("s")).toEqual({ memory: 0.5 * GB, threads: 2 });
  // New work of a full project waits, and of another does not.
  at.project = 0.4;
  expect(room.admits(at.now, "p")).toBe(false);
  expect(room.admits(at.now)).toBe(true);
  expect(room.own("project", "p")?.by).toBe("agent");
  await room.change("project", "p", { memory: null }, "owner");
  expect(room.own("project", "p")).toEqual({ threads: 1, by: "owner" });
  await room.change("project", "p", { threads: null }, "owner");
  expect(room.own("project", "p")).toBeUndefined();
  expect(JSON.parse(readFileSync(file, "utf8")).projects).toEqual({});
  limits.on = false;
  expect(room.ofProject("p")).toEqual({});
  await room.close();
});
