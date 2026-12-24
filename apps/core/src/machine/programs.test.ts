import assert from "node:assert/strict";
import { test } from "node:test";
import { busiest, type Process, underStudios } from "./programs.ts";

const program = (pid: number, name: string, ticks: number, parent = 1) => ({
  pid,
  parent,
  name,
  ticks,
  memory: 10,
});
const reading = (total: number, idle: number, processes: Process[]) => ({
  at: total,
  cpu: { total, idle },
  processes,
});

test("a studio is named with every program it started, beside the busiest others", () => {
  const all = (ticks: number) =>
    underStudios(
      [
        program(10, "bwrap", 0),
        program(11, "Node.js", ticks, 10),
        program(12, "ffmpeg", ticks, 11),
        program(20, "ffmpeg", ticks),
        ...["a", "b", "c"].map((name, at) => program(30 + at, name, ticks * 3)),
      ],
      new Map([[10, "Video"]]),
    );
  const said = busiest(
    reading(0, 0, all(0)),
    reading(1_000, 0, all(10)),
    100,
    1_000,
  );
  assert.deepEqual(
    said?.top.map(({ name }) => name),
    ["a", "b", "c"],
  );
  assert.deepEqual(said?.studios, [{ name: "Video", cpu: 20, memory: 30 }]);
  assert.equal(said?.rest.memory, 40);
});
