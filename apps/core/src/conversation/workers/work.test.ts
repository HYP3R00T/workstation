// The work ledger: delegation makes a row, the coordinator's report settles it, the owner's questions show as waiting,
// and Athena lists and moves rows with admin_work.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type {
  ConversationInfo,
  Project,
  QuestionInfo,
  UsageBreakdown,
  WorkItem,
} from "@workstation/protocol";
import { test } from "vitest";
import { scriptedCore } from "../../testing/scripted-core.ts";
import {
  outcomeOf,
  outcomeRollup,
  putWork,
  rollupLine,
  workKind,
  workView,
} from "./work.ts";

test("a row's kind comes from its words and outcomes roll up", () => {
  assert.equal(workKind("Fix the flaky login test"), "bug");
  assert.equal(workKind("Investigate why sync is slow"), "research");
  assert.equal(workKind("Add dark mode to settings"), "build");
  assert.equal(workKind("Plan the offsite"), "other");
  const first: WorkItem = {
    ...row("a", "done", 0),
    title: "Fix the build",
    outcome: "good",
  };
  const rows = outcomeRollup(
    [
      { ...first, kind: "bug", model: "a/x", tokens: 10 },
      { ...first, id: "c", kind: "bug", model: "a/x", outcome: "redo" },
      {
        ...first,
        id: "d",
        kind: "build",
        model: "a/y",
        state: "failed",
        outcome: "failed",
      },
    ],
    1,
  );
  assert.deepEqual(rows[0], {
    kind: "bug",
    model: "a/x",
    count: 2,
    good: 1,
    ok: 0,
    redo: 1,
    failed: 0,
    tokens: 10,
  });
  assert.equal(
    rollupLine(rows),
    "Last 7 days of work, by kind and model: bug on a/x: 2 (1 good, 1 redo); build on a/y: 1 (1 failed).",
  );
});

const row = (id: string, state: WorkItem["state"], at: number): WorkItem => ({
  id,
  title: id,
  owner: "lead",
  state,
  createdAt: at,
  updatedAt: at,
});

test("a stopped worker cannot retain a previous good outcome", () => {
  assert.equal(
    outcomeOf({ ...row("a", "running", 0), outcome: "good" }, "failed"),
    "failed",
  );
});

test("open rows are always kept, and only the newest finished ones", () => {
  let work: WorkItem[] = [row("open", "running", 0)];
  for (let index = 0; index < 250; index++)
    work = putWork(work, row(`done${index}`, "done", index + 1));
  assert.equal(work.length, 201);
  assert.equal(work[0]?.id, "open");
  assert.ok(!work.some((item) => item.id === "done0"));
});

test("a running row with a question waiting for the owner reads waiting_on_owner", () => {
  const question = {
    key: "k",
    conversationId: 7,
    callId: "c",
    title: "Which?",
    question: {},
    origin: { conversationId: 7, title: "Coordinator", kind: "coordinator" },
    state: "pending",
    askedAt: 0,
  } as unknown as QuestionInfo;
  const work = [
    { ...row("a", "running", 1), conversationId: 7 },
    { ...row("b", "running", 2), conversationId: 8 },
  ];
  const shown = workView(work, [question]);
  assert.equal(
    shown.find((item) => item.id === "a")?.state,
    "waiting_on_owner",
  );
  assert.equal(shown.find((item) => item.id === "b")?.state, "running");
});

