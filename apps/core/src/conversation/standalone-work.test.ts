import assert from "node:assert/strict";
import { test } from "node:test";
import { until } from "../testing/helpers.ts";
import { scriptedCore } from "../testing/scripted-core.ts";

test("standalone delegation settles its own completed answer even when it finishes quickly", async () => {
  const s = await scriptedCore({ adminMode: "full" });
  try {
    const athena = (await s.workspace()).coordinator;
    const result = await s.tool(athena, "admin_delegate", {
      title: "Standalone",
      prompt: "short: standalone result",
    });
    const id = /\[work:([^\]]+)\]/.exec(result.text)?.[1];
    assert.ok(id);
    const row = await until(
      async () => {
        const row = (await s.workspace()).work?.find((item) => item.id === id);
        return row?.state === "done" ? row : undefined;
      },
      10000,
      "standalone completion",
    );
    assert.equal(row.outcome, "ok");
    assert.match(row.result ?? "", /standalone result/);
  } finally {
    await s.close();
  }
});

test("standalone delegation records a failed submission", async () => {
  const s = await scriptedCore({ adminMode: "full" });
  try {
    const athena = (await s.workspace()).coordinator;
    const result = await s.tool(athena, "admin_delegate", {
      title: "Standalone failure",
      prompt: "fail with an error",
    });
    const id = /\[work:([^\]]+)\]/.exec(result.text)?.[1];
    assert.ok(id);
    const row = await until(
      async () => {
        const row = (await s.workspace()).work?.find((item) => item.id === id);
        return row?.state === "failed" ? row : undefined;
      },
      20000,
      "standalone failure",
    );
    assert.equal(row.outcome, "failed");
    assert.match(row.result ?? "", /error|stopped/i);
  } finally {
    await s.close();
  }
});

test("restart settles a legacy standalone answer from its original submission", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const { join } = await import("node:path");
  const { startCore } = await import("../core.ts");
  const { silentLogger } = await import("../logging/logger.ts");
  const { signIn } = await import("../testing/helpers.ts");
  const s = await scriptedCore({ adminMode: "full" });
  let core = s.core;
  try {
    const athena = (await s.workspace()).coordinator;
    const result = await s.tool(athena, "admin_delegate", {
      title: "Recovery",
      prompt: "short: original standalone answer",
    });
    const id = /\[work:([^\]]+)\]/.exec(result.text)?.[1];
    assert.ok(id);
    const conversationId = Number(
      /\[conversation:(\d+)\]/.exec(result.text)?.[1],
    );
    assert.ok(conversationId);
    const { allItems } = await import("../testing/helpers.ts");
    const initialCookie = await signIn(core.url, core.home.token);
    await until(
      async () =>
        (await allItems(core.url, initialCookie, 100, conversationId)).find(
          (item) =>
            item.kind === "assistant" &&
            JSON.stringify(item).includes("original standalone answer"),
        ),
      10000,
      "standalone answer in conversation",
    );
    const database = core.data.durable;
    await core.close();
    const db = new DatabaseSync(database);
    try {
      const stored = db
        .prepare(
          `SELECT r.content FROM document_revisions r JOIN documents d ON d.id = r.document_id WHERE d.kind = 'workstation.workspace' ORDER BY r.seq DESC LIMIT 1`,
        )
        .get() as { content: string };
      const workspace = JSON.parse(stored.content) as {
        work: Array<Record<string, unknown>>;
      };
      const row = workspace.work.find((item) => item.id === id);
      assert.ok(row);
      row.state = "running";
      row.updatedAt = row.createdAt; // the original row has not been manually changed
      delete row.outcome;
      delete row.result;
      delete row.handoffs; // historical standalone rows had only the client ID in the input entry
      db.prepare(
        `UPDATE document_revisions SET content = ? WHERE document_id = (SELECT id FROM documents WHERE kind = 'workstation.workspace')`,
      ).run(JSON.stringify(workspace));
    } finally {
      db.close();
    }
    const restart = () =>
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
    const cookie = await signIn(core.url, core.home.token);
    const workspace = async () =>
      (await (
        await fetch(`${core.url}/api/workspace`, { headers: { cookie } })
      ).json()) as {
        work: Array<{ id: string; state: string; result?: string }>;
      };
    const recovered = await until(
      async () => {
        const row = (await workspace()).work.find((item) => item.id === id);
        return row?.state === "done" ? row : undefined;
      },
      10000,
      "legacy standalone recovery",
    );
    assert.match(recovered.result ?? "", /original standalone answer/);
  } finally {
    await core.close();
    const { rm } = await import("node:fs/promises");
    await rm(s.base, { recursive: true, force: true });
  }
});
