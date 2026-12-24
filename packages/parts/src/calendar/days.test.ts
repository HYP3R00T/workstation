import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addDays,
  addMonths,
  daysBetween,
  inRows,
  minutesBetween,
  momentAt,
  read,
  sideBySide,
  weekStart,
  weeksOf,
} from "./days.ts";

test("days are counted over months, years and changes of the clock", () => {
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2028-02-28", 1), "2028-02-29");
  assert.equal(addMonths("2026-01-31", 1), "2026-02-01");
  assert.equal(daysBetween("2026-03-01", "2026-11-30"), 274);
  assert.equal(minutesBetween("2026-12-31T23:30", "2027-01-01T00:15"), 45);
  assert.equal(momentAt("2026-12-23", 24 * 60 + 15), "2026-12-24T00:15");
  assert.equal(momentAt("2026-12-23", -15), "2026-12-22T23:45");
});

test("a month shows whole weeks from the day a week starts on", () => {
  assert.equal(weekStart("2026-12-23", 1), "2026-12-21");
  assert.equal(weekStart("2026-12-20", 1), "2026-12-14");
  assert.equal(weekStart("2026-12-20", 0), "2026-12-20");
  const weeks = weeksOf("2026-12-23", 1);
  assert.equal(weeks[0], "2026-11-30");
  assert.equal(weeks.at(-1), "2026-12-28");
});

test("times are read as the person's own, and nonsense is refused", () => {
  assert.equal(read("2026-12-23"), "2026-12-23");
  assert.equal(read("2026-12-23T09:30:00"), "2026-12-23T09:30");
  assert.match(read("2026-12-23T09:30:00Z"), /^2026-12-2\dT\d\d:\d\d$/);
  assert.throws(() => read("soon"), /no date/);
});

test("things that overlap get places of their own, and those after them start again", () => {
  const span = ([from, to]: number[]) => ({ from: from ?? 0, to: to ?? 0 });
  const at = (list: number[][]) =>
    sideBySide(list, span).map(({ place, among }) => `${place}/${among}`);
  assert.deepEqual(
    at([
      [0, 60],
      [30, 90],
      [60, 120],
      [120, 180],
    ]),
    ["0/2", "1/2", "0/2", "0/1"],
  );
  assert.deepEqual(
    inRows(
      [
        [0, 2],
        [2, 3],
        [3, 3],
      ],
      span,
    ).map(({ row }) => row),
    [0, 1, 0],
  );
});
