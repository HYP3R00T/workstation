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
      3000,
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

test("restart recovers a legacy standalone answer without overwriting a deliberate reopening", async () => {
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
    let cookie = await signIn(core.url, core.home.token);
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
    const update = await fetch(`${core.url}/api/work/${id}`, {
      method: "PATCH",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        state: "running",
        result: "Reopened deliberately",
      }),
    });
    assert.equal(update.status, 200);
    await core.close();
    core = await restart();
    cookie = await signIn(core.url, core.home.token);
    await new Promise((resolve) => setTimeout(resolve, 100));
    const reopened = (await workspace()).work.find((item) => item.id === id);
    assert.equal(reopened?.state, "running");
    assert.equal(reopened?.result, "Reopened deliberately");
  } finally {
    await core.close();
    const { rm } = await import("node:fs/promises");
    await rm(s.base, { recursive: true, force: true });
  }
});

for (const point of ["before submission", "after submission"] as const) {
  test(`standalone creation replays after interruption ${point}`, async () => {
    const { startCore } = await import("../core.ts");
    const { silentLogger } = await import("../logging/logger.ts");
    const { join } = await import("node:path");
    const { mkdtemp, rm } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const { spawn } = await import("node:child_process");
    const { fileURLToPath } = await import("node:url");
    const { signIn, allItems } = await import("../testing/helpers.ts");
    const base = await mkdtemp(join(tmpdir(), "ws-standalone-crash-"));
    let core: Awaited<ReturnType<typeof startCore>> | undefined;
    try {
      const script = `
      import { startCore } from "./apps/core/src/core.ts";
      import { silentLogger } from "./apps/core/src/logging/logger.ts";
      import { signIn } from "./apps/core/src/testing/helpers.ts";
      import { ConversationHost } from "./apps/core/src/conversation/host.ts";
      import { randomUUID } from "node:crypto";
      import { writeSync } from "node:fs";
      const core = await startCore({ scripted: true, home: process.argv[1], port: 0, stubTokensPerSecond: 0, stubToolLineDelayMs: 0, log: silentLogger, picker: null, opener: null });
      const cookie = await signIn(core.url, core.home.token);
      const request = (path, method = "GET", body) => fetch(core.url + path, { method, headers: { cookie, origin: core.url, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      const prefs = await (await request("/api/preferences")).json();
      await request("/api/preferences", "PATCH", { revision: prefs.revision, set: { "coordinator.adminMode": "full" } });
      const workspace = await (await request("/api/workspace")).json();
      if (process.argv[2] === "before submission") {
        const send = ConversationHost.prototype.send;
        ConversationHost.prototype.send = async function (id, message, from) {
          if (from.wake === "delegation") {
            writeSync(1, "CRASH:" + id + ":" + workspace.coordinator + "\\n");
            process.exit(42);
          }
          return await send.call(this, id, message, from);
        };
      } else {
        const original = ConversationHost.prototype.createConversation;
        ConversationHost.prototype.createConversation = async function (...args) {
          const conversation = await original.apply(this, args);
          writeSync(1, "CRASH:" + conversation.id + ":" + workspace.coordinator + "\\n");
          process.exit(42);
        };
      }
      await request("/api/conversations/" + workspace.coordinator + "/messages", "POST", { clientId: randomUUID(), text: 'admin admin_delegate {"title":"Crash replay","prompt":"short: replay original"}' });
      await new Promise(() => {});
    `;
      const child = spawn(
        process.execPath,
        ["--input-type=module", "-e", script, join(base, "data"), point],
        {
          cwd: fileURLToPath(new URL("../../../../", import.meta.url)),
          timeout: 15000,
        },
      );
      let output = "";
      child.stdout.on("data", (chunk: Buffer) => {
        output += chunk.toString();
      });
      child.stderr.on("data", (chunk: Buffer) => {
        output += chunk.toString();
      });
      const code = await new Promise<number | null>((resolve) =>
        child.on("close", resolve),
      );
      assert.equal(code, 42, output);
      const match = /CRASH:(\d+):(\d+)/.exec(output);
      assert.ok(match, output);
      const originalId = Number(match[1]);
      const athena = Number(match[2]);
      core = await startCore({
        scripted: true,
        home: join(base, "data"),
        port: 0,
        stubTokensPerSecond: 0,
        stubToolLineDelayMs: 0,
        log: silentLogger,
        picker: null,
        opener: null,
      });
      const cookie = await signIn(core.url, core.home.token);
      const coreUrl = core.url;
      const result = await until(
        async () =>
          (await allItems(coreUrl, cookie, 100, athena)).find(
            (item) =>
              item.kind === "toolResult" && item.name === "admin_delegate",
          ),
        10000,
        "replayed delegation",
      );
      assert.equal(result.kind, "toolResult");
      assert.match(
        result.output.text,
        new RegExp(`\\[conversation:${originalId}\\]`),
      );
      const workspace = (await (
        await fetch(`${core.url}/api/workspace`, { headers: { cookie } })
      ).json()) as {
        conversations: Array<{ id: number; title: string }>;
        work: Array<{ conversationId?: number }>;
      };
      assert.equal(
        workspace.conversations.filter((c) => c.title === "Crash replay")
          .length,
        1,
      );
      const rows = workspace.work.filter(
        (w) => w.conversationId === originalId,
      );
      assert.equal(rows.length, 1);
      const handoff = (rows[0] as { handoffs?: string[] }).handoffs?.[0];
      assert.ok(handoff);
      const database = core.data.durable;
      await core.close();
      const { DatabaseSync } = await import("node:sqlite");
      const db = new DatabaseSync(database, { readOnly: true });
      try {
        const count = db
          .prepare(
            "SELECT COUNT(*) AS count FROM submissions WHERE request_id = ?",
          )
          .get(handoff) as { count: number };
        assert.equal(count.count, 1);
      } finally {
        db.close();
      }
    } finally {
      await core?.close();
      await rm(base, { recursive: true, force: true });
    }
  });
}

