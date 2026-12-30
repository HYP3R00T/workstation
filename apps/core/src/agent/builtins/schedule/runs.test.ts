// Runs left out while the last one still works, and schedules that switch themselves off at their end.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CreateSchedule } from "@workstation/protocol";
import { onTestFinished, test } from "vitest";
import { silentLogger } from "../../../base/logging/logger.ts";
import { until } from "../../../testing/helpers.ts";
import type { Found } from "./found.ts";
import { Scheduler } from "./scheduler.ts";

const T0 = Date.parse("2026-12-14T10:00:00Z");
const HOUR = 3_600_000;
const HOURLY: CreateSchedule = {
  prompt: "look",
  when: { kind: "every", amount: 1, unit: "hours" },
  where: { kind: "fresh" },
};

/** A scheduler whose clock and world the test moves. Nothing waits on the real timer: opened again, it does what is due. */
async function world() {
  const dir = await mkdtemp(join(tmpdir(), "ws-schedule-runs-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "schedules.json");
  let looks = 0;
  const w = {
    path,
    clock: T0,
    sent: [] as string[],
    over: [] as string[],
    /** Conversations whose run still works. */
    working: new Set<number>(),
    /** Conversations that wait for what they handed out. */
    waiting: new Set<number>(),
    there: [] as Found[],
    open: () =>
      Scheduler.open({
        path,
        log: silentLogger,
        now: () => w.clock,
        runner: {
          works: (id) => w.working.has(id),
          waits: (id) => w.waiting.has(id),
          send: async (_id, text) => {
            w.sent.push(text);
            return { queued: false };
          },
          start: async (_section, text) => {
            w.sent.push(text);
            return { conversationId: w.sent.length };
          },
          look: async () => {
            looks++;
            return w.there;
          },
          failing: async () => undefined,
          found: async () => undefined,
          over: async (item) => {
            w.over.push(item.ended ?? "");
          },
        },
      }),
    create: async (input: CreateSchedule) => {
      const scheduler = await w.open();
      const made = await scheduler.create(input);
      await scheduler.close();
      return made;
    },
    /** Moves the clock and does what is due by then. */
    later: async (ms: number) => {
      w.clock += ms;
      const before = looks;
      const scheduler = await w.open();
      await scheduler.start();
      const [item] = scheduler.list();
      if (item?.enabled && item.when.kind === "file")
        await until(() => looks > before || undefined);
      await scheduler.close();
      const [now] = scheduler.list();
      assert.ok(now);
      return now;
    },
  };
  return w;
}

test("a run is left out while the last one works, and noted once", async () => {
  const w = await world();
  await w.create(HOURLY);
  await w.later(HOUR);
  w.working.add(1);
  await w.later(HOUR);
  const item = await w.later(HOUR);
  assert.equal(w.sent.length, 1);
  assert.equal(item.nextAt, T0 + 4 * HOUR);
  assert.deepEqual(
    item.runs?.map(({ at, skipped, times }) => [at, skipped, times]),
    [
      [T0 + 3 * HOUR, "the last run still works", 2],
      [T0 + HOUR, undefined, undefined],
    ],
  );
  w.working.clear();
  await w.later(HOUR);
  assert.equal(w.sent.length, 2);
});

test("by hand it runs all the same", async () => {
  const w = await world();
  const { id } = await w.create(HOURLY);
  w.working.add(1).add(2);
  const scheduler = await w.open();
  await scheduler.runNow(id);
  await scheduler.runNow(id);
  await scheduler.close();
  assert.equal(w.sent.length, 2);
});

test("what is new meanwhile goes into the next run of an event rule", async () => {
  const w = await world();
  await w.create({ ...HOURLY, when: { kind: "file", folder: "/in" } });
  w.there = [{ id: "a", line: "/in/a" }];
  await w.later(30_000);
  w.working.add(1);
  w.there = [{ id: "b", line: "/in/b" }, ...w.there];
  await w.later(30_000);
  w.there = [{ id: "c", line: "/in/c" }, ...w.there];
  const waits = await w.later(30_000);
  assert.equal(w.sent.length, 1);
  assert.equal(waits.runs?.length, 2);
  assert.ok(waits.runs?.[0]?.skipped);
  w.working.clear();
  await w.later(30_000);
  assert.match(w.sent[1] ?? "", /- \/in\/c\n- \/in\/b$/);
});

test("a run that waits for others has not ended, and fails when what follows does", async () => {
  const w = await world();
  await w.create(HOURLY);
  await w.later(HOUR);
  const scheduler = await w.open();
  const run = () => scheduler.list()[0]?.runs?.[0];
  w.waiting.add(1);
  await scheduler.ended(1);
  assert.equal(run()?.endedAt, undefined);
  w.waiting.clear();
  await scheduler.ended(1, "limit reached");
  assert.deepEqual([run()?.status, run()?.error], ["failed", "limit reached"]);
  assert.equal(scheduler.list()[0]?.failures, 1);
  await scheduler.close();
});

test("a rule that starts itself is switched off, also when its runs take longer than a look", async () => {
  const w = await world();
  let item = await w.create({
    ...HOURLY,
    when: { kind: "file", folder: "/in" },
  });
  for (let look = 0; look < 24 && item.enabled; look++) {
    w.there = [{ id: `${look}`, line: `${look}` }, ...w.there];
    if (look % 2 === 1) w.working.add(w.sent.length);
    else w.working.clear();
    item = await w.later(30_000);
  }
  assert.equal(w.sent.length, 10);
  assert.equal(item.enabled, false);
});

test("after its number of runs it switches itself off and says so, and on again it counts anew", async () => {
  const w = await world();
  const { id } = await w.create({
    ...HOURLY,
    ends: { kind: "runs", count: 2 },
  });
  assert.equal((await w.later(HOUR)).ran, 1);
  const off = await w.later(HOUR);
  assert.deepEqual([off.enabled, off.nextAt, off.ran], [false, undefined, 2]);
  assert.deepEqual(w.over, ["It ran 2 times, as planned."]);
  await w.later(HOUR);
  assert.equal(w.sent.length, 2);
  const scheduler = await w.open();
  const on = await scheduler.update(id, { enabled: true });
  assert.deepEqual(
    [on.enabled, on.ended, on.ran],
    [true, undefined, undefined],
  );
  await scheduler.close();
  await w.later(HOUR);
  assert.equal(w.sent.length, 3);
});

test("after its end date it does not run", async () => {
  const w = await world();
  const ends = { kind: "date", at: T0 + 1.5 * HOUR } as const;
  const { id } = await w.create({ ...HOURLY, ends });
  const item = await w.later(HOUR);
  assert.equal(w.sent.length, 1);
  assert.equal(item.enabled, false);
  assert.deepEqual(w.over, ["Its end date has come."]);
  const scheduler = await w.open();
  await assert.rejects(
    scheduler.update(id, { enabled: true }),
    /end before it runs/,
  );
  assert.equal(scheduler.get(id)?.enabled, false);
  await assert.rejects(
    scheduler.create({ ...HOURLY, ends: { kind: "date", at: w.clock + 1 } }),
    /end before it runs/,
  );
  const free = await scheduler.update(id, { enabled: true, ends: null });
  assert.deepEqual([free.enabled, free.ends], [true, undefined]);
  await scheduler.close();
});

test("an event rule whose end came while Core was off looks at nothing any more", async () => {
  const w = await world();
  await w.create({
    ...HOURLY,
    when: { kind: "file", folder: "/in" },
    ends: { kind: "date", at: T0 + HOUR },
  });
  w.there = [{ id: "a", line: "/in/a" }];
  w.clock += 2 * HOUR;
  const scheduler = await w.open();
  await scheduler.start();
  await until(() => w.over.length > 0 || undefined);
  await scheduler.close();
  assert.deepEqual(w.sent, []);
  assert.equal(scheduler.list()[0]?.enabled, false);
});

test("a schedule kept by an earlier version loads and runs", async () => {
  const w = await world();
  const old = {
    ...{ id: "old", prompt: "look", when: HOURLY.when, where: HOURLY.where },
    ...{ missed: "run", enabled: true, createdAt: T0, nextAt: T0 + HOUR },
    runs: [{ at: T0, status: "started" }],
  };
  await writeFile(w.path, JSON.stringify({ schedules: [old] }));
  const item = await w.later(HOUR);
  assert.equal(w.sent.length, 1);
  assert.equal(item.runs?.length, 2);
  assert.equal(JSON.parse(await readFile(w.path, "utf8")).schedules.length, 1);
});
