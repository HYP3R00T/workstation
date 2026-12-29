import { expect, test } from "vitest";
import {
  memorySteps,
  ownMemorySteps,
  threadSteps,
  usualMemory,
  usualThreads,
} from "./limit-steps.ts";

const GB = 1024 ** 3;

test("the steps follow the computer and leave some of it", () => {
  // What a computer of 16 and one of 8 GB say they have.
  expect(memorySteps(15.35 * GB)).toEqual([2, 4, 6, 8, 10, 12, 14]);
  expect(memorySteps(7.6 * GB)).toEqual([2, 4, 6]);
  expect(memorySteps(3.7 * GB)).toEqual([2]);
  expect(threadSteps(12)).toEqual([2, 4, 6, 8, 10]);
  expect(threadSteps(2)).toEqual([2]);
});

test("the usual is a quarter of the memory and half of the threads", () => {
  expect([3.7, 7.6, 15.35, 31, 62].map((gb) => usualMemory(gb * GB))).toEqual([
    2, 4, 4, 8, 16,
  ]);
  expect([2, 4, 8, 12, 16].map(usualThreads)).toEqual([2, 2, 4, 6, 8]);
});

test("a project's or studio's own ends at what all have", () => {
  expect(ownMemorySteps(3072)).toEqual([256, 512, 768, 1024, 1536, 2048, 3072]);
});
