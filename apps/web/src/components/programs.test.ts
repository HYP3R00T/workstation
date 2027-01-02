// The list of the busiest programs: its order, and what the last line holds.
import { expect, test } from "vitest";
import { listed } from "./programs.ts";

const of = (name: string, cpu: number, memory: number) => ({
  name,
  cpu,
  memory,
});
const programs = {
  top: [of("a", 9, 50), of("b", 1, 90), of("c", 5, 1), of("d", 7, 2)],
  studios: [of("Video", 6, 60)],
  rest: of("Everything else", 2, 100),
};

test("the most of the chosen measure comes first, studios among them, and the rest holds what is left out", () => {
  const cpu = listed(programs, 4, "cpu");
  expect(cpu.list.map(({ name }) => name)).toEqual(["a", "d", "Video", "c"]);
  expect(cpu.rest).toEqual(of("Everything else", 3, 190));
  const memory = listed(programs, 4, "memory");
  expect(memory.list.map(({ name }) => name)).toEqual(["b", "Video", "a", "d"]);
  expect(memory.rest).toEqual(of("Everything else", 7, 101));
});

test("without a measure it is Core's order, the studios last", () => {
  const { list, rest } = listed(programs, 3);
  expect(list.map(({ name }) => name)).toEqual(["a", "b", "c", "Video"]);
  expect(rest).toEqual(of("Everything else", 9, 102));
});

test("by disk, what is not known comes last, and the rest claims nothing", () => {
  const { list, rest } = listed(
    {
      ...programs,
      top: [
        of("a", 9, 50),
        { ...of("b", 1, 90), disk: 0 },
        { ...of("c", 5, 1), disk: 7 },
      ],
    },
    8,
    "disk",
  );
  expect(list.map(({ name }) => name)).toEqual(["c", "b", "a", "Video"]);
  expect(rest.disk).toBeUndefined();
});
