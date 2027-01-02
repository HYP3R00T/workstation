// The Activity page's sums: filters, the line, what came before, and days from before answers were written down.
import assert from "node:assert/strict";
import { WorkFilter } from "@workstation/protocol";
import { test } from "vitest";
import { dayStart, isIn, type Piece, pageOf } from "./work-sums.ts";

const NOW = new Date(2027, 0, 20, 12).getTime();
const HOUR = 60 * 60_000;
const ago = (days: number, hour = 9) => dayStart(NOW, -days) + hour * HOUR;
const filter = (some: Partial<Record<keyof WorkFilter, unknown>> = {}) =>
  WorkFilter.parse(some);

const done = (
  at: number,
  tokens: number,
  more: Partial<NonNullable<Piece["answer"]>> = {},
  models: Record<string, number> = { "a/big": tokens },
): Piece => ({
  ...{ at, tokens, models },
  answer: {
    ...{ conversation: 1, title: "Water", project: "g", projectName: "Garden" },
    ...{ by: "you", failed: false, found: true },
    ...more,
  },
});
const LONG = { tokens: 0, answers: 0 };

test("every filter holds for the total, the line and the groups, and each menu leaves itself out", () => {
  const pieces = [
    done(ago(0), 100),
    done(ago(1), 50, { project: undefined, projectName: undefined }),
    done(
      ago(2),
      30,
      { by: "lead", failed: true },
      { "a/big": 10, "a/small": 20 },
    ),
    done(ago(8), 999),
  ];
  const all = pageOf(pieces, filter(), LONG, NOW);
  assert.deepEqual([all.tokens, all.answers, all.failed], [180, 3, 1]);
  assert.equal(all.line.length, 7);
  assert.deepEqual(
    all.line.map(({ tokens }) => tokens),
    [0, 0, 0, 0, 30, 50, 100],
  );
  assert.deepEqual(
    all.groups.map(({ key, name, tokens }) => [key, name, tokens]),
    [
      ["g", "Garden", 130],
      ["none", undefined, 50],
    ],
  );
  const small = pageOf(
    pieces,
    filter({ model: "a/small", group: "model" }),
    LONG,
    NOW,
  );
  assert.deepEqual([small.tokens, small.answers], [20, 1]);
  assert.deepEqual(
    small.groups.map(({ key, tokens }) => [key, tokens]),
    [["a/small", 20]],
  );
  assert.deepEqual(
    small.choices.model.map(({ key, tokens }) => [key, tokens]),
    [
      ["a/big", 160],
      ["a/small", 20],
    ],
  );
  assert.deepEqual(small.choices.project, [
    { key: "g", name: "Garden", tokens: 20 },
  ]);
  // A day chosen narrows all but the line.
  const day = pageOf(
    pieces,
    filter({ from: dayStart(NOW, -1), to: dayStart(NOW) }),
    LONG,
    NOW,
  );
  assert.equal(day.tokens, 50);
  assert.equal(day.line.at(-1)?.tokens, 100);
  assert.equal(
    isIn(pieces[0] as Piece, filter({ group: "day", key: `${dayStart(NOW)}` })),
    true,
  );
  assert.equal(isIn(pieces[1] as Piece, filter({ key: "g" })), false);
});

test("the time before is compared only where all of it is known, and as far into the day as now", () => {
  const pieces = [
    done(ago(1), 70),
    done(ago(7, 9), 40),
    done(ago(7, 20), 500),
    done(ago(13, 1), 60),
  ];
  const before = (some: object, known = LONG) =>
    pageOf(pieces, filter(some), known, NOW).before;
  assert.equal(before({}), 100);
  assert.equal(before({}, { tokens: ago(13), answers: ago(13) }), undefined);
  assert.equal(before({ failed: "1" }), undefined);
  assert.equal(before({ period: "all" }), undefined);
  assert.equal(before({ period: "today" }), 610 / 7);
  const few = ago(3);
  assert.equal(
    before({ period: "today" }, { tokens: few, answers: few }),
    undefined,
  );
});

test("days from before answers were kept count by day and model alone, and the page says since when", () => {
  const pieces: Piece[] = [
    done(ago(0), 10),
    { at: dayStart(NOW, -3), tokens: 90, models: { "a/big": 90 } },
  ];
  const known = { tokens: dayStart(NOW, -4), answers: ago(2) };
  const all = pageOf(pieces, filter(), known, NOW);
  assert.equal(all.tokens, 100);
  assert.equal(all.answers, 1);
  assert.deepEqual(all.since, known);
  // No line where nothing is known.
  assert.equal(all.line.length, 5);
  assert.equal(all.groups.find(({ earlier }) => earlier)?.tokens, 90);
  assert.equal(pageOf(pieces, filter({ project: "g" }), known, NOW).tokens, 10);
  assert.equal(
    pageOf(pieces, filter({ model: "a/big" }), known, NOW).tokens,
    100,
  );
});

test("today goes by hours up to now, and a long time by whole weeks back from today", () => {
  const today = pageOf(
    [done(ago(0, 9), 5)],
    filter({ period: "today" }),
    LONG,
    NOW,
  );
  assert.equal(today.line.length, 13);
  assert.equal(today.line[9]?.tokens, 5);
  const since = dayStart(NOW, -100);
  const all = pageOf(
    [],
    filter({ period: "all" }),
    { tokens: since, answers: since },
    NOW,
  );
  assert.equal(all.step, "week");
  assert.equal(all.line.length, 15);
  assert.equal(all.line.at(-1)?.at, dayStart(NOW, -6));
  assert.equal(all.line[0]?.at, since);
});
