import assert from "node:assert/strict";
import { test } from "node:test";
import {
  againstAverage,
  averageBefore,
  leftText,
  limitText,
} from "./usage-text.ts";

const day = (date: string, tokens?: number) => ({
  date,
  ...(tokens === undefined ? {} : { tokens }),
});
const now = new Date("2026-12-22T18:00:00").getTime();
const at = new Date("2026-12-22T20:40:00").getTime();

test("the average leaves out today and the days nobody counted", () => {
  const days = [
    day("a"),
    day("b", 10),
    day("c", 0),
    day("d", 20),
    day("e", 90),
  ];
  assert.equal(averageBefore(days), 10);
  assert.equal(averageBefore([day("a"), day("b", 90)]), undefined);
  assert.equal(averageBefore([]), undefined);
  assert.equal(againstAverage(34, 10), "3.4x your average day");
  assert.equal(againstAverage(256, 10), "26x your average day");
});

test("a window says what is left, and nothing when the provider has not said", () => {
  assert.match(
    leftText({ hours: 5, usedPercent: 62.2, resetsAt: at }, now) ?? "",
    /^38% left, resets 0?8:40/,
  );
  assert.equal(leftText({ hours: 5, usedPercent: 101 }, now), "0% left");
  assert.equal(leftText({ hours: 5, tokens: 900 }, now), undefined);
});

test("a limit that was reached says until when, or when Core tries again", () => {
  const item = { provider: "a", name: "A", windows: [] };
  assert.equal(limitText(item, now), undefined);
  assert.match(
    limitText({ ...item, out: { until: at, known: true } }, now) ?? "",
    /^At its limit until 0?8:40/,
  );
  assert.match(
    limitText({ ...item, out: { until: at, known: false } }, now) ?? "",
    /^At its limit, next try 0?8:40/,
  );
});
