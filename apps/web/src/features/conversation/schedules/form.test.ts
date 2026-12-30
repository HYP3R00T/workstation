import assert from "node:assert/strict";
import type { CreateSchedule, Schedule } from "@workstation/protocol";
import { test } from "vitest";
import {
  emptyForm,
  endsText,
  formOf,
  friendlyTime,
  missedText,
  nextText,
  requestOf,
  runText,
  whenText,
} from "./form.ts";

const NOW = Date.parse("2026-12-14T10:00:00");

test("an empty form needs a prompt", () => {
  assert.deepEqual(requestOf(emptyForm(NOW, "UTC")), {
    error: "Write the prompt.",
  });
});

test("a repeating form becomes a request, fresh by default", () => {
  const form = { ...emptyForm(NOW, "UTC"), prompt: " $report " };
  assert.deepEqual(requestOf(form), {
    prompt: "$report",
    when: { kind: "every", amount: 1, unit: "hours" },
    where: { kind: "fresh" },
    missed: "run",
    ends: null,
    quiet: false,
  });
});

test("an end goes into the form and back, and a one-off has none", () => {
  const form = { ...emptyForm(NOW, "UTC"), prompt: "x" };
  const ends = (change: Partial<typeof form>) => {
    const made = requestOf({ ...form, ...change });
    return "error" in made ? made.error : made.ends;
  };
  const day = ends({ ends: "date", until: "2026-12-31" });
  assert.deepEqual(day, {
    kind: "date",
    at: new Date("2026-12-31T23:59:59.999").getTime(),
  });
  assert.deepEqual(ends({ ends: "runs", count: "5" }), {
    kind: "runs",
    count: 5,
  });
  assert.equal(ends({ ends: "runs", count: "0", kind: "once" }), null);
  assert.match(String(ends({ ends: "runs", count: "0" })), /at least 1/);
  assert.match(String(ends({ ends: "date", until: "" })), /last day/);
  const kept: Schedule = {
    ...{ id: "a", prompt: "x", missed: "run", enabled: true, createdAt: NOW },
    when: { kind: "every", amount: 1, unit: "hours" },
    where: { kind: "fresh" },
    ends: day as Schedule["ends"],
  };
  assert.equal(formOf(kept, "UTC").until, "2026-12-31");
  assert.equal(
    endsText({ ...kept, ends: { kind: "runs", count: 5 }, ran: 2 }),
    "2 of 5 runs",
  );
  assert.equal(nextText({ ...kept, enabled: false, ended: "x" }, NOW), "Ended");
});

test("a run left out says why, and how often in a row", () => {
  const run = { at: NOW, status: "queued", skipped: "it works" } as const;
  assert.equal(runText(run), "Skipped: it works");
  assert.equal(runText({ ...run, times: 3 }), "Skipped 3 times: it works");
  assert.equal(
    runText({ at: NOW, status: "started", nothing: true }),
    "nothing new",
  );
  assert.equal(
    runText({ at: NOW, status: "queued", manual: true }),
    "run by hand · waited for the conversation",
  );
});

test("a one-off and a cron form, into a section and into a conversation", () => {
  const once = requestOf({
    ...emptyForm(NOW, "UTC"),
    prompt: "x",
    kind: "once",
    at: "2026-12-15T09:00",
    target: "conversation",
    conversationId: "7",
  });
  assert.ok(!("error" in once));
  assert.equal(
    once.when.kind === "once" && once.when.at,
    Date.parse("2026-12-15T09:00"),
  );
  assert.deepEqual(once.where, { kind: "conversation", conversationId: 7 });
  const cron = requestOf({
    ...emptyForm(NOW, "Europe/Berlin"),
    prompt: "x",
    kind: "cron",
    sectionId: "s1",
    missed: "skip",
  });
  assert.ok(!("error" in cron));
  assert.deepEqual(cron.when, {
    kind: "cron",
    expression: "0 9 * * 1-5",
    timezone: "Europe/Berlin",
  });
  assert.deepEqual(cron.where, { kind: "fresh", sectionId: "s1" });
  assert.equal(cron.missed, "skip");
});

