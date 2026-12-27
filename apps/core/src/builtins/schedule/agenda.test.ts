import assert from "node:assert/strict";
import type { Schedule } from "@workstation/protocol";
import { test } from "vitest";
import { agendaOf } from "./agenda.ts";

const HOUR = 3_600_000;
const now = new Date(2026, 5, 10, 12).getTime();
const at = (day: number, hour: number) =>
  new Date(2026, 5, day, hour).getTime();
const schedule = (over: Partial<Schedule>): Schedule => ({
  id: "a",
  title: "Water the garden",
  prompt: "Water",
  when: { kind: "cron", expression: "0 8 * * *" },
  where: { kind: "fresh" },
  missed: "run",
  enabled: true,
  createdAt: at(1, 0),
  nextAt: at(11, 8),
  ...over,
});
const agenda = (
  schedules: Schedule[],
  dates: Parameters<typeof agendaOf>[0]["dates"] = [],
) =>
  agendaOf({ schedules, projectOf: () => "garden", dates, now, days: 7 }).map(
    ({ at, state, title }) => [new Date(at).getDate(), state, title],
  );

test("what repeats is named once a day, with today's run as done", () => {
  const days = agenda([
    schedule({ runs: [{ at: at(10, 8), status: "started" }] }),
  ]).map(([day, state]) => [day, state]);
  assert.deepEqual(days[0], [10, "done"]);
  assert.deepEqual(
    days.slice(1).map(([day]) => day),
    [11, 12, 13, 14, 15, 16],
  );
  const often = schedule({
    when: { kind: "every", amount: 10, unit: "minutes" },
    nextAt: now + HOUR / 6,
  });
  assert.equal(agenda([often]).length, 7);
});

test("one that runs once is there once, and none that is off or waits for an event", () => {
  const once = schedule({
    when: { kind: "once", at: at(12, 9) },
    nextAt: at(12, 9),
  });
  assert.equal(agenda([once]).length, 1);
  assert.equal(agenda([schedule({ enabled: false })]).length, 0);
  assert.equal(
    agenda([schedule({ when: { kind: "file", folder: "/a" } })]).length,
    0,
  );
});

test("a run that failed today and a studio's urgent date ask for attention", () => {
  const failed = schedule({
    enabled: false,
    runs: [{ at: at(10, 8), status: "failed" }],
  });
  assert.deepEqual(
    agenda(
      [failed],
      [
        { studio: "s", title: "It closes", at: at(11, 15), attention: true },
        {
          studio: "s",
          title: "Sent",
          at: at(10, 15),
          done: true,
          allDay: true,
        },
        { studio: "s", title: "Long ago", at: 0 },
      ],
    ),
    [
      [10, "done", "Sent"],
      [10, "attention", "Water the garden"],
      [11, "attention", "It closes"],
    ],
  );
});
