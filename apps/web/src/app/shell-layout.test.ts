import { beforeEach, expect, test, vi } from "vitest";
import {
  adoptListWidth,
  keepListWidth,
  LIST_WIDTH,
  listWidth,
} from "./shell-layout.ts";

beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => kept.set(key, value),
  });
});

test("a list nobody sized opens at the default width", () => {
  for (const size of [
    { inPixels: 0, asPercentage: 0 },
    { inPixels: 318, asPercentage: 18 },
    { inPixels: 200, asPercentage: 14.4 },
  ]) {
    adoptListWidth(size);
    expect(listWidth()).toBe(LIST_WIDTH.initial);
  }
});

test("a width from before is kept, and only looked at once", () => {
  adoptListWidth({ inPixels: 330, asPercentage: 24 });
  expect(listWidth()).toBe(330);
  adoptListWidth({ inPixels: 250, asPercentage: 20 });
  expect(listWidth()).toBe(330);
});

test("a dragged width is kept until the edge goes back to the default", () => {
  keepListWidth(241.6);
  expect(listWidth()).toBe(242);
  keepListWidth(LIST_WIDTH.initial);
  expect(listWidth()).toBe(LIST_WIDTH.initial);
});
