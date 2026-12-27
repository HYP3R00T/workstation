import assert from "node:assert/strict";
import { beforeEach, test, vi } from "vitest";
import {
  keepListWidth,
  keepShare,
  LIST_WIDTH,
  listWidth,
  SHARES,
  shareOf,
  within,
} from "./shell-layout.ts";

beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => kept.set(key, value),
  });
});

test("the list opens at its own width until its edge is dragged", () => {
  assert.equal(listWidth(), LIST_WIDTH.initial);
  keepListWidth(300.4);
  assert.equal(listWidth(), 300);
});

test("the chat's share is kept apart for a studio and for the right side", () => {
  assert.equal(shareOf("studio"), SHARES.studio.initial);
  keepShare("studio", 41.26);
  assert.equal(shareOf("studio"), 41.3);
  assert.equal(shareOf("right"), SHARES.right.initial);
});

test("a width stays between its limits", () => {
  assert.equal(within(10, LIST_WIDTH), LIST_WIDTH.min);
  assert.equal(within(9000, LIST_WIDTH), LIST_WIDTH.max);
});
