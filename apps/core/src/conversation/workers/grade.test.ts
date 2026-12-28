// Grading a worker's report against its tool calls, and the one retry a failed grade earns.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { ConversationInfo, ProviderState } from "@workstation/protocol";
import { test } from "vitest";
import {
  createFakeExtras,
  FAKE_EXTRAS,
} from "../../testing/fake-extra-models.ts";
import { until } from "../../testing/helpers.ts";
import { scriptedCore } from "../../testing/scripted-core.ts";
import {
  gradeReport,
  REPORT_QUESTIONS,
  retryMessage,
  type ToolRun,
} from "./grade.ts";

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

test("a denial, a condition and a quote are no claims, and node's own count of failures is one", () => {
  for (const text of [
    "I have not committed it: one test is red.",
    "Once the tests pass, this can be merged.",
    "The README says that all tests pass.",
  ])
    assert.deepEqual(gradeReport(text, []).failures, [], text);
  assert.equal(
    gradeReport("All tests pass.", [bash("pnpm test", "ℹ pass 9\nℹ fail 1")])
      .failures.length,
    1,
  );
});

test("a model's reading replaces the words only where it is sure", () => {
  const said = (choice: string, sure: number) => ({
    pushed: {
      type: "choice" as const,
      choice,
      probabilities: { [choice]: sure },
    },
  });
  const report = "It is on origin now.";
  assert.equal(gradeReport(report, []).failures.length, 0);
  const wrong = gradeReport(report, [], said("unshown", 0.9));
  assert.match(retryMessage(wrong), /no git push succeeded/);
  assert.equal(
    gradeReport(report, [], said("unshown", 0.5)).failures.length,
    0,
  );
  assert.equal(
    gradeReport("Pushed.", [], said("shown", 0.9)).failures.length,
    0,
  );
  assert.equal(
    gradeReport("Pushed.", [], said("shown", 0.5)).failures.length,
    1,
  );
  const edit = { name: "edit", command: "{}", output: "ok", isError: false };
  const tried = (probability: number) => ({
    tried: { type: "bool" as const, answer: probability >= 0.5, probability },
  });
  assert.equal(gradeReport("Done.", [edit], tried(0.9)).unchecked, false);
  assert.equal(
    gradeReport("Done.", [edit, bash("make it")], tried(0.1)).unchecked,
    true,
  );
});

test("a model without odds is taken at its word", () => {
  const said = (pushed: string, tried: boolean) => ({
    pushed: { type: "choice" as const, choice: pushed },
    tried: { type: "bool" as const, answer: tried },
  });
  const edit = { name: "edit", command: "{}", output: "ok", isError: false };
  const wrong = gradeReport(
    "It is on origin now.",
    [edit],
    said("unshown", false),
  );
  assert.equal(wrong.failures.length, 1);
  assert.equal(wrong.unchecked, true);
  assert.deepEqual(gradeReport("Pushed.", [edit], said("shown", true)), {
    failures: [],
    unchecked: false,
  });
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

test("without a decision model the background model reads the report", async () => {
  const s = await scriptedCore();
  try {
    const { revision } = (
      await s.request<{ revision: string }>("GET", "/api/preferences")
    ).body;
    await s.request("PATCH", "/api/preferences", {
      revision,
      set: { "models.background": "stub/stub-1" },
    });
    const athena = (await s.workspace()).coordinator;
    await s.request("PUT", `/api/conversations/${athena}/tools`, {
      tools: { agent: true },
    });
    // The report is the text after the first "reply with", and tells the model that reads it what to answer.
    const answers = {
      committed: "unsaid",
      pushed: "unsaid",
      tests: "unsaid",
      checks: "unsaid",
      tried: "no",
    };
    const task = `reply with: committed it. reply with: ${JSON.stringify(answers)}`;
    await s.request("POST", `/api/conversations/${athena}/messages`, {
      clientId: randomUUID(),
      text: `call the tool agent ${JSON.stringify({ task, background: true })}`,
    });
    const row = await until(
      async () =>
        (await s.workspace()).work?.find((item) => item.state === "done"),
      30_000,
      "the worker's row to end",
    );
    // By words it would have gone back once, and been "ok" after that.
    assert.equal(row.outcome, "good");
    assert.match(row.result ?? "", /^committed it/);
  } finally {
    await s.close();
  }
});

test("where a decision model is connected it reads the report, and words no longer decide", async () => {
  const calls: unknown[] = [];
  const s = await scriptedCore({ extraProviders: [createFakeExtras(calls)] });
  try {
    await s.request("POST", `/api/providers/${FAKE_EXTRAS}/login`, {
      method: "api_key",
    });
    const login = await until(
      async () => {
        const state = await s.request<ProviderState>("GET", "/api/providers");
        return state.body.login?.prompt === undefined
          ? undefined
          : state.body.login;
      },
      5_000,
      "the key question",
    );
    await s.request("POST", `/api/logins/${login.id}/answer`, {
      promptId: login.prompt?.id,
      value: "a-test-key",
    });
    await until(
      async () =>
        (await s.request<ProviderState>("GET", "/api/providers")).body.login
          ?.status !== "running" || undefined,
      5_000,
      "the sign-in to end",
    );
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
    // The stand-in is sure that the report says nothing of the kind, so it does not go back.
    assert.notEqual(row.outcome, "failed");
    assert.match(row.result ?? "", /committed it/);
    const [asked] = calls as { state: { about: string }; questions: object }[];
    assert.match(asked?.state.about ?? "", /^The report:\n.*committed it/s);
    assert.deepEqual(
      Object.keys(asked?.questions ?? {}),
      Object.keys(REPORT_QUESTIONS),
    );
  } finally {
    await s.close();
  }
});

test("a coordinator does not wait for a worker, whose report settles its ledger row", async () => {
  const s = await scriptedCore({ stubTokensPerSecond: 150 });
  try {
    const athena = (await s.workspace()).coordinator;
    await s.request("PUT", `/api/conversations/${athena}/tools`, {
      tools: { agent: true },
    });
    await s.request("POST", `/api/conversations/${athena}/messages`, {
      clientId: randomUUID(),
      text: "in the background explain this slowly and thoroughly",
    });
    const { allItems, signIn } = await import("../../testing/helpers.ts");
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
    assert.match(waited.output.text, /You do not wait here/);
    const row = await until(
      async () =>
        (await s.workspace()).work?.find(
          (item) => item.owner === "worker" && item.state === "done",
        ),
      60000,
      "worker reported",
    );
    assert.equal(row?.state, "done");
  } finally {
    await s.close();
  }
});

test("a worker started without asking for the background settles its ledger row", async () => {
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
    const { allItems, signIn } = await import("../../testing/helpers.ts");
    const cookie = await signIn(s.core.url, s.core.home.token);
    await until(
      async () =>
        (await allItems(s.core.url, cookie, 100, athena)).find(
          (item) => item.kind === "toolResult" && item.name === "agent",
        ),
      30000,
      "worker started",
    );
    const row = await until(
      async () =>
        (await s.workspace()).work?.find(
          (item) => item.owner === "worker" && item.state === "done",
        ),
      30000,
      "worker reported",
    );
    assert.equal(row?.state, "done");
    assert.match(row?.result ?? "", /explain the result/);
  } finally {
    await s.close();
  }
});
