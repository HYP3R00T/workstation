// Grading a worker's report against its tool calls, and the one retry a failed grade earns.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import type { ConversationInfo } from "@workstation/protocol";
import { until } from "../testing/helpers.ts";
import { scriptedCore } from "../testing/scripted-core.ts";
import { gradeReport, retryMessage, type ToolRun } from "./grade.ts";

const bash = (command: string, output = "", isError = false): ToolRun => ({
  name: "bash",
  command,
  output,
  isError,
});

test("claims need evidence in the tool output, and changes want a check", () => {
  assert.deepEqual(gradeReport("Looked around, nothing to change.", []), {
    failures: [],
    unchecked: false,
  });
  // Claimed and done.
  assert.deepEqual(
    gradeReport("Committed it and pushed. Tests pass.", [
      bash("pnpm test", "ℹ pass 12\nℹ fail 0"),
      bash('git commit -m "fix"', "[dev 1234567] fix"),
      bash("git push", "To origin\n   a..b  dev -> dev"),
    ]),
    { failures: [], unchecked: false },
  );
  // Claimed and not done: no commit, the push was rejected, the tests failed.
  const grade = gradeReport("Committed it and pushed. All tests pass.", [
    bash("git push", "! [rejected] dev -> dev (fetch first)"),
    bash("node --test", "✖ adds numbers\nℹ fail 1"),
  ]);
  assert.equal(grade.failures.length, 3);
  assert.match(retryMessage(grade), /no git commit succeeded/);
  assert.match(retryMessage(grade), /no git push succeeded/);
  assert.match(retryMessage(grade), /no test run in the tool output passed/);
  // Files changed with no check is not a failure, only unchecked.
  assert.deepEqual(
    gradeReport("Fixed the typo.", [
      { name: "edit", command: "{}", output: "ok", isError: false },
    ]),
    { failures: [], unchecked: true },
  );
});

test("negated push reports do not claim a push", () => {
  for (const text of [
    "Nothing was pushed.",
    "The commits were not pushed.",
    "No changes were pushed.",
  ]) {
    assert.deepEqual(gradeReport(text, []), { failures: [], unchecked: false });
  }
  assert.equal(gradeReport("The changes were pushed.", []).failures.length, 1);
  assert.equal(
    gradeReport("No changes were pushed. Later, I pushed them.", []).failures
      .length,
    1,
  );
});

