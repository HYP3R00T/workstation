import assert from "node:assert/strict";
import { test } from "vitest";
import {
  againstAverage,
  averageBefore,
  limitText,
  planNewsText,
  usedText,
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

test("a window says what is used, and nothing when the provider has not said", () => {
  assert.match(
    usedText({ hours: 5, usedPercent: 62.2, resetsAt: at }, now) ?? "",
    /^62% used, resets 0?8:40/,
  );
  assert.equal(usedText({ hours: 5, usedPercent: 101 }, now), "100% used");
  assert.equal(usedText({ hours: 5, tokens: 900 }, now), undefined);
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

test("news of a nearly full account says what is used and who answers next", () => {
  const news = {
    ...{ id: "1", account: "Client A", out: false, others: 1 },
    ...{ hours: 5, usedPercent: 91.4 },
  };
  assert.deepEqual(planNewsText({ ...news, next: "Client B" }, now), {
    title: "Client A: 91% of its 5 hours used",
    text: "Client B answers from the next message on.",
  });
  // A conversation with the account by choice has not moved, also at the limit.
  for (const out of [false, true])
    assert.equal(
      planNewsText({ ...news, out, next: "Client B", chosen: true }, now).text,
      "Client B answers from the next message on, except where you chose Client A.",
    );
  assert.equal(planNewsText(news, now).text, "It stays in use.");
  assert.equal(
    planNewsText({ ...news, others: 0 }, now).text,
    "Agents stop at the limit.",
  );
  assert.deepEqual(planNewsText({ ...news, out: true, next: "B" }, now), {
    title: "Client A reached its limit",
    text: "Retry the stopped answer: B goes on with it.",
  });
});
