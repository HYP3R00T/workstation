import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { ConversationInfo, Project } from "@workstation/protocol";
import { test } from "vitest";
import { silentLogger } from "../../base/logging/logger.ts";
import { startCore } from "../../core.ts";
import { allItems, signIn, until } from "../../testing/helpers.ts";
import { scriptedCore } from "../../testing/scripted-core.ts";

test("a storage failure at coordinator settlement rolls back the update and retry admits both", async () => {
  const s = await scriptedCore({ adminMode: "full" });
  let db: DatabaseSync | undefined;
  let core = s.core;
  try {
    await mkdir(join(s.base, "project"));
    const project = (
      await s.request<Project>("POST", "/api/projects", {
        name: "Atomic",
        folders: [join(s.base, "project")],
      })
    ).body;
    const lead = (
      await s.request<ConversationInfo>(
        "POST",
        `/api/projects/${project.id}/coordinator`,
        {},
      )
    ).body;
    const athena = (await s.workspace()).coordinator;
    const delegated = await s.tool(athena, "admin_delegate", {
      project: project.id,
      prompt: "Check atomic delivery",
    });
    const handoff = /Handoff ID: ([0-9a-f-]+)/.exec(delegated.text)?.[1];
    assert.ok(handoff);
    const row = (await s.workspace()).work?.find((item) =>
      item.handoffs?.includes(handoff),
    );
    assert.ok(row);
    let cookie = await signIn(core.url, core.home.token);
    const count = async () =>
      (await allItems(core.url, cookie, 100, athena)).filter(
        (item) =>
          // The report itself: a turn that ended before it leaves its own "went idle" update.
          item.kind === "note" &&
          item.projectUpdate?.handoff === handoff &&
          item.projectUpdate.outcome === "done",
      ).length;
    db = new DatabaseSync(s.core.data.durable);
    db.exec(
      `CREATE TRIGGER fail_report BEFORE INSERT ON document_revisions WHEN NEW.content LIKE '%atomic-rollback-marker%' BEGIN SELECT RAISE(ABORT, 'injected failure'); END`,
    );
    const report = {
      handoff,
      task: "Atomic test",
      summary: "atomic-rollback-marker",
      outcome: "done",
    };
    await assert.rejects(
      s.tool(lead.id, "admin_organize", { action: "update", report }),
    );
    const submission = db
      .prepare("SELECT count(*) AS n FROM submissions WHERE request_id = ?")
      .get(`project-update:${lead.id}:done:${handoff}`) as { n: number };
    assert.equal(submission.n, 0);
    db.exec("DROP TRIGGER fail_report");
    db.close();
    db = undefined;
    await core.close();
    core = await startCore({
      scripted: true,
      home: join(s.base, "data"),
      port: 0,
      stubTokensPerSecond: 0,
      stubToolLineDelayMs: 0,
      log: silentLogger,
      picker: null,
      opener: null,
      resume: false,
    });
    cookie = await signIn(core.url, core.home.token);
    assert.equal(await count(), 0);
    const workspace = async () =>
      (await (
        await fetch(`${core.url}/api/workspace`, { headers: { cookie } })
      ).json()) as import("@workstation/protocol").Workspace;
    const before = (await workspace()).work?.find((item) => item.id === row.id);
    assert.ok(before);
    assert.notEqual(before.state, "done");
    const response = await fetch(
      `${core.url}/api/conversations/${lead.id}/messages`,
      {
        method: "POST",
        headers: {
          cookie,
          origin: core.url,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          clientId: randomUUID(),
          text: `admin admin_organize ${JSON.stringify({ action: "update", report })}`,
        }),
      },
    );
    assert.equal(response.status, 200);
    await until(async () => (await count()) === 1, 15_000, "report admission");
    assert.equal(
      (await workspace()).work?.find((item) => item.id === row.id)?.state,
      "done",
    );
  } finally {
    try {
      db?.exec("DROP TRIGGER IF EXISTS fail_report");
    } finally {
      db?.close();
    }
    await core.close();
    await rm(s.base, { recursive: true, force: true });
  }
});
