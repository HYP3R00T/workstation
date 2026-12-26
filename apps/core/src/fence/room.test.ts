import { expect, test, vi } from "vitest";
import { silentLogger } from "../logging/logger.ts";
import { ASK_AGAIN_MS, Room } from "./room.ts";

const GB = 1024 ** 3;

/** A room of 1 GB whose use and clock the test sets. */
async function roomOf(allowed = 1) {
  const room = new Room();
  // No machine folder's group: `open` is what makes one.
  const at = { used: 0, now: 1_000_000, ended: 0 };
  room.measure = () => at.used * GB;
  room.now = () => at.now;
  room.ended = () => at.ended;
  vi.stubEnv("XDG_RUNTIME_DIR", undefined);
  await room.open({
    root: "/nowhere",
    allowed: () => allowed,
    perStudio: () => 512,
    log: silentLogger,
  });
  vi.unstubAllEnvs();
  return { room, at };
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

test("nothing waits without a limit", async () => {
  const { room, at } = await roomOf(0);
  at.used = 100;
  expect(room.admits(at.now)).toBe(true);
  expect(room.state()).toBeUndefined();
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
