import assert from "node:assert/strict";
import type { WorkInside } from "@workstation/protocol";
import { test } from "vitest";
import { contextOf } from "./context.ts";
import { within } from "./filters.ts";
import { forHow, shareText } from "./words.ts";

const NOW = new Date(2027, 0, 5, 12).getTime();
const inside = (more: Partial<WorkInside> = {}): WorkInside => ({
  ...{ answers: 4, failed: 1, tokens: 8000, ms: 360_000, timed: 3 },
  ...{ conversations: 2, days: 1, projects: 1, first: NOW, last: NOW },
  sections: [],
  ...more,
});
const say = (
  kind: Parameters<typeof contextOf>[0],
  key: string,
  more?: Partial<WorkInside>,
) => contextOf(kind, key, inside(more), NOW, () => "Opus on Claude Code");

test("an opened group says what its numbers do not", () => {
  assert.match(
    say("project", "g", { model: "a/big" }),
    /^2 conversations on 1 day\. Mostly Opus on Claude Code\. Last answer: /,
  );
  assert.equal(
    say("conversation", "1"),
    "6m of work, 2K tokens an answer on average.",
  );
  assert.equal(
    say("model", "a/big"),
    "2K tokens and 2m an answer on average. 1 failed.",
  );
  // No time is said where none was written down.
  assert.equal(
    say("model", "a/big", { timed: 0, ms: 0, failed: 0 }),
    "2K tokens an answer on average. None failed.",
  );
  assert.equal(say("account", "a"), "4 answers in 2 conversations.");
  assert.match(say("account", "a?"), /^From before accounts were written down/);
  assert.match(say("model", ""), /^Small amounts/);
  assert.equal(say("by", "schedule"), "Ran 4 times on 1 day.");
  assert.match(say("by", ""), /^Nobody wrote down/);
});

test("a list inside a group keeps the filters and adds the group", () => {
  assert.equal(
    within("period=week&q=tea&group=model", "model", "a/big"),
    "period=week&q=tea&model=a%2Fbig",
  );
  const day = new Date(2027, 0, 4).getTime();
  const next = new Date(2027, 0, 5).getTime();
  assert.equal(
    within("period=week&group=day", "day", String(day)),
    `period=week&from=${day}&to=${next}`,
  );
  // An hour that was picked stays.
  const hour = `from=${day + 3_600_000}&to=${day + 7_200_000}`;
  assert.equal(within(`${hour}&group=day`, "day", String(day)), hour);
});

test("shares and how long it is on are said short", () => {
  assert.deepEqual(
    [shareText(1, 1000), shareText(0, 0), shareText(1, 3)],
    ["<1%", "0%", "33%"],
  );
  assert.deepEqual(
    [forHow(0), forHow(3 * 3_600_000), forHow(75 * 3_600_000)],
    ["1 minute", "3 hours", "3 days"],
  );
});
