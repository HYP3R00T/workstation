import assert from "node:assert/strict";
import { appendFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Workspace } from "@workstation/protocol";
import { test } from "vitest";
import { silentLogger } from "../../base/logging/logger.ts";
import { startCore } from "../../core.ts";
import { allItems, signIn, until } from "../../testing/helpers.ts";
import { scriptedCore } from "../../testing/scripted-core.ts";

// Core looks at the journals more often than every five seconds.
process.env.WORKSTATION_LOOK_MS = "200";
/** Some looks at the journals. */
const LOOKS_MS = 1000;

test("managed merge outcomes recover after restart and are admitted once", async () => {
  const s = await scriptedCore({ adminMode: "full" });
  let core = s.core;
  try {
    const athena = (await s.workspace()).coordinator;
    const ids: string[] = [];
    for (const title of ["Merge one", "Merge two", "Merge three"]) {
      const added = await s.tool(athena, "admin_work", {
        action: "add",
        title,
      });
      const id = /\[work:([^\]]+)\]/.exec(added.text)?.[1];
      assert.ok(id);
      ids.push(id);
    }
    await core.close();
    const journal = join(s.base, "data", "core", "merges.jsonl");
    const first = { work: ids[0], ok: true, step: "swap", detail: "merged" };
    const second = {
      work: ids[1],
      ok: false,
      step: "checks",
      detail: "tests failed",
    };
    const third = JSON.stringify({
      work: ids[2],
      ok: true,
      step: "start",
      detail: "nothing to merge",
    });
    const split = Math.floor(third.length / 2);
    await appendFile(
      journal,
      `${JSON.stringify(first)}\ninvalid json\n${JSON.stringify(second)}\n${JSON.stringify(first)}\n${third.slice(0, split)}`,
    );
    const restart = async () =>
      startCore({
        scripted: true,
        home: join(s.base, "data"),
        port: 0,
        stubTokensPerSecond: 0,
        stubToolLineDelayMs: 0,
        log: silentLogger,
        picker: null,
        opener: null,
      });
    core = await restart();
    let cookie = await signIn(core.url, core.home.token);
    const workspace = async () =>
      (await (
        await fetch(`${core.url}/api/workspace`, { headers: { cookie } })
      ).json()) as Workspace;
    await until(
      async () => {
        const work = (await workspace()).work ?? [];
        return (
          work.find((w) => w.id === ids[0])?.state === "done" &&
          work.find((w) => w.id === ids[1])?.state === "failed"
        );
      },
      15_000,
      "merge ledger recovery",
    );
    assert.equal(
      (await workspace()).work?.find((w) => w.id === ids[0])?.outcome,
      "good",
    );
    assert.equal(
      (await workspace()).work?.find((w) => w.id === ids[1])?.outcome,
      "failed",
    );
    const notes = async () =>
      (await allItems(core.url, cookie, 100, athena)).filter(
        (item) =>
          item.kind === "note" && item.text.startsWith("Managed merge "),
      );
    await until(
      async () => (await notes()).length === 2,
      15_000,
      "merge notifications",
    );
    assert.deepEqual(
      (await notes())
        .map((item) => (item.kind === "note" ? item.text : ""))
        .sort(),
      [
        `Managed merge succeeded [work:${ids[0]}]: swap: merged`,
        `Managed merge failed [work:${ids[1]}]: checks: tests failed`,
      ].sort(),
    );
    assert.equal(
      (await workspace()).work?.find((w) => w.id === ids[2])?.state,
      "queued",
    );
    await appendFile(journal, `${third.slice(split)}\n`);
    await until(
      async () => (await notes()).length === 3,
      12_000,
      "late complete journal record",
    );
    assert.equal(
      (await workspace()).work?.find((w) => w.id === ids[2])?.state,
      "done",
    );
    // Reopening after durable admission and settlement is a new human decision, not a crash to repair.
    const reopened = await fetch(`${core.url}/api/work/${ids[0]}`, {
      method: "PATCH",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ state: "running", result: "Investigating again" }),
    });
    assert.equal(reopened.status, 200);
    await core.close();
    core = await restart();
    cookie = await signIn(core.url, core.home.token);
    await new Promise((resolve) => setTimeout(resolve, LOOKS_MS));
    assert.equal((await notes()).length, 3);
    const row = (await workspace()).work?.find((w) => w.id === ids[0]);
    assert.equal(row?.state, "running");
    assert.equal(row?.result, "Investigating again");
  } finally {
    await core.close();
    await rm(s.base, { recursive: true, force: true });
  }
});

