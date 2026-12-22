import assert from "node:assert/strict";
import { appendFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import type { Workspace } from "@workstation/protocol";
import { startCore } from "../core.ts";
import { silentLogger } from "../logging/logger.ts";
import { allItems, signIn, until } from "../testing/helpers.ts";
import { scriptedCore } from "../testing/scripted-core.ts";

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
    await new Promise((resolve) => setTimeout(resolve, 5500));
    assert.equal((await notes()).length, 3);
    const row = (await workspace()).work?.find((w) => w.id === ids[0]);
    assert.equal(row?.state, "running");
    assert.equal(row?.result, "Investigating again");
  } finally {
    await core.close();
    await rm(s.base, { recursive: true, force: true });
  }
});
