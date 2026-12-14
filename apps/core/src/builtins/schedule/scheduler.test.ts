import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { silentLogger } from "../../logging/logger.ts";
import { type ScheduleRunner, Scheduler } from "./scheduler.ts";

type Sent = { to: number | string; text: string };

describe("scheduler", () => {
  let dir: string;
  let clock: number;
  let sent: Sent[];
  let busy: boolean;
  let broken: boolean;
  const runner: ScheduleRunner = {
    send: async (id, text) => {
      if (broken) throw new Error("No such conversation.");
      sent.push({ to: id, text });
      return { queued: busy };
    },
    start: async (sectionId, text) => {
      sent.push({ to: sectionId ?? "none", text });
    },
  };
  const open = (path = join(dir, "schedules.json")) =>
    Scheduler.open({
      path,
      runner,
      log: silentLogger,
      now: () => clock,
    });
  const T0 = Date.parse("2026-12-14T10:00:00Z");

  before(async () => {
    dir = await mkdtemp(join(tmpdir(), "ws-schedule-"));
  });
  after(() => rm(dir, { recursive: true, force: true }));
  const reset = async (name: string) => {
    clock = T0;
    sent = [];
    busy = false;
    broken = false;
    return join(dir, `${name}.json`);
  };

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
    // A one-off due now fires from the timer; wait for it.
    for (let i = 0; i < 50 && sent.length === 0; i++)
      await new Promise((resolve) => setTimeout(resolve, 10));
    assert.deepEqual(sent, [{ to: 9, text: "ping" }]);
    assert.equal(scheduler.list()[0]?.lastStatus, "queued");
    await scheduler.close();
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
});
