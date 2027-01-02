import assert from "node:assert/strict";
import { test } from "vitest";
import {
  busiest,
  type Process,
  parseDisks,
  parseIo,
  underStudios,
} from "./programs.ts";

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

test("a disk is counted once, without its partitions or what is laid over it", () => {
  const text = [
    " 259 0 nvme0n1 10 0 100 5 20 0 200 5 0 0 0",
    " 259 1 nvme0n1p1 10 0 100 5 20 0 200 5 0 0 0",
    " 253 0 dm-0 10 0 100 5 20 0 200 5 0 0 0",
    "   8 0 sda 1 0 2 5 1 0 4 5 0 0 0",
  ].join("\n");
  assert.deepEqual(parseDisks(text, new Set(["nvme0n1", "sda"])), {
    read: 102 * 512,
    write: 204 * 512,
  });
});

test("what a process wrote is without what it took back", () => {
  assert.equal(
    parseIo(
      "rchar: 900\nwchar: 900\nread_bytes: 100\nwrite_bytes: 50\ncancelled_write_bytes: 20\n",
    ),
    130,
  );
});

test("disk use is by the second, and unknown where no process of a program can be read", () => {
  const all = (disk: number) => [
    { ...program(1, "mine", 0), disk },
    program(2, "mine", 0),
    program(3, "theirs", 0),
  ];
  const { top, rest, disk } = busiest(
    { ...reading(0, 0, all(1_000)), disks: { read: 0, write: 0 } },
    { ...reading(2_000, 0, all(5_000)), disks: { read: 6_000, write: 2_000 } },
    100,
    1_000,
  );
  const of = (name: string) => top.find((item) => item.name === name);
  assert.equal(of("mine")?.disk, 2_000);
  assert.ok(of("theirs") !== undefined);
  assert.equal(of("theirs")?.disk, undefined);
  assert.ok(!("disk" in rest));
  assert.deepEqual(disk, { read: 3_000, write: 1_000 });
});