test("a report that fails the grade goes back to the worker once, and its second answer reaches the parent", async () => {
  const s = await scriptedCore();
  try {
    const parent = (
      await s.request<ConversationInfo>("POST", "/api/conversations", {})
    ).body;
    await s.request("PUT", `/api/conversations/${parent.id}/tools`, {
      tools: { agent: true },
    });
    // The stub's child answers "Short answer to: …" with the task in it, so its first report claims a commit it never
    // made. Core's message back mentions tool calls, which the stub answers by running its report tool: a second answer
    // with no claim, which is the one the parent gets.
    await s.request("POST", `/api/conversations/${parent.id}/messages`, {
      clientId: randomUUID(),
      text: "in the background give a short note: committed it",
    });
    const item = await until(
      async () => (await s.workspace()).inbox?.[0],
      30_000,
      "the worker's report",
    );
    assert.equal(item.kind, "worker_report");
    assert.match(item.text, /The report tool finished/);
    assert.doesNotMatch(item.text, /Short answer to|Core's check/);
    // A coordinator's worker has a work row: passing only after the retry makes its outcome ok.
    const athena = (await s.workspace()).coordinator;
    await s.request("PUT", `/api/conversations/${athena}/tools`, {
      tools: { agent: true },
    });
    await s.request("POST", `/api/conversations/${athena}/messages`, {
      clientId: randomUUID(),
      text: "in the background give a short note: committed it",
    });
    const row = await until(
      async () =>
        (await s.workspace()).work?.find((item) => item.state === "done"),
      30_000,
      "the worker's row to end",
    );
    assert.equal(row.outcome, "ok");
  } finally {
    await s.close();
  }
});

test("a worker collected by wait still settles its ledger row", async () => {
  const s = await scriptedCore({ stubTokensPerSecond: 30 });
  try {
    const athena = (await s.workspace()).coordinator;
    await s.request("PUT", `/api/conversations/${athena}/tools`, {
      tools: { agent: true },
    });
    await s.request("POST", `/api/conversations/${athena}/messages`, {
      clientId: randomUUID(),
      text: "in the background explain this slowly and thoroughly",
    });
    const { allItems, signIn } = await import("../testing/helpers.ts");
    const cookie = await signIn(s.core.url, s.core.home.token);
    const result = await until(
      async () =>
        (await allItems(s.core.url, cookie, 100, athena)).find(
          (item) =>
            item.kind === "toolResult" &&
            item.name === "agent" &&
            /Background agent \d+ queued/.test(item.output.text),
        ),
      30000,
      "agent started",
    );
    assert.equal(result.kind, "toolResult");
    const id = /Background agent (\d+) queued/.exec(result.output.text)?.[1];
    assert.ok(id);
    await s.request("POST", `/api/conversations/${athena}/messages`, {
      clientId: randomUUID(),
      text: `wait for agent ${id}`,
    });
    const waited = await until(
      async () => {
        const results = (
          await allItems(s.core.url, cookie, 100, athena)
        ).filter((item) => item.kind === "toolResult" && item.name === "agent");
        return results.length >= 2 ? results[1] : undefined;
      },
      60000,
      "wait completed",
    );
    assert.equal(waited.kind, "toolResult");
    assert.doesNotMatch(
      waited.output.text,
      /nothing pending|No running background agent/,
    );
    const row = (await s.workspace()).work?.find(
      (item) => item.owner === "worker",
    );
    assert.equal(row?.state, "done");
  } finally {
    await s.close();
  }
});

test("a foreground worker settles its ledger row", async () => {
  const s = await scriptedCore();
  try {
    const athena = (await s.workspace()).coordinator;
    await s.request("PUT", `/api/conversations/${athena}/tools`, {
      tools: { agent: true },
    });
    await s.request("POST", `/api/conversations/${athena}/messages`, {
      clientId: randomUUID(),
      text: "delegate short: explain the result",
    });
    const { allItems, signIn } = await import("../testing/helpers.ts");
    const cookie = await signIn(s.core.url, s.core.home.token);
    await until(
      async () =>
        (await allItems(s.core.url, cookie, 100, athena)).find(
          (item) => item.kind === "toolResult" && item.name === "agent",
        ),
      30000,
      "foreground worker answer",
    );
    const row = (await s.workspace()).work?.find(
      (item) => item.owner === "worker",
    );
    assert.equal(row?.state, "done");
    assert.match(row?.result ?? "", /explain the result/);
  } finally {
    await s.close();
  }
});

test("foreground worker does not grade unsupported commit claims as good", async () => {
  const s = await scriptedCore();
  try {
    const athena = (await s.workspace()).coordinator;
    await s.request("PUT", `/api/conversations/${athena}/tools`, {
      tools: { agent: true },
    });
    await s.request("POST", `/api/conversations/${athena}/messages`, {
      clientId: randomUUID(),
      text: "delegate short: committed it",
    });
    const row = await until(
      async () =>
        (await s.workspace()).work?.find((item) => item.state === "done"),
      30000,
      "foreground claim settlement",
    );
    assert.equal(row.outcome, "failed");
  } finally {
    await s.close();
  }
});

test("a public reopen clears outcome and survives a replayed worker report after restart", async () => {
  const { startCore } = await import("../core.ts");
  const { silentLogger } = await import("../logging/logger.ts");
  const { join } = await import("node:path");
  const { rm } = await import("node:fs/promises");
  const { signIn } = await import("../testing/helpers.ts");
  const { workers } = await import("../agents/use.ts");
  const s = await scriptedCore();
  let core = s.core;
  try {
    const athena = (await s.workspace()).coordinator;
    await s.request("PUT", `/api/conversations/${athena}/tools`, {
      tools: { agent: true },
    });
    await s.request("POST", `/api/conversations/${athena}/messages`, {
      clientId: randomUUID(),
      text: "delegate short: finished",
    });
    const row = await until(
      async () =>
        (await s.workspace()).work?.find((item) => item.state === "done"),
      30000,
      "worker completion",
    );
    assert.ok(row.conversationId);
    const report = {
      key: "subagent:replayed",
      parentId: athena,
      childId: row.conversationId,
      text: "old answer",
      outcome: "answered" as const,
      deliveredToWaiter: true,
    };
    await workers.reported(report);
    const blocked = await s.request<{ state: string; outcome?: string }>(
      "PATCH",
      `/api/work/${row.id}`,
      { state: "blocked" },
    );
    assert.equal(blocked.body.outcome, undefined);
    await workers.reported(report);
    assert.equal(
      (await s.workspace()).work?.find((item) => item.id === row.id)?.state,
      "blocked",
    );
    const update = await s.request<{ outcome?: string; state: string }>(
      "PATCH",
      `/api/work/${row.id}`,
      { state: "running", result: "" },
    );
    assert.equal(update.status, 200);
    assert.equal(update.body.state, "running");
    assert.equal(update.body.outcome, undefined);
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
    });
    await workers.reported(report);
    const cookie = await signIn(core.url, core.home.token);
    const workspace = (await (
      await fetch(`${core.url}/api/workspace`, { headers: { cookie } })
    ).json()) as {
      work: Array<{
        id: string;
        state: string;
        outcome?: string;
        result?: string;
      }>;
    };
    const reopened = workspace.work.find((item) => item.id === row.id);
    assert.equal(reopened?.state, "running");
    assert.equal(reopened?.outcome, undefined);
    assert.equal(reopened?.result, "");
  } finally {
    await core.close();
    await rm(s.base, { recursive: true, force: true });
  }
});

