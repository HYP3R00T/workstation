// The work ledger: delegation makes a row, the coordinator's report settles it, the owner's questions show as waiting,
// and Athena lists and moves rows with admin_work.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import type {
  ConversationInfo,
  Project,
  QuestionInfo,
  WorkItem,
} from "@workstation/protocol";
import { scriptedCore } from "../testing/scripted-core.ts";
import { putWork, workView } from "./work.ts";

const row = (id: string, state: WorkItem["state"], at: number): WorkItem => ({
  id,
  title: id,
  owner: "lead",
  state,
  createdAt: at,
  updatedAt: at,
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
        state: work[0]?.state,
        projectId: work[0]?.projectId,
        conversationId: work[0]?.conversationId,
      },
      {
        title: "Fix the build",
        owner: "lead",
        state: "running",
        projectId: alpha.id,
        conversationId: lead.id,
      },
    );

    const reported = await s.tool(lead.id, "admin_update_project", {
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

    const added = await s.tool(athena, "admin_work", {
      action: "add",
      title: "Write the release notes",
    });
    assert.match(added.text, /Added \[work:([0-9a-f]{8})\]/);
    const id = /\[work:([0-9a-f]{8})\]/.exec(added.text)?.[1];
    const listed = await s.tool(athena, "admin_work", { action: "list" });
    assert.match(listed.text, /Write the release notes \| queued \| athena/);
    assert.doesNotMatch(listed.text, /Fix the build/);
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
    assert.doesNotMatch(setup.body.layers.at(-1)?.text ?? "", /Open work/);
  } finally {
    await s.close();
  }
});