test("a crash after outcome admission but before ledger settlement repairs the row without a duplicate", async () => {
  const s = await scriptedCore({ adminMode: "full" });
  let core = s.core;
  try {
    const athena = (await s.workspace()).coordinator;
    const added = await s.tool(athena, "admin_work", {
      action: "add",
      title: "Crash during merge recovery",
    });
    const id = /\[work:([^\]]+)\]/.exec(added.text)?.[1];
    assert.ok(id);
    const database = core.data.durable;
    await core.close();

    // Save the workspace as it was before recovery. Other Durable documents and the submission are left intact below.
    const before = new DatabaseSync(database);
    const readWorkspace = () =>
      before
        .prepare(
          `SELECT r.content FROM document_revisions r JOIN documents d ON d.id = r.document_id
           WHERE d.kind = 'workstation.workspace' ORDER BY r.seq DESC LIMIT 1`,
        )
        .get() as { content: string } | undefined;
    const original = readWorkspace();
    assert.ok(original);
    const initial = JSON.parse(original.content) as Workspace;
    const initialRow = initial.work?.find((row) => row.id === id);
    assert.equal(initialRow?.state, "queued");
    assert.equal(initialRow?.mergeRecovery, undefined);
    before.close();

    await appendFile(
      join(s.base, "data", "core", "merges.jsonl"),
      `${JSON.stringify({ work: id, ok: true, step: "swap", detail: "merged" })}\n`,
    );
    const restart = async () =>
      startCore({
        scripted: true,
        home: join(s.base, "data"),
        port: 0,
        stubTokensPerSecond: 0,
        stubToolLineDelayMs: 0,
        log: silentLogger,
        picker: null,
        opener: null,
      });
    core = await restart();
    let cookie = await signIn(core.url, core.home.token);
    const workspace = async () =>
      (await (
        await fetch(`${core.url}/api/workspace`, { headers: { cookie } })
      ).json()) as Workspace;
    const notes = async () =>
      (await allItems(core.url, cookie, 100, athena)).filter(
        (item) =>
          item.kind === "note" &&
          item.text.includes(`[work:${id}]`) &&
          item.text.startsWith("Managed merge succeeded"),
      );
    await until(
      async () =>
        (await workspace()).work?.find((row) => row.id === id)?.state ===
          "done" && (await notes()).length === 1,
      15_000,
      "initial durable outcome and settlement",
    );
    await core.close();

    // Restore only the pre-settlement workspace. This produces the durable state of a crash after admission
    // and before the workspace transaction, without timing a kill or deleting the admitted submission.
    const crashed = new DatabaseSync(database);
    try {
      const submission = crashed
        .prepare(
          "SELECT COUNT(*) AS count FROM submissions WHERE request_id = ?",
        )
        .get(`merge-outcome:${id}`) as { count: number };
      assert.equal(submission.count, 1);
      const updated = crashed
        .prepare(`UPDATE document_revisions SET content = ? WHERE document_id =
          (SELECT id FROM documents WHERE kind = 'workstation.workspace')`)
        .run(original.content);
      assert.equal(updated.changes, 1);
    } finally {
      crashed.close();
    }
    core = await restart();
    cookie = await signIn(core.url, core.home.token);
    await until(
      async () =>
        (await workspace()).work?.find((row) => row.id === id)?.state ===
        "done",
      15_000,
      "settlement after admission-only crash",
    );
    assert.equal((await notes()).length, 1);
    const recovered = (await workspace()).work?.find((row) => row.id === id);
    assert.equal(recovered?.mergeRecovery, "outcome");
    assert.equal(recovered?.result, "swap: merged");
    await core.close();
    const verified = new DatabaseSync(database);
    try {
      const submission = verified
        .prepare(
          "SELECT COUNT(*) AS count FROM submissions WHERE request_id = ?",
        )
        .get(`merge-outcome:${id}`) as { count: number };
      assert.equal(submission.count, 1);
    } finally {
      verified.close();
    }
  } finally {
    await core.close();
    await rm(s.base, { recursive: true, force: true });
  }
});
