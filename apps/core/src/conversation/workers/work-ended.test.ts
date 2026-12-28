// Whoever handed out project work learns how it ended without a report: Core wakes the delegator when the coordinator
// goes idle with the handoff still open (failed, stopped by the owner, or quiet), and not while it waits on its worker.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { ConversationInfo, Item, Project } from "@workstation/protocol";
import { test } from "vitest";
import { allItems, signIn, until } from "../../testing/helpers.ts";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../testing/scripted-core.ts";

async function delegated(s: ScriptedCore, prompt: string) {
  await mkdir(join(s.base, "project"), { recursive: true });
  const project = (
    await s.request<Project>("POST", "/api/projects", {
      name: "Drill",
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
  const sent = await s.tool(athena, "admin_delegate", {
    project: project.id,
    prompt,
  });
  const handoff = /Handoff ID: ([0-9a-f-]+)/.exec(sent.text)?.[1];
  const row = /\[work:([0-9a-f]{8})\]/.exec(sent.text)?.[1];
  assert.ok(handoff && row, sent.text);
  const cookie = await signIn(s.core.url, s.core.home.token);
  const wakes = async () =>
    (await allItems(s.core.url, cookie, 100, athena)).filter(
      (item): item is Extract<Item, { kind: "note" }> =>
        item.kind === "note" && item.projectUpdate?.handoff === handoff,
    );
  const work = async () =>
    (await s.workspace()).work?.find((item) => item.id === row);
  return { lead, athena, handoff, wakes, work };
}

test("a coordinator that fails mid-task wakes its delegator with the reason, once", async () => {
  const s = await scriptedCore({ adminMode: "full" });
  try {
    const d = await delegated(s, "Build the page\nfail with an error");
    const [wake] = await until(
      async () => {
        const found = await d.wakes();
        return found.length > 0 ? found : undefined;
      },
      30_000,
      "the failure wake",
    );
    assert.match(wake?.text ?? "", /^failed\. Its run failed \(model_error: /);
    const row = await d.work();
    assert.equal(row?.state, "failed");
    assert.match(row?.result ?? "", /failed/);
    await new Promise((resolve) => setTimeout(resolve, 500));
    assert.equal((await d.wakes()).length, 1);
  } finally {
    await s.close();
  }
});

test("a coordinator the owner stops wakes its delegator with that, and not to restart it", async () => {
  const s = await scriptedCore({ adminMode: "full", stubTokensPerSecond: 40 });
  try {
    const d = await delegated(s, "Write the long essay");
    await until(
      async () =>
        (await s.workspace()).conversations.find((c) => c.id === d.lead.id)
          ?.busy === true || undefined,
      30_000,
      "the coordinator at work",
    );
    await s.request("POST", `/api/conversations/${d.lead.id}/stop`);
    const [wake] = await until(
      async () => {
        const found = await d.wakes();
        return found.length > 0 ? found : undefined;
      },
      30_000,
      "the stop wake",
    );
    assert.match(wake?.text ?? "", /^stopped by the owner\. .*do not restart/);
    assert.equal((await d.work())?.state, "blocked");
  } finally {
    await s.close();
  }
});

test("a coordinator that goes idle without reporting wakes its delegator; a report afterwards still settles the row", async () => {
  const s = await scriptedCore({ adminMode: "full" });
  try {
    const d = await delegated(s, "short: say hello");
    const [wake] = await until(
      async () => {
        const found = await d.wakes();
        return found.length > 0 ? found : undefined;
      },
      30_000,
      "the quiet wake",
    );
    assert.match(wake?.text ?? "", /^went idle without reporting\./);
    assert.equal((await d.work())?.state, "blocked");
    const reported = await s.tool(d.lead.id, "admin_organize", {
      action: "update",
      report: {
        outcome: "done",
        task: "Say hello",
        summary: "Said hello.",
        handoff: d.handoff,
      },
    });
    assert.equal(reported.isError, false);
    assert.equal((await d.work())?.state, "done");
    assert.equal(
      (await d.wakes()).filter((w) => /idle/.test(w.text)).length,
      1,
    );
  } finally {
    await s.close();
  }
});

test("a coordinator waiting on its own background worker is not woken for, until the worker's answer is handled", async () => {
  const s = await scriptedCore({ adminMode: "full", stubToolLineDelayMs: 10 });
  try {
    await s.request("PUT", "/api/tools", { tools: { stub_report: true } });
    const d = await delegated(
      s,
      "Start a worker\nin the background run the report tool",
    );
    const worker = await until(
      async () =>
        (await s.workspace()).conversations.find(
          (c) => c.workerOf === d.lead.id,
        ),
      30_000,
      "the worker",
    );
    // The coordinator's own turn has ended, but its worker's reporter task keeps it busy: going quiet is not an end.
    const cookie = await signIn(s.core.url, s.core.home.token);
    await until(
      async () =>
        (await allItems(s.core.url, cookie, 50, d.lead.id)).some(
          (item) =>
            item.kind === "assistant" &&
            JSON.stringify(item).includes("Background agent"),
        ) || undefined,
      30_000,
      "the coordinator's answer",
    );
    assert.equal(
      (await s.workspace()).conversations.find((c) => c.id === d.lead.id)?.busy,
      false,
    );
    await new Promise((resolve) => setTimeout(resolve, 1000));
    assert.equal(
      (await s.workspace()).conversations.find((c) => c.id === worker.id)?.busy,
      true,
    );
    assert.equal((await d.wakes()).length, 0);
    assert.equal((await d.work())?.state, "running");
    // The worker's answer wakes the coordinator; it still does not report, so now the delegator hears.
    const [wake] = await until(
      async () => {
        const found = await d.wakes();
        return found.length > 0 ? found : undefined;
      },
      30_000,
      "the wake after the worker answered",
    );
    assert.match(wake?.text ?? "", /^went idle without reporting\./);
  } finally {
    await s.close();
  }
});

test("a worker that is stopped closes its work row", async () => {
  const s = await scriptedCore({ adminMode: "full", stubTokensPerSecond: 40 });
  try {
    await mkdir(join(s.base, "project"));
    const project = (
      await s.request<Project>("POST", "/api/projects", {
        name: "Drill",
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
    const started = await s.tool(lead.id, "agent", {
      task: "write a long essay",
      background: true,
    });
    const agent = Number(/Background agent (\d+)/.exec(started.text)?.[1]);
    const row = async () =>
      (await s.workspace()).work?.find((item) => item.owner === "worker");
    await until(
      async () => ((await row())?.state === "running" ? true : undefined),
      30_000,
      "the worker's row",
    );
    await s.tool(lead.id, "agent", { action: "stop", id: agent });
    const closed = await until(
      async () => {
        const found = await row();
        return found?.state === "failed" ? found : undefined;
      },
      30_000,
      "the closed row",
    );
    assert.equal(closed.result, "Stopped before it finished.");
  } finally {
    await s.close();
  }
});
