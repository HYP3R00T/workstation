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