test("an event form, there and back, and how a list shows it", () => {
  const form = {
    ...emptyForm(NOW, "UTC"),
    prompt: "x",
    kind: "file",
    folder: "/home/me/In/",
    match: "*.pdf",
  } as const;
  const made = requestOf(form);
  assert.ok(!("error" in made));
  assert.deepEqual(made.when, {
    kind: "file",
    folder: "/home/me/In/",
    match: "*.pdf",
  });
  const { ends: _ends, ...rest } = made;
  const schedule: Schedule = {
    ...rest,
    id: "a",
    missed: "run",
    enabled: true,
    createdAt: NOW,
  };
  assert.equal(formOf(schedule, "UTC").match, "*.pdf");
  assert.equal(whenText(schedule.when), "New *.pdf in In");
  assert.equal(nextText(schedule, NOW), "Watching");
  assert.deepEqual(requestOf({ ...form, kind: "github" }), {
    error: "Choose a project.",
  });
});

test("a schedule on new mail goes into the form and back", () => {
  const form = { ...emptyForm(NOW, "UTC"), prompt: "x", kind: "mail" as const };
  const of = (search: string) =>
    (requestOf({ ...form, search }) as CreateSchedule).when;
  assert.deepEqual(of(" "), { kind: "mail" });
  assert.deepEqual(of(" from:bank "), { kind: "mail", match: "from:bank" });
  assert.equal(whenText(of("from:bank")), "New mail, from:bank");
});

test("a form says what is wrong", () => {
  const base = { ...emptyForm(NOW, "UTC"), prompt: "x" };
  assert.match(
    String((requestOf({ ...base, amount: "0" }) as { error: string }).error),
    /whole number/,
  );
  assert.match(
    String(
      (requestOf({ ...base, kind: "once", at: "" }) as { error: string }).error,
    ),
    /date/,
  );
  assert.match(
    String(
      (requestOf({ ...base, target: "conversation" }) as { error: string })
        .error,
    ),
    /conversation/,
  );
});

test("a schedule opens back into the same form", () => {
  const schedule: Schedule = {
    id: "a",
    prompt: "p",
    when: { kind: "cron", expression: "0 8 * * *", timezone: "UTC" },
    where: { kind: "conversation", conversationId: 3 },
    missed: "skip",
    enabled: true,
    createdAt: NOW,
  };
  const form = formOf(schedule, "Europe/Berlin");
  assert.equal(form.kind, "cron");
  assert.equal(form.timezone, "UTC");
  assert.equal(form.conversationId, "3");
  assert.deepEqual(requestOf(form), {
    prompt: "p",
    when: schedule.when,
    where: schedule.where,
    missed: "skip",
    ends: null,
    quiet: false,
  });
});

test("rows say when, and what is next", () => {
  assert.equal(
    whenText({ kind: "every", amount: 2, unit: "hours" }),
    "Every 2 hours",
  );
  assert.equal(
    whenText({ kind: "every", amount: 1, unit: "minutes" }),
    "Every minute",
  );
  const base: Schedule = {
    id: "a",
    prompt: "p",
    when: { kind: "every", amount: 1, unit: "hours" },
    where: { kind: "fresh" },
    missed: "run",
    enabled: false,
    createdAt: NOW,
  };
  assert.equal(nextText(base, NOW), "Off");
  assert.equal(nextText({ ...base, enabled: true, done: true }, NOW), "Done");
  assert.equal(whenText({ kind: "once", at: 1 }), "Once");
  assert.equal(missedText(base), "Runs once if missed");
  assert.equal(missedText({ ...base, missed: "skip" }), "Skipped if missed");
  assert.equal(
    missedText({ ...base, when: { kind: "once", at: 1 } }),
    undefined,
  );
});

test("times read the way a person says them", () => {
  assert.equal(friendlyTime(NOW + 20_000, NOW), "in under a minute");
  assert.equal(friendlyTime(NOW + 3 * 60_000, NOW), "in 3 min");
  assert.equal(friendlyTime(NOW - 5 * 60_000, NOW), "5 min ago");
  assert.match(friendlyTime(NOW + 3 * 3_600_000, NOW), /^Today /);
  assert.match(friendlyTime(NOW + 24 * 3_600_000, NOW), /^Tomorrow /);
  assert.match(friendlyTime(NOW - 24 * 3_600_000, NOW), /^Yesterday /);
  assert.match(friendlyTime(NOW + 3 * 86_400_000, NOW), /^[A-Z][a-z]{2} /);
});