test("delegation makes a row, the coordinator's report settles it, and admin_work lists and moves rows", async () => {
  const s = await scriptedCore({ adminMode: "full" });
  try {
    await mkdir(join(s.base, "alpha"));
    const alpha = (
      await s.request<Project>("POST", "/api/projects", {
        name: "Alpha",
        folders: [join(s.base, "alpha")],
      })
    ).body;
    const lead = (
      await s.request<ConversationInfo>(
        "POST",
        `/api/projects/${alpha.id}/coordinator`,
        {},
      )
    ).body;
    const athena = (await s.workspace()).coordinator;
    const sent = await s.tool(athena, "admin_delegate", {
      project: alpha.id,
      prompt: "Fix the build\nIt fails on main.",
    });
    assert.equal(sent.isError, false);
    assert.match(sent.text, /as \[work:[0-9a-f]{8}\]/);
    const handoff = /Handoff ID: ([0-9a-f-]+)/.exec(sent.text)?.[1];
    let work = (await s.workspace()).work ?? [];
    assert.equal(work.length, 1);
    assert.deepEqual(
      {
        title: work[0]?.title,
        owner: work[0]?.owner,
        projectId: work[0]?.projectId,
        conversationId: work[0]?.conversationId,
      },
      {
        title: "Fix the build",
        owner: "lead",
        projectId: alpha.id,
        conversationId: lead.id,
      },
    );
    // On a fast machine the stub Lead has ended already, without a report.
    assert.match(work[0]?.state ?? "", /^(running|blocked)$/);

    const reported = await s.tool(lead.id, "admin_organize", {
      action: "update",
      report: {
        outcome: "done",
        task: "Fix the build",
        summary: "The build passes again.",
        handoff,
      },
    });
    assert.equal(reported.isError, false);
    work = (await s.workspace()).work ?? [];
    assert.equal(work[0]?.state, "done");
    assert.match(work[0]?.result ?? "", /The build passes again/);
    // The row records what it was, who did it on which model, and how it went.
    assert.equal(work[0]?.kind, "bug");
    assert.equal(work[0]?.outcome, "good");
    assert.match(work[0]?.model ?? "", /\//);
    assert.equal(typeof work[0]?.tokens, "number");
    // A later task with the same title does not change the earlier result.
    const again = await s.tool(athena, "admin_delegate", {
      project: alpha.id,
      prompt: "Fix the build",
    });
    assert.equal(again.isError, false);
    const firstId = work[0]?.id;
    work = (await s.workspace()).work ?? [];
    assert.equal(work.find((item) => item.id === firstId)?.outcome, "good");
    const usage = await s.request<UsageBreakdown>(
      "GET",
      "/api/usage/breakdown",
    );
    assert.equal(usage.body.outcomes?.[0]?.kind, "bug");
    assert.equal(usage.body.outcomes?.[0]?.good, 1);

    const added = await s.tool(athena, "admin_work", {
      action: "add",
      title: "Write the release notes",
    });
    assert.match(added.text, /Added \[work:([0-9a-f]{8})\]/);
    const id = /\[work:([0-9a-f]{8})\]/.exec(added.text)?.[1];
    const listed = await s.tool(athena, "admin_work", { action: "list" });
    assert.match(
      listed.text,
      /Write the release notes \| queued \| build \| athena/,
    );
    // Open rows only: the finished first try is left out, the second one is running.
    assert.doesNotMatch(listed.text, /Fix the build \| done/);
    const moved = await s.tool(athena, "admin_work", {
      action: "update",
      id: `[work:${id}]`,
      state: "running",
    });
    assert.match(moved.text, /is running/);
    // The lead sees its own project only: Athena's own row is outside it.
    const leads = await s.tool(lead.id, "admin_work", {
      action: "list",
      all: true,
    });
    assert.match(leads.text, /Fix the build/);
    assert.doesNotMatch(leads.text, /release notes/);
    // The owner moves a row from the app.
    const patched = await s.request<WorkItem>("PATCH", `/api/work/${id}`, {
      state: "done",
      result: "Shipped.",
    });
    assert.equal(patched.body.state, "done");
    // The briefing reads the ledger.
    const setup = await s.request<{ layers: { text: string }[] }>(
      "GET",
      `/api/conversations/${athena}/setup`,
    );
    assert.match(
      setup.body.layers.at(-1)?.text ?? "",
      /Last 7 days of work, by kind and model: .*bug on stub\/stub-1: 1 \(1 good\)/,
    );
  } finally {
    await s.close();
  }
});

test("a follow-up to completed work keeps the original result in its own row", async () => {
  const s = await scriptedCore({ adminMode: "full" });
  try {
    await mkdir(join(s.base, "follow"));
    const project = (
      await s.request<Project>("POST", "/api/projects", {
        name: "Follow",
        folders: [join(s.base, "follow")],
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
      prompt: "First task",
    });
    const handoff = /Handoff ID: ([0-9a-f-]+)/.exec(sent.text)?.[1];
    assert.ok(handoff);
    const original = (await s.workspace()).work?.find((item) =>
      item.handoffs?.includes(handoff),
    );
    assert.ok(original);
    await s.tool(lead.id, "admin_organize", {
      action: "update",
      report: {
        outcome: "done",
        task: "First task",
        summary: "First finished",
        handoff,
      },
    });
    const next = await s.tool(athena, "admin_delegate", {
      project: project.id,
      prompt: "Different follow-up",
      followUp: handoff,
    });
    const nextHandoff = /Handoff ID: ([0-9a-f-]+)/.exec(next.text)?.[1];
    assert.ok(nextHandoff);
    const rows = (await s.workspace()).work ?? [];
    assert.equal(rows.find((item) => item.id === original.id)?.state, "done");
    assert.match(
      rows.find((item) => item.id === original.id)?.result ?? "",
      /First finished/,
    );
    assert.notEqual(
      rows.find((item) => item.handoffs?.includes(nextHandoff))?.id,
      original.id,
    );
  } finally {
    await s.close();
  }
});

test("a blocked project report clears an earlier terminal outcome", async () => {
  const s = await scriptedCore({ adminMode: "full" });
  try {
    await mkdir(join(s.base, "blocked"));
    const project = (
      await s.request<Project>("POST", "/api/projects", {
        name: "Blocked",
        folders: [join(s.base, "blocked")],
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
      prompt: "First task",
    });
    const handoff = /Handoff ID: ([0-9a-f-]+)/.exec(sent.text)?.[1];
    assert.ok(handoff);
    const row = (await s.workspace()).work?.find((item) =>
      item.handoffs?.includes(handoff),
    );
    assert.ok(row);
    await s.request("PATCH", `/api/work/${row.id}`, { outcome: "good" });
    await s.tool(lead.id, "admin_organize", {
      action: "update",
      report: {
        outcome: "blocked",
        task: "First task",
        summary: "Need access",
        handoff,
      },
    });
    const blocked = (await s.workspace()).work?.find(
      (item) => item.id === row.id,
    );
    assert.equal(blocked?.state, "blocked");
    assert.equal(blocked?.outcome, undefined);
  } finally {
    await s.close();
  }
});

test("reopening a completed row clears its old outcome", async () => {
  const s = await scriptedCore({ adminMode: "full" });
  try {
    const athena = (await s.workspace()).coordinator;
    const added = await s.tool(athena, "admin_work", {
      action: "add",
      title: "Reopen work",
      state: "done",
    });
    const id = /\[work:([^\]]+)\]/.exec(added.text)?.[1];
    assert.ok(id);
    await s.request("PATCH", `/api/work/${id}`, { outcome: "good" });
    const reopened = await s.request<WorkItem>("PATCH", `/api/work/${id}`, {
      state: "running",
    });
    assert.equal(reopened.body.state, "running");
    assert.equal(reopened.body.outcome, undefined);
  } finally {
    await s.close();
  }
});