test("an edited active standalone row still settles its original answer after restart", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const { join } = await import("node:path");
  const { rm } = await import("node:fs/promises");
  const { startCore } = await import("../core.ts");
  const { silentLogger } = await import("../logging/logger.ts");
  const { signIn } = await import("../testing/helpers.ts");
  const s = await scriptedCore({ adminMode: "full" });
  let core = s.core;
  try {
    const result = await s.tool(
      (await s.workspace()).coordinator,
      "admin_delegate",
      { title: "Reopened", prompt: "short: original answer" },
    );
    const id = /\[work:([^\]]+)\]/.exec(result.text)?.[1];
    assert.ok(id);
    await until(
      async () =>
        (await s.workspace()).work?.find(
          (row) => row.id === id && row.state === "done",
        ),
      10000,
      "initial settlement",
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
      row.updatedAt = Number(row.createdAt) + 1;
      delete row.outcome;
      delete row.result;
      db.prepare(
        `UPDATE document_revisions SET content = ? WHERE document_id = (SELECT id FROM documents WHERE kind = 'workstation.workspace')`,
      ).run(JSON.stringify(workspace));
    } finally {
      db.close();
    }
    core = await startCore({
      scripted: true,
      home: join(s.base, "data"),
      port: 0,
      stubTokensPerSecond: 0,
      stubToolLineDelayMs: 0,
      log: silentLogger,
      picker: null,
      opener: null,
    });
    const cookie = await signIn(core.url, core.home.token);
    await new Promise((resolve) => setTimeout(resolve, 600));
    const workspace = (await (
      await fetch(`${core.url}/api/workspace`, { headers: { cookie } })
    ).json()) as {
      work: Array<{ id: string; state: string; result?: string }>;
    };
    const row = workspace.work.find((item) => item.id === id);
    assert.equal(row?.state, "done");
    assert.match(row?.result ?? "", /original answer/);
  } finally {
    await core.close();
    await rm(s.base, { recursive: true, force: true });
  }
});

test("standalone worker does not grade unsupported commit claims as good", async () => {
  const s = await scriptedCore({ adminMode: "full" });
  try {
    const result = await s.tool(
      (await s.workspace()).coordinator,
      "admin_delegate",
      { prompt: "short: committed it" },
    );
    const id = /\[work:([^\]]+)\]/.exec(result.text)?.[1];
    assert.ok(id);
    const row = await until(
      async () =>
        (await s.workspace()).work?.find(
          (item) => item.id === id && item.state === "done",
        ),
      10000,
      "standalone claim settlement",
    );
    assert.equal(row.outcome, "failed");
  } finally {
    await s.close();
  }
});

test("editing an active standalone row before its answer does not strand it", async () => {
  const s = await scriptedCore({ adminMode: "full", stubTokensPerSecond: 4 });
  try {
    const result = await s.tool(
      (await s.workspace()).coordinator,
      "admin_delegate",
      {
        title: "Slow worker",
        prompt: "short: a sufficiently long standalone answer to allow editing",
      },
    );
    const id = /\[work:([^\]]+)\]/.exec(result.text)?.[1];
    assert.ok(id);
    const before = (await s.workspace()).work?.find((row) => row.id === id);
    assert.equal(before?.state, "running");
    const edited = await s.request("PATCH", `/api/work/${id}`, {
      title: "Edited during work",
    });
    assert.equal(edited.status, 200);
    const row = await until(
      async () =>
        (await s.workspace()).work?.find(
          (item) => item.id === id && item.state === "done",
        ),
      30000,
      "edited standalone settlement",
    );
    assert.equal(row.title, "Edited during work");
    assert.match(row.result ?? "", /sufficiently long standalone answer/);
  } finally {
    await s.close();
  }
});
