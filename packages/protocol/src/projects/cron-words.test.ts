import assert from "node:assert/strict";
import { test } from "vitest";
import { cronWords } from "./cron-words.ts";

test("the common rules are said in words, and any other is left as it is", () => {
  for (const [rule, words] of [
    ["0 8,17 * * *", "every day at 08:00 and 17:00"],
    ["30 9 * * 1-5", "on weekdays at 09:30"],
    ["0 9 * * 1", "Mondays at 09:00"],
    ["0 18 * * 0,6", "Saturdays and Sundays at 18:00"],
    ["0 7 1 * *", "every month on day 1 at 07:00"],
    ["0 7 * * 0-7", "every day at 07:00"],
    ["*/5 * * * *", undefined],
    ["0 9 * 3 *", undefined],
    ["0 9 1 * 1", undefined],
    ["0 99 * * *", undefined],
  ] as const)
    assert.equal(cronWords(rule), words, rule);
});
