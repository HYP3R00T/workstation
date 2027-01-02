import assert from "node:assert/strict";
import { test } from "vitest";
import { headOf, shareAt, steadied } from "./glide.ts";

const line = (...shares: number[]) =>
  shares.map((share, index) => ({ at: index * 1000, share }));

test("the curve goes through every reading and never past one", () => {
  const points = line(10, 12, 90, 88, 20, 20, 60);
  for (const { at, share } of points) assert.equal(shareAt(points, at), share);
  for (let at = 0; at < 6000; at += 50) {
    const one = points[Math.floor(at / 1000)]?.share ?? 0;
    const next = points[Math.floor(at / 1000) + 1]?.share ?? 0;
    const share = shareAt(points, at) ?? -1;
    assert.ok(share >= Math.min(one, next) - 1e-9, `${at}: ${share}`);
    assert.ok(share <= Math.max(one, next) + 1e-9, `${at}: ${share}`);
  }
});

test("there is no line where nothing was read", () => {
  const points = [...line(10, 20), { at: 60_000, share: 30 }];
  assert.equal(shareAt(points, -1), undefined);
  assert.equal(shareAt(points, 30_000), undefined, "the computer slept");
  assert.equal(shareAt(points, 60_000), 30);
  assert.equal(shareAt(points, 60_001), undefined);
  assert.equal(shareAt([], 0), undefined);
});

test("the head stays behind what is known, and steps with less motion", () => {
  const points = line(1, 2, 3, 4, 5, 6);
  assert.equal(headOf(points, 5500), 2250);
  assert.equal(headOf(points, 5500, true), 2000);
  assert.equal(headOf(points, 60_000), 5000, "Core does not answer");
  assert.equal(headOf([], 5000), undefined);
});

test("one short peak does not change the level", () => {
  let share = steadied(undefined, 20, 0);
  for (let i = 0; i < 6; i++) share = steadied(share, 100, 1 / 30);
  assert.ok(share < 70);
  for (let i = 0; i < 60; i++) share = steadied(share, 100, 1 / 30);
  assert.ok(share > 92);
});
