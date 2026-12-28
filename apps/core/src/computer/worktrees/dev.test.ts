// Athena's work on Workstation itself: who may merge, what a merge asks the owner, and Core's graceful stop.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { ConversationInfo, Project } from "@workstation/protocol";
import { test } from "vitest";
import { adminTools } from "../../agent/builtins/admin/admin.ts";
import { builtinQuestion } from "../../agent/builtins/kernel.ts";
import { scriptedCore } from "../../testing/scripted-core.ts";

test("a merge asks the owner to confirm it, whatever the Admin mode", () => {
  const question = builtinQuestion("admin_dev", { action: "merge" });
  assert.equal(question?.kind, "confirm");
  assert.match(question?.title ?? "", /Merge dev into/);
});

test("a call above the Admin mode asks for the mode that very call needs", () => {
  const title = (tool: string, args: object) =>
    builtinQuestion(tool, args)?.title;
  assert.match(title("admin_organize", { action: "delete" }) ?? "", /to Full/);
  assert.match(
    title("admin_organize", { action: "archive" }) ?? "",
    /to Organize/,
  );
  assert.match(
    title("admin_self", { action: "update", clear: true }) ?? "",
    /to Full/,
  );
  assert.match(title("admin_work", { action: "list" }) ?? "", /to Inspect/);
  // Every admin tool has a question; without one a parked call would wait forever.
  for (const tool of adminTools)
    assert.notEqual(title(tool.name, {}), undefined, tool.name);
  assert.equal(title("bash", {}), undefined);
});

test("only Athena merges, with a time she can read, and she lists merges without asking", async () => {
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

    const fromLead = await s.tool(lead.id, "admin_dev", { action: "merge" });
    assert.equal(fromLead.isError, true);
    assert.match(fromLead.text, /not available/);
    const devFromLead = await s.tool(lead.id, "admin_dev", {
      action: "status",
    });
    assert.equal(devFromLead.isError, true);

    const vague = await s.tool(athena, "admin_dev", {
      action: "schedule",
      at: "tonight",
    });
    assert.equal(vague.isError, true);
    assert.match(vague.text, /YYYY-MM-DD HH:MM/);

    const listed = await s.tool(athena, "admin_dev", { action: "scheduled" });
    assert.equal(listed.isError, false);
    assert.match(listed.text, /No merges yet\./);
  } finally {
    await s.close();
  }
});

test("a draining Core starts no new turns", async () => {
  const s = await scriptedCore();
  try {
    const conversation = (
      await s.request<ConversationInfo>("POST", "/api/conversations", {})
    ).body;
    assert.deepEqual(await s.core.drain(1000), []);
    const sent = await s.request<{ error: string }>(
      "POST",
      `/api/conversations/${conversation.id}/messages`,
      { clientId: randomUUID(), text: "hello" },
    );
    assert.equal(sent.status, 503);
    assert.match(sent.body.error, /restarting/);
  } finally {
    await s.close();
  }
});

test("merge list ignores started and malformed journal records", async () => {
  const { mkdtemp, rm, writeFile } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { mergeList } = await import("./dev.ts");
  const home = await mkdtemp(join(tmpdir(), "merge-list-"));
  try {
    await mkdir(join(home, "core"));
    await writeFile(
      join(home, "core", "merges.jsonl"),
      [
        JSON.stringify({ event: "started", work: "a", pid: 123 }),
        "{truncated",
        JSON.stringify({
          endedAt: "today",
          ok: false,
          step: "checks",
          detail: "failed",
        }),
        JSON.stringify({ event: "started", work: "b", pid: 124 }),
        "",
      ].join("\n"),
    );
    assert.match(await mergeList(home), /today failed at checks: failed/);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
