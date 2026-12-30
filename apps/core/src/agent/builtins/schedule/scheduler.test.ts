import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Provenance } from "@workstation/protocol";
import { afterAll, beforeAll, describe, test } from "vitest";
import { silentLogger } from "../../../base/logging/logger.ts";
import { until } from "../../../testing/helpers.ts";
import { type Found, Offline } from "./found.ts";
import type { ScheduleRunner } from "./runner.ts";
import { Scheduler } from "./scheduler.ts";

type Sent = { to: number | string; text: string };

describe("scheduler", () => {
  let dir: string;
  let clock: number;
  let sent: Sent[];
  let busy: boolean;
  let broken: boolean;
  /** Who each sent prompt was from, in order. */
  let froms: Provenance[] = [];
  /** Settles at the next send. */
  let sending: Promise<void> = Promise.resolve();
  let onSend = (): void => {};
  const runner: ScheduleRunner = {
    send: async (id, text, from) => {
      if (broken) throw new Error("No such conversation.");
      sent.push({ to: id, text });
      froms.push(from);
      onSend();
      return { queued: busy };
    },
    start: async (sectionId, text, _title, from) => {
      if (broken) throw new Error("No such section.");
      sent.push({ to: sectionId ?? "none", text });
      froms.push(from);
      return { conversationId: sent.length };
    },
    look: async () => {
      looks++;
      if (blind !== undefined) throw blind;
      return there;
    },
    failing: async (item) => {
      told.push(item.lastError ?? "");
    },
    found: async () => undefined,
    over: async (item) => {
      told.push(item.ended ?? "");
    },
  };
  let looks = 0;
  /** What a look finds, or why it cannot look. */
  let there: Found[] = [];
  let blind: Error | undefined;
  /** What the owner was told about failing schedules. */
  let told: string[] = [];
  const open = (path = join(dir, "schedules.json")) =>
    Scheduler.open({
      path,
      runner,
      log: silentLogger,
      now: () => clock,
    });
  const T0 = Date.parse("2026-12-14T10:00:00Z");

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "ws-schedule-"));
  });
  afterAll(() => rm(dir, { recursive: true, force: true }));
  const reset = async (name: string) => {
    clock = T0;
    sent = [];
    froms = [];
    busy = false;
    broken = false;
    there = [];
    blind = undefined;
    told = [];
    sending = new Promise((resolve) => {
      onSend = resolve;
    });
    return join(dir, `${name}.json`);
  };

  test("a schedule of a newer version stays in the file", async () => {
    const path = join(dir, "newer.json");
    const newer = { id: "n1", when: { kind: "moonrise" }, of: "later" };
    await writeFile(path, JSON.stringify({ schedules: [newer] }));
    const scheduler = await open(path);
    await scheduler.start();
    assert.deepEqual(scheduler.list(), []);
    const file = JSON.parse(await readFile(path, "utf8"));
    assert.deepEqual(file.schedules, [newer]);
    await scheduler.close();
  });

  test("an every rule fires, repeats and keeps its own place", async () => {
    const path = await reset("every");
    const scheduler = await open(path);
    await scheduler.start();
    const made = await scheduler.create({
      prompt: "$report weekly",
      when: { kind: "every", amount: 10, unit: "minutes" },
      where: { kind: "fresh", sectionId: "s1" },
    });
    assert.equal(made.nextAt, T0 + 600_000);
    assert.equal(made.missed, "run");
    clock = T0 + 600_000;
    // Nothing waits on the real timer in a test: close and reopen starts what is due.
    await scheduler.close();
    const again = await open(path);
    await again.start();
    assert.deepEqual(sent, [{ to: "s1", text: "$report weekly" }]);
    const item = again.list()[0];
    assert.equal(item?.lastStatus, "started");
    assert.equal(item?.nextAt, T0 + 1_200_000);
    await again.close();
  });

  test("one that is due waits while memory is short, and runs once there is room", async () => {
    const path = await reset("memory");
    const scheduler = await open(path);
    await scheduler.start();
    await scheduler.create({
      prompt: "tidy up",
      when: { kind: "every", amount: 10, unit: "minutes" },
      where: { kind: "fresh", sectionId: "s1" },
    });
    await scheduler.close();
    clock = T0 + 600_000;
    let since: number | undefined;
    runner.admits = (at) => {
      since = at;
      return false;
    };
    try {
      const full = await open(path);
      await full.start();
      assert.equal(since, clock);
      assert.deepEqual(sent, []);
      assert.equal(full.list()[0]?.waitsSince, clock);
      await full.close();
    } finally {
      delete runner.admits;
    }
    const again = await open(path);
    await again.start();
    // The timer asks again after two seconds.
    await until(
      () => (again.list()[0]?.waitsSince === undefined ? true : undefined),
      5_000,
      "its next time",
    );
    assert.equal(sent.length, 1);
    assert.equal(again.list()[0]?.nextAt, T0 + 1_200_000);
    await again.close();
  });

  test("missed: run once late by default, skip when asked, a one-off always runs", async () => {
    const path = await reset("missed");
    const scheduler = await open(path);
    await scheduler.start();
    await scheduler.create({
      title: "late",
      prompt: "late one",
      when: { kind: "every", amount: 1, unit: "hours" },
      where: { kind: "conversation", conversationId: 5 },
    });
    await scheduler.create({
      title: "skipped",
      prompt: "skipped one",
      when: { kind: "every", amount: 1, unit: "hours" },
      where: { kind: "conversation", conversationId: 5 },
      missed: "skip",
    });
    await scheduler.create({
      prompt: "once",
      when: { kind: "once", at: T0 + 30 * 60_000 },
      where: { kind: "conversation", conversationId: 6 },
      missed: "skip",
    });
    await scheduler.close();
    // Core was off for five hours.
    clock = T0 + 5 * 3_600_000;
    const again = await open(path);
    await again.start();
    assert.deepEqual(sent.map((item) => item.text).sort(), [
      "late one",
      "once",
    ]);
    const [late, skipped, once] = again.list();
    assert.equal(late?.nextAt, T0 + 6 * 3_600_000);
    assert.equal(skipped?.nextAt, T0 + 6 * 3_600_000);
    assert.equal(skipped?.lastRunAt, undefined);
    assert.equal(once?.done, true);
    assert.equal(once?.nextAt, undefined);
    await again.close();
  });

  test("a busy conversation queues the prompt and says so", async () => {
    const path = await reset("busy");
    busy = true;
    const scheduler = await open(path);
    await scheduler.start();
    await scheduler.create({
      prompt: "ping",
      when: { kind: "once", at: T0 },
      where: { kind: "conversation", conversationId: 9 },
    });
    // A one-off due now fires from the timer: wait for the send itself, then for the run to finish (close waits for a
    // run in progress), however long a loaded machine takes.
    await sending;
    await scheduler.close();
    assert.deepEqual(sent, [{ to: 9, text: "ping" }]);
    assert.equal(scheduler.list()[0]?.lastStatus, "queued");
  });

  /** Reopens at a later time, which does what is due, and closes once it is done. */
  const later = async (path: string, ms: number) => {
    clock += ms;
    const before = looks;
    const scheduler = await open(path);
    await scheduler.start();
    // The timer looks at once; close then waits for what it does.
    if (scheduler.list().some((item) => item.enabled))
      await until(() => (looks > before ? true : undefined));
    await scheduler.close();
    return scheduler;
  };

  test("an event rule runs once for what is new, with it in the prompt", async () => {
    const path = await reset("event");
    there = [{ id: "old.pdf", line: "/in/old.pdf" }];
    const scheduler = await open(path);
    const made = await scheduler.create({
      prompt: "File it",
      when: { kind: "file", folder: "/in" },
      where: { kind: "fresh" },
    });
    // The look has a time, the schedule as others see it has not.
    assert.equal(made.nextAt, undefined);
    assert.equal("seen" in made, false);
    await scheduler.close();
    there = [
      { id: "a.pdf", line: "/in/a.pdf" },
      { id: "half.pdf", line: "/in/half.pdf", unfinished: true },
      ...there,
    ];
    await later(path, 30_000);
    assert.deepEqual(
      sent.map((item) => item.text),
      ["File it\n\nNew files:\n- /in/a.pdf"],
    );
    // The one that was still being written comes with the next look, the others not again.
    there = there.map(({ unfinished: _unfinished, ...item }) => item);
    await later(path, 30_000);
    assert.equal(sent.length, 2);
    assert.match(sent[1]?.text ?? "", /New files:\n- \/in\/half\.pdf$/);
  });

  test("what came while Core was off is skipped when asked", async () => {
    const path = await reset("event-skip");
    const scheduler = await open(path);
    await scheduler.create({
      prompt: "x",
      when: { kind: "file", folder: "/in" },
      where: { kind: "fresh" },
      missed: "skip",
    });
    await scheduler.close();
    there = [{ id: "a", line: "a" }];
    await later(path, 60_000);
    assert.deepEqual(sent, []);
  });

  test("a rule that keeps starting itself is switched off", async () => {
    const path = await reset("storm");
    const scheduler = await open(path);
    await scheduler.create({
      prompt: "x",
      when: { kind: "file", folder: "/in" },
      where: { kind: "fresh" },
    });
    await scheduler.close();
    let last = scheduler;
    for (let run = 0; run < 12; run++) {
      there = [{ id: `${run}`, line: `${run}` }, ...there];
      last = await later(path, 30_000);
    }
    assert.equal(sent.length, 10);
    assert.equal(last.list()[0]?.enabled, false);
    assert.equal(told.length, 1);
  });

  test("two failures in a row tell the owner once, until it worked again", async () => {
    const path = await reset("failing");
    const scheduler = await open(path);
    await scheduler.start();
    const made = await scheduler.create({
      prompt: "x",
      when: { kind: "every", amount: 1, unit: "hours" },
      where: { kind: "fresh" },
    });
    const run = async (error?: string) => {
      await scheduler.runNow(made.id);
      await scheduler.ended(sent.length, error);
    };
    await run("limit reached");
    assert.deepEqual(told, []);
    broken = true;
    await scheduler.runNow(made.id);
    assert.deepEqual(told, ["No such section."]);
    broken = false;
    await run("limit reached");
    assert.equal(told.length, 1);
    assert.equal(scheduler.get(made.id)?.failures, 3);
    assert.equal(scheduler.get(made.id)?.runs?.[0]?.status, "failed");
    await run();
    assert.equal(scheduler.get(made.id)?.failures, undefined);
    await run("again");
    await run("and again");
    assert.deepEqual(told, ["No such section.", "and again"]);
    // The end of a conversation no schedule started is nobody's.
    await scheduler.ended(999, "other");
    assert.equal(told.length, 2);
    await scheduler.close();
  });

  test("a look that fails counts, but not when GitHub is out of reach", async () => {
    const path = await reset("blind");
    blind = new Error("GitHub needs a sign-in: gh auth login.");
    const scheduler = await open(path);
    const input = {
      prompt: "x",
      when: { kind: "github", projectId: "p", event: "issue" },
      where: { kind: "fresh" },
    } as const;
    await assert.rejects(scheduler.create(input), /sign-in/);
    blind = undefined;
    await scheduler.create(input);
    await scheduler.close();
    blind = new Offline("GitHub could not be reached.");
    await later(path, 300_000);
    assert.equal((await open(path)).list()[0]?.lastStatus, undefined);
    blind = new Error("No access.");
    await later(path, 300_000);
    await later(path, 300_000);
    await later(path, 300_000);
    assert.deepEqual(told, ["No access."]);
    blind = undefined;
    const well = await later(path, 300_000);
    assert.equal(well.list()[0]?.lastStatus, undefined);
  });

  test("a failed run is recorded and a repeating schedule goes on", async () => {
    const path = await reset("failed");
    const scheduler = await open(path);
    await scheduler.create({
      prompt: "gone",
      when: { kind: "every", amount: 1, unit: "minutes" },
      where: { kind: "conversation", conversationId: 404 },
    });
    await scheduler.close();
    broken = true;
    clock = T0 + 60_000;
    const again = await open(path);
    await again.start();
    const item = again.list()[0];
    assert.equal(item?.lastStatus, "failed");
    assert.match(item?.lastError ?? "", /No such conversation/);
    assert.equal(item?.nextAt, T0 + 120_000);
    await again.close();
  });

  test("off, on, edit and delete re-plan the next time and survive a restart", async () => {
    const path = await reset("edit");
    const scheduler = await open(path);
    await scheduler.start();
    const made = await scheduler.create({
      prompt: "a",
      when: { kind: "cron", expression: "0 12 * * *", timezone: "UTC" },
      where: { kind: "fresh" },
    });
    assert.equal(made.nextAt, Date.parse("2026-12-14T12:00:00Z"));
    const off = await scheduler.update(made.id, { enabled: false });
    assert.equal(off.nextAt, undefined);
    const on = await scheduler.update(made.id, {
      enabled: true,
      prompt: "b",
      missed: "skip",
    });
    assert.equal(on.nextAt, Date.parse("2026-12-14T12:00:00Z"));
    await scheduler.close();
    const again = await open(path);
    assert.equal(again.list()[0]?.prompt, "b");
    assert.equal(again.list()[0]?.missed, "skip");
    await again.remove(made.id);
    assert.deepEqual(again.list(), []);
    await assert.rejects(again.remove(made.id), /No such schedule/);
    await again.close();
    assert.deepEqual(JSON.parse(await readFile(path, "utf8")), {
      schedules: [],
    });
  });

  test("bad rules are refused and an unreadable record is dropped", async () => {
    const path = await reset("bad");
    await writeFile(path, JSON.stringify({ schedules: [{ nonsense: true }] }));
    const scheduler = await open(path);
    assert.deepEqual(scheduler.list(), []);
    await assert.rejects(
      scheduler.create({
        prompt: "x",
        when: { kind: "cron", expression: "nope" },
        where: { kind: "fresh" },
      }),
      /five fields/,
    );
    await assert.rejects(
      scheduler.create({
        prompt: "x",
        when: { kind: "once", at: T0 - 3_600_000 },
        where: { kind: "fresh" },
      }),
      /passed/,
    );
    await scheduler.close();
  });

  test("a schedule's prompt comes from the schedule, as Core's, never the owner's", async () => {
    const path = await reset("provenance");
    const scheduler = await open(path);
    await scheduler.start();
    const named = await scheduler.create({
      title: "Morning check",
      prompt: "check the build",
      when: { kind: "once", at: T0 },
      where: { kind: "conversation", conversationId: 4 },
    });
    const fresh = await scheduler.create({
      prompt: "start fresh",
      when: { kind: "once", at: T0 },
      where: { kind: "fresh", sectionId: "s1" },
    });
    await scheduler.close();
    const again = await open(path);
    await again.start();
    const byText = new Map(
      sent.map((item, index) => [item.text, froms[index]]),
    );
    assert.deepEqual(byText.get("check the build"), {
      source: { kind: "schedule", id: named.id, name: "Morning check" },
      trust: "system",
      wake: "schedule",
    });
    assert.deepEqual(byText.get("start fresh"), {
      source: { kind: "schedule", id: fresh.id },
      trust: "system",
      wake: "schedule",
    });
    await again.close();
  });

  test("changes and a timer's run that save at once all reach the file", async () => {
    const path = await reset("together");
    const scheduler = await open(path);
    await scheduler.start();
    // Due now, so the timer runs while the creates below are still saving.
    await scheduler.create({
      prompt: "due",
      when: { kind: "once", at: T0 },
      where: { kind: "conversation", conversationId: 1 },
    });
    const made = await Promise.all(
      Array.from({ length: 8 }, (_, index) =>
        scheduler.create({
          prompt: `later ${index}`,
          when: { kind: "every", amount: 1, unit: "hours" },
          where: { kind: "fresh" },
        }),
      ),
    );
    await sending;
    await scheduler.close();
    const saved = JSON.parse(await readFile(path, "utf8")) as {
      schedules: { id: string; done?: boolean }[];
    };
    assert.equal(saved.schedules.length, 9);
    for (const item of made)
      assert.ok(saved.schedules.some((found) => found.id === item.id));
    assert.equal(saved.schedules[0]?.done, true);
  });
});
