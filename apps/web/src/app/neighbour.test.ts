import assert from "node:assert/strict";
import { test } from "node:test";
import { neighbour } from "./neighbour.ts";

const all = [
  { id: 1, updatedAt: 10 },
  { id: 2, updatedAt: 30 },
  { id: 3, updatedAt: 20 },
  { id: 4, updatedAt: 40, archived: true as const },
];

test("goes from the latest to the oldest and round again", () => {
  assert.equal(neighbour(all, 2, 1), 3);
  assert.equal(neighbour(all, 3, 1), 1);
  assert.equal(neighbour(all, 1, 1), 2);
  assert.equal(neighbour(all, 2, -1), 1);
});

test("starts at the latest, and stays where there is nowhere to go", () => {
  assert.equal(neighbour(all, undefined, 1), 2);
  assert.equal(neighbour(all, 4, -1), 2);
  assert.equal(neighbour([], undefined, 1), undefined);
  assert.equal(neighbour(all.slice(0, 1), 1, 1), undefined);
});
