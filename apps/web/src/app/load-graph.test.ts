import assert from "node:assert/strict";
import { test } from "node:test";
import { linePath, nearest } from "./load-graph.ts";

const now = 1_000_000;
const sample = (ago: number, cpu: number) => ({
  at: now - ago,
  cpu,
  memory: 0,
});

test("samples are placed by their time on a fixed scale", () => {
  const list = [sample(300_000, 0), sample(290_000, 100), sample(280_000, 50)];
  assert.equal(
    linePath(list, (item) => item.cpu, 100, now, 300, 40),
    "M0.0 40.0L10.0 0.0L20.0 20.0",
  );
});

test("the line breaks where the machine slept", () => {
  const list = [sample(200_000, 10), sample(5000, 10), sample(0, 10)];
  const path = linePath(list, (item) => item.cpu, 100, now, 300, 40);
  assert.equal(path.match(/M/g)?.length, 2);
});

test("the crosshair takes the nearest sample", () => {
  const list = [sample(300_000, 1), sample(150_000, 2), sample(0, 3)];
  assert.equal(nearest(list, 0.55, now)?.cpu, 2);
  assert.equal(nearest(list, 1, now)?.cpu, 3);
  assert.equal(nearest([], 1, now), undefined);
});
