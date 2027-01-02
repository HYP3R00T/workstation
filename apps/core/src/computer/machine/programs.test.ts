import assert from "node:assert/strict";
import { test } from "vitest";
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
    ["a", "b", "c", "ffmpeg"],
  );
  assert.deepEqual(said?.studios, [{ name: "Video", cpu: 20, memory: 30 }]);
  assert.equal(said?.rest.memory, 30);
});

test("the busiest of each measure are all there, whatever they are of the other", () => {
  const all = (ticks: number) => [
    ...Array.from({ length: 12 }, (_, at) => ({
      ...program(100 + at, `cpu${at}`, ticks * (at + 1)),
      memory: 1,
    })),
    ...Array.from({ length: 12 }, (_, at) => ({
      ...program(200 + at, `memory${at}`, 0),
      memory: 100 + at,
    })),
  ];
  const { top, rest } = busiest(
    reading(0, 0, all(0)),
    reading(10_000, 0, all(1)),
    2_000,
    1_000_000,
  );
  const names = top.map(({ name }) => name);
  for (let at = 4; at < 12; at++)
    assert.ok(names.includes(`cpu${at}`) && names.includes(`memory${at}`));
  const sum = top.reduce((memory, item) => memory + item.memory, 0);
  assert.equal(rest.memory, 2_000 - sum);
});
