import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CronError,
  checkWhen,
  describeWhen,
  nextCron,
  nextDue,
  parseCron,
} from "./next.ts";

const at = (iso: string) => new Date(iso).getTime();

test("every rule counts from the anchor", () => {
  const anchor = at("2026-01-01T00:00:00Z");
  const when = { kind: "every", amount: 30, unit: "minutes" } as const;
  assert.equal(nextDue(when, anchor, anchor), anchor + 30 * 60_000);
  assert.equal(
    nextDue(when, anchor + 31 * 60_000, anchor),
    anchor + 60 * 60_000,
  );
  const hours = { kind: "every", amount: 2, unit: "hours" } as const;
  assert.equal(nextDue(hours, anchor + 1, anchor), anchor + 2 * 3_600_000);
});

test("a one-off is due at its time, even when that is past", () => {
  const when = { kind: "once", at: 1000 } as const;
  assert.equal(nextDue(when, 5000, 0), 1000);
});

test("cron: weekdays at nine in a zone", () => {
  const cron = parseCron("0 9 * * 1-5");
  // Friday 2026-12-11 10:00 Berlin: the next is Monday 2026-12-14 09:00 Berlin (08:00 UTC).
  const next = nextCron(cron, at("2026-12-11T09:00:00Z"), "Europe/Berlin");
  assert.equal(next, at("2026-12-14T08:00:00Z"));
});

test("cron: steps, lists and the day-of-month-or-day-of-week rule", () => {
  assert.equal(
    nextCron(parseCron("*/15 * * * *"), at("2026-12-14T10:07:00Z"), "UTC"),
    at("2026-12-14T10:15:00Z"),
  );
  // 13th or Fridays: 2026-12-11 is a Friday, so from the 10th it comes first.
  assert.equal(
    nextCron(parseCron("0 0 13 * 5"), at("2026-12-10T00:00:00Z"), "UTC"),
    at("2026-12-11T00:00:00Z"),
  );
  // Sunday as 7.
  assert.equal(
    nextCron(parseCron("0 0 * * 7"), at("2026-12-14T00:00:00Z"), "UTC"),
    at("2026-12-20T00:00:00Z"),
  );
});

test("cron: a yearly date is found", () => {
  assert.equal(
    nextCron(parseCron("30 6 25 12 *"), at("2026-12-26T00:00:00Z"), "UTC"),
    at("2027-12-25T06:30:00Z"),
  );
});

test("bad cron and bad zones are refused with a reason", () => {
  assert.throws(() => parseCron("* * *"), CronError);
  assert.throws(() => parseCron("61 * * * *"), /minute field/);
  assert.throws(() => parseCron("a * * * *"), CronError);
  assert.throws(
    () =>
      checkWhen(
        { kind: "cron", expression: "0 9 * * *", timezone: "Nope/Zone" },
        0,
      ),
    /time zone/,
  );
  assert.throws(
    () => checkWhen({ kind: "once", at: 1_000_000 }, 99_000_000),
    /passed/,
  );
});

test("a rule is described in words", () => {
  assert.equal(
    describeWhen({ kind: "every", amount: 1, unit: "hours" }),
    "every hour",
  );
  assert.equal(
    describeWhen({ kind: "every", amount: 15, unit: "minutes" }),
    "every 15 minutes",
  );
});

test("a schedule in the first hour after midnight still runs the day after the clocks go forward", () => {
  // New York loses an hour on Sunday 14 March 2027.
  const monday = Date.parse("2027-03-15T04:30:00Z");
  for (const from of ["2027-03-14T05:30:00Z", "2027-03-09T12:00:00Z"])
    assert.equal(
      nextCron(parseCron("30 0 * * 1"), Date.parse(from), "America/New_York"),
      monday,
    );
});
