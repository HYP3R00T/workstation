// The Activity page's sums: filters, the line, what came before, and days from before answers were written down.
import assert from "node:assert/strict";
import { WorkFilter } from "@workstation/protocol";
import { test } from "vitest";
import { scheduled } from "./work-done.ts";
import { insideOf } from "./work-inside.ts";
import { dayStart, type Piece, pageOf, spentIn } from "./work-sums.ts";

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
  account = "a",
) => ({
  ...{ at, tokens },
  parts: Object.entries(models).map(([model, spent]) => ({
    ...{ model, account, tokens: spent },
  })),
  answer: {
    ...{ conversation: 1, title: "Water", project: "g", projectName: "Garden" },
    ...{ by: "you" as const, failed: false, found: true },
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
    spentIn(
      pieces[0] as Piece,
      filter({ group: "day", key: `${dayStart(NOW)}` }),
    ),
    100,
  );
  assert.equal(spentIn(pieces[1] as Piece, filter({ key: "g" })), undefined);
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
    {
      ...{ at: dayStart(NOW, -3), tokens: 90 },
      parts: [{ model: "a/big", account: "a?", tokens: 90 }],
    },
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

/** Two accounts that took turns in one answer, one alone, and a day from before accounts were known. */
const shared = () => [
  {
    ...done(ago(0), 100),
    parts: [
      { model: "a/big", account: "a", tokens: 60 },
      { model: "a/big", account: "a~2", tokens: 30 },
      { model: "a/big", account: "a?", tokens: 10 },
    ],
  },
  done(
    ago(1),
    50,
    { project: undefined, projectName: undefined },
    undefined,
    "a~2",
  ),
];

test("an account has what was spent on it, as a filter, a group and a layer of the line", () => {
  const all = pageOf(shared(), filter({ group: "account" }), LONG, NOW);
  assert.deepEqual(
    all.groups.map(({ key, tokens, answers }) => [key, tokens, answers]),
    [
      ["a~2", 80, 2],
      ["a", 60, 1],
      ["a?", 10, 1],
    ],
  );
  assert.deepEqual(
    all.layers.map(({ key }) => key),
    ["a~2", "a", "a?"],
  );
  assert.deepEqual(all.line.at(-2)?.parts, [{ key: "a~2", tokens: 50 }]);
  const second = pageOf(shared(), filter({ account: "a~2" }), LONG, NOW);
  assert.deepEqual([second.tokens, second.answers], [80, 2]);
  assert.equal(second.choices.account.length, 3);
  assert.deepEqual(second.choices.model, [{ key: "a/big", tokens: 80 }]);
  const days = pageOf(shared(), filter({ group: "day" }), LONG, NOW);
  assert.deepEqual(days.groups[0]?.projects, [{ key: "g", name: "Garden" }]);
  assert.deepEqual(
    days.layers.map(({ key }) => key),
    ["g", "none"],
  );
});

test("each kind of group opens to its own", () => {
  const answered = [
    ...shared(),
    done(ago(2), 30, { by: "schedule", conversation: 2, title: "Backup" }),
    done(ago(3), 20, { by: "schedule", conversation: 3, failed: true }),
    done(ago(4), 5, { by: "lead", conversation: 4 }),
  ].map((piece, index) => ({
    ...piece,
    ...{ ms: index === 0 ? undefined : 1000, text: `words ${index}` },
    outcome: piece.answer.failed ? ("failed" as const) : ("answered" as const),
    schedule: piece.answer.by === "schedule" ? "nightly" : undefined,
  }));
  const early: Piece = {
    ...{ at: dayStart(NOW, -5), tokens: 7 },
    parts: [{ model: "a/big", account: "a?", tokens: 7 }],
  };
  const open = (group: string, key: string) =>
    insideOf(answered, [early], filter({ group, key }), (id) => id !== 2);
  const project = open("project", "g");
  assert.deepEqual(
    [project.answers, project.conversations, project.days, project.failed],
    [4, 4, 4, 1],
  );
  assert.deepEqual([project.ms, project.timed], [3000, 3]);
  const [talks] = project.sections;
  assert.ok(talks?.kind === "talks");
  assert.deepEqual(
    talks.rows.map(({ conversationId, tokens, open }) => [
      ...[conversationId, tokens, open],
    ]),
    [
      [1, 100, true],
      [2, 30, false],
      [3, 20, true],
      [4, 5, true],
    ],
  );
  const rows = (group: string, key: string) =>
    open(group, key).sections.map(({ kind, rows }) => [
      kind,
      ...rows.map(({ tokens }) => tokens),
    ]);
  assert.deepEqual(rows("model", "a/big"), [
    ["account", 115, 80, 17],
    ["project", 155, 50, 7],
  ]);
  assert.deepEqual(rows("account", "a~2"), [
    ["model", 80],
    ["project", 50, 30],
  ]);
  // Its runs had a conversation each.
  const [runs] = open("by", "schedule").sections;
  assert.ok(runs?.kind === "schedules");
  assert.deepEqual(
    runs.rows.map(({ schedule, answers, failed, text }) => [
      ...[schedule, answers, failed, text],
    ]),
    [["nightly", 2, 1, "words 2"]],
  );
  assert.deepEqual(rows("by", "lead"), [["talks", 5]]);
  assert.deepEqual(rows("conversation", "1"), []);
});

test("older runs are their conversation's one schedule's, and no one else's", () => {
  const run = (conversation: number, schedule?: string, by = "schedule") => ({
    answer: done(0, 1, { conversation, by: by as "schedule" }).answer,
    schedule,
  });
  assert.deepEqual(
    scheduled([
      run(1, "nightly"),
      run(1),
      run(1, undefined, "you"),
      run(2, "a"),
      run(2, "b"),
      run(2),
      run(3),
    ]).map(({ schedule }) => schedule),
    ["nightly", "nightly", undefined, "a", "b", undefined, undefined],
  );
});

test("the accounts come to the total, with a part that is nobody's", () => {
  const piece = done(ago(0), 100);
  piece.parts = [
    { model: "a/big", account: "a", tokens: 90 },
    { model: "", account: "", tokens: 10 },
  ];
  const { choices, tokens } = pageOf([piece], filter(), LONG, NOW);
  assert.equal(tokens, 100);
  assert.deepEqual(choices.account, [
    { key: "a", tokens: 90 },
    { key: "", tokens: 10 },
  ]);
  assert.deepEqual(choices.model, [{ key: "a/big", tokens: 90 }]);
});
