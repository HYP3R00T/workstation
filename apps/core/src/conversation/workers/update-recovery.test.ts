// How an update that an agent asked for ended reaches that agent, also when a merge came before it.
import assert from "node:assert/strict";
import { appendFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { WorkItem } from "@workstation/protocol";
import { test } from "vitest";
import { silentLogger } from "../../base/logging/logger.ts";
import { until } from "../../testing/helpers.ts";
import { MergeRecovery } from "./merge-recovery.ts";

const row = (id: string): WorkItem => ({
  ...{ id, title: id, owner: "athena", requestedBy: 1, state: "running" },
  ...{ createdAt: 0, updatedAt: 0 },
});
/** No process has it: past the highest number Linux gives. */
const GONE = 2 ** 22 + 1;

test("an update is told once it ended, with the merge before it, and one that was cut off as unknown", async () => {
  const base = await mkdtemp(join(tmpdir(), "update-recovery-"));
  const paths = {
    merge: join(base, "merges.jsonl"),
    update: join(base, "updates.jsonl"),
  };
  const note = (which: keyof typeof paths, value: object) =>
    appendFile(paths[which], `${JSON.stringify(value)}\n`);
  const work = new Map(
    ["alone", "both", "cut", "going"].map((id) => [id, row(id)]),
  );
  const told: { text: string; updated: boolean }[] = [];
  const open = () =>
    new MergeRecovery(
      paths,
      {
        work: () => [...work.values()],
        stopping: () => false,
        exists: () => true,
        tell: async (_id, _request, text, updated) =>
          void told.push({ text, updated }),
        update: async (id, update) => {
          const next = update(work.get(id) ?? row(id));
          if (next !== undefined) work.set(id, next);
        },
      },
      silentLogger,
    );
  const done = { ok: true, step: "done" };
  const merged = { ...done, detail: "Merged 2.", next: "update" };
  await note("update", { event: "started", work: "alone", pid: GONE });
  await note("update", {
    work: "alone",
    ok: false,
    step: "build",
    detail: "x",
  });
  await note("merge", { event: "started", work: "both", pid: GONE });
  await note("merge", { ...merged, work: "both" });
  await note("update", { event: "started", work: "both", pid: GONE });
  await note("update", { ...done, work: "both", detail: "Updated to abc." });
  // Its programs are gone, and only the merge said how it went.
  await note("merge", { event: "started", work: "cut", pid: GONE });
  await note("merge", { ...merged, work: "cut" });
  // The merge is done, and its program is at the update.
  await note("merge", { event: "started", work: "going", pid: process.pid });
  await note("merge", { ...merged, work: "going" });

  const first = open();
  try {
    first.start();
    await until(async () => told.length === 3);
    await first.stop();
    assert.deepEqual(told, [
      {
        text: "Managed update failed [work:alone]: build: x",
        updated: false,
      },
      {
        text: "Managed update succeeded [work:both]: Merged 2.\ndone: Updated to abc.",
        updated: true,
      },
      { text: told[2]?.text ?? "", updated: false },
    ]);
    assert.match(
      told[2]?.text ?? "",
      /update outcome unknown \[work:cut\].*Before it: Merged 2\./,
    );
    assert.deepEqual(
      [...work.values()].map(({ state }) => state),
      ["failed", "done", "blocked", "running"],
    );
    // The Core after a restart does not tell it again.
    const second = open();
    second.start();
    await second.stop();
    assert.equal(told.length, 3);
  } finally {
    await first.stop();
    await rm(base, { recursive: true, force: true });
  }
});