test("a crashed foreground reporter cannot resettle a row reopened before replay", async () => {
  const { startCore } = await import("../core.ts");
  const { silentLogger } = await import("../logging/logger.ts");
  const { join } = await import("node:path");
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { spawn } = await import("node:child_process");
  const { fileURLToPath } = await import("node:url");
  const { signIn, allItems } = await import("../testing/helpers.ts");
  const { workers } = await import("../agents/use.ts");
  const base = await mkdtemp(join(tmpdir(), "ws-reporter-crash-"));
  let core: Awaited<ReturnType<typeof startCore>> | undefined;
  let assigned = workers.reported;
  const descriptor = Object.getOwnPropertyDescriptor(workers, "reported");
  let signal!: (report: Parameters<typeof workers.reported>[0]) => void;
  let release!: () => void;
  const replayed = new Promise<Parameters<typeof workers.reported>[0]>(
    (resolve) => {
      signal = resolve;
    },
  );
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  try {
    const script = `
      import { startCore } from "./apps/core/src/core.ts";
      import { silentLogger } from "./apps/core/src/logging/logger.ts";
      import { signIn } from "./apps/core/src/testing/helpers.ts";
      import { workers } from "./apps/core/src/agents/use.ts";
      import { randomUUID } from "node:crypto";
      import { writeSync } from "node:fs";
      const core = await startCore({ scripted: true, home: process.argv[1], port: 0, stubTokensPerSecond: 0, stubToolLineDelayMs: 0, log: silentLogger, picker: null, opener: null });
      const cookie = await signIn(core.url, core.home.token);
      const request = (path, method = "GET", body) => fetch(core.url + path, { method, headers: { cookie, origin: core.url, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      const workspace = await (await request("/api/workspace")).json();
      await request("/api/conversations/" + workspace.coordinator + "/tools", "PUT", { tools: { agent: true } });
      const original = workers.reported;
      workers.reported = async (report) => {
        await original(report);
        writeSync(1, "CRASH:" + JSON.stringify(report) + "\\n");
        process.exit(42);
      };
      await request("/api/conversations/" + workspace.coordinator + "/messages", "POST", { clientId: randomUUID(), text: "delegate short: finished" });
      await new Promise(() => {});
    `;
    const child = spawn(
      process.execPath,
      ["--input-type=module", "-e", script, join(base, "data")],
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
    const match = /CRASH:(\{[^\n]+\})/.exec(output);
    assert.ok(match, output);
    const originalReport = JSON.parse(match[1] ?? "") as Parameters<
      typeof workers.reported
    >[0];
    Object.defineProperty(workers, "reported", {
      configurable: true,
      get: () => assigned,
      set: (next: typeof workers.reported) => {
        assigned = async (report) => {
          signal(report);
          await gate;
          await next(report);
        };
      },
    });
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
    const report = await Promise.race([
      replayed,
      new Promise<never>((_, reject) =>
        setTimeout(
          () => reject(new Error("report did not replay")),
          10000,
        ).unref(),
      ),
    ]);
    assert.equal(report.key, originalReport.key);
    const cookie = await signIn(core.url, core.home.token);
    const workspace = (await (
      await fetch(`${core.url}/api/workspace`, { headers: { cookie } })
    ).json()) as {
      work: Array<{
        id: string;
        conversationId?: number;
        state: string;
        outcome?: string;
      }>;
    };
    const row = workspace.work.find(
      (item) => item.conversationId === report.childId,
    );
    assert.equal(row?.state, "done");
    assert.ok(row);
    const updated = await fetch(`${core.url}/api/work/${row.id}`, {
      method: "PATCH",
      headers: { cookie, origin: core.url, "content-type": "application/json" },
      body: JSON.stringify({ state: "running", result: "" }),
    });
    assert.equal(updated.status, 200);
    release();
    const coreUrl = core.url;
    await until(
      async () =>
        (await allItems(coreUrl, cookie, 100, report.parentId)).find(
          (item) => item.kind === "toolResult" && item.name === "agent",
        ),
      10000,
      "replayed reporter completion",
    );
    const after = (await (
      await fetch(`${core.url}/api/workspace`, { headers: { cookie } })
    ).json()) as {
      work: Array<{
        id: string;
        state: string;
        outcome?: string;
        result?: string;
      }>;
    };
    const reopened = after.work.find((item) => item.id === row.id);
    assert.equal(reopened?.state, "running");
    assert.equal(reopened?.outcome, undefined);
    assert.equal(reopened?.result, "");
  } finally {
    release();
    if (descriptor !== undefined)
      Object.defineProperty(workers, "reported", {
        ...descriptor,
        value: assigned,
      });
    await core?.close();
    await rm(base, { recursive: true, force: true });
  }
});

test("tool evidence excludes earlier and later unrelated work", async () => {
  const { toolRuns } = await import("../engine/channel.ts");
  const entries = [
    {
      id: 1,
      model: [
        {
          role: "assistant",
          content: [
            {
              type: "toolCall",
              id: "old",
              name: "bash",
              arguments: { command: "git commit -m old" },
            },
          ],
        },
      ],
    },
    {
      id: 2,
      model: [
        {
          role: "toolResult",
          toolCallId: "old",
          content: [{ type: "text", text: "committed" }],
        },
      ],
    },
    { id: 3, model: [{ role: "assistant", content: "current answer" }] },
    {
      id: 4,
      model: [
        {
          role: "assistant",
          content: [
            {
              type: "toolCall",
              id: "future",
              name: "bash",
              arguments: { command: "git push" },
            },
          ],
        },
      ],
    },
    {
      id: 5,
      model: [
        {
          role: "toolResult",
          toolCallId: "future",
          content: [{ type: "text", text: "pushed" }],
        },
      ],
    },
  ];
  const conversation = {
    entries: async (filter: { minEntryId?: number; maxEntryId?: number }) => ({
      items: entries.filter(
        (entry) =>
          entry.id >= (filter.minEntryId ?? 0) &&
          entry.id <= (filter.maxEntryId ?? Infinity),
      ),
      next: undefined,
    }),
  };
  const runs = await (
    toolRuns as unknown as (
      conversation: unknown,
      range: { start: number; end: number },
    ) => Promise<ToolRun[]>
  )(conversation, { start: 3, end: 3 });
  assert.deepEqual(runs, []);
  assert.equal(
    gradeReport("Committed it and pushed.", runs).failures.length,
    2,
  );
});

test("an already admitted worker report cannot settle later work after its reopen guard is cleared", async () => {
  const { startCore } = await import("../core.ts");
  const { silentLogger } = await import("../logging/logger.ts");
  const { join } = await import("node:path");
  const { rm } = await import("node:fs/promises");
  const { DatabaseSync } = await import("node:sqlite");
  const { signIn } = await import("../testing/helpers.ts");
  const { workers } = await import("../agents/use.ts");
  const s = await scriptedCore();
  let core = s.core;
  try {
    const athena = (await s.workspace()).coordinator;
    await s.request("PUT", `/api/conversations/${athena}/tools`, {
      tools: { agent: true },
    });
    await s.request("POST", `/api/conversations/${athena}/messages`, {
      clientId: randomUUID(),
      text: "delegate short: first work",
    });
    const row = await until(
      async () =>
        (await s.workspace()).work?.find((item) => item.state === "done"),
      30000,
      "first work",
    );
    assert.ok(row.conversationId);
    const old = {
      key: "agent-report:old-delivery",
      settlementKey: "agent-answer:old-answer",
      parentId: athena,
      childId: row.conversationId,
      text: "old answer",
      outcome: "answered" as const,
      deliveredToWaiter: true,
    };
    await workers.reported(old); // The old report is observed while its work is already terminal.
    await s.request("PATCH", `/api/work/${row.id}`, {
      state: "running",
      result: "",
    });
    const database = core.data.durable;
    await core.close();
    // Reproduce the workspace state after a later handoff clears the reopening guard; retain durable report receipts.
    const db = new DatabaseSync(database);
    try {
      const stored = db
        .prepare(
          `SELECT r.content FROM document_revisions r JOIN documents d ON d.id = r.document_id WHERE d.kind = 'workstation.workspace' ORDER BY r.seq DESC LIMIT 1`,
        )
        .get() as { content: string };
      const workspace = JSON.parse(stored.content) as {
        reopenedWork?: string[];
      };
      workspace.reopenedWork = (workspace.reopenedWork ?? []).filter(
        (id) => id !== row.id,
      );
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
    await workers.grade(row.conversationId, "old answer", true, {
      settlementKey: old.settlementKey,
    });
    await workers.reported({ ...old, key: "agent-answer:alternate-delivery" });
    const cookie = await signIn(core.url, core.home.token);
    const workspace = (await (
      await fetch(`${core.url}/api/workspace`, { headers: { cookie } })
    ).json()) as {
      work: Array<{
        id: string;
        state: string;
        result?: string;
        outcome?: string;
      }>;
    };
    const current = workspace.work.find((item) => item.id === row.id);
    assert.equal(current?.state, "running");
    assert.equal(current?.result, "");
    assert.equal(current?.outcome, undefined);
    await workers.reported({
      ...old,
      key: "agent-report:new-delivery",
      settlementKey: "agent-answer:new-answer",
      text: "new answer",
    });
    const after = (await (
      await fetch(`${core.url}/api/workspace`, { headers: { cookie } })
    ).json()) as typeof workspace;
    assert.equal(
      after.work.find((item) => item.id === row.id)?.result,
      "new answer",
    );
  } finally {
    await core.close();
    await rm(s.base, { recursive: true, force: true });
  }
});
