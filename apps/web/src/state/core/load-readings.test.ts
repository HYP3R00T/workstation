import assert from "node:assert/strict";
import { test } from "vitest";
import {
  joined,
  loadReadings,
  readingTime,
  takeLoad,
} from "./load-readings.ts";

const reading = (at: number, cpu = 1) => ({ at, cpu, memory: 2 });
const machine = {
  hostname: "example",
  cores: 8,
  cpu: 7,
  memoryUsed: 2,
  memoryTotal: 4,
};

test("two lists become one, each moment once and no more than five minutes", () => {
  assert.deepEqual(
    joined([reading(1000), reading(2000)], [reading(2000), reading(3000)]).map(
      ({ at }) => at,
    ),
    [1000, 2000, 3000],
  );
  assert.deepEqual(
    joined([reading(1000)], [reading(400_000)]).map(({ at }) => at),
    [400_000],
  );
});

test("readings come with each answer, from an older Core only as often as it looks", () => {
  takeLoad(machine, 10_000);
  takeLoad(machine, 11_000);
  takeLoad(machine, 15_000);
  assert.deepEqual(
    loadReadings().map(({ at }) => at),
    [10_000, 15_000],
  );
  takeLoad({ ...machine, recent: [reading(16_000), reading(17_000)] }, 17_500);
  assert.equal(loadReadings().at(-1)?.at, 17_000);
  assert.equal(readingTime(17_500), 17_500, "the same clock");
  // Core on a computer whose clock is ten seconds behind.
  takeLoad({ ...machine, recent: [reading(18_000)] }, 28_000);
  assert.equal(readingTime(28_000), 18_000);
});
