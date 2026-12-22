// Athena's work on Workstation itself: who may merge, what a merge asks the owner, and Core's graceful stop.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import type { ConversationInfo, Project } from "@workstation/protocol";
import { adminQuestion } from "../builtins/kernel.ts";
import { scriptedCore } from "../testing/scripted-core.ts";

test("a merge asks the owner to confirm it, whatever the Admin mode", () => {
  const question = adminQuestion("admin_merge");
  assert.equal(question?.kind, "confirm");
  assert.match(question?.title ?? "", /Merge the dev worktree/);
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

    const fromLead = await s.tool(lead.id, "admin_merge", { action: "now" });
    assert.equal(fromLead.isError, true);
    assert.match(fromLead.text, /Only the global coordinator/);
    const devFromLead = await s.tool(lead.id, "admin_dev", {
      action: "status",
    });
    assert.equal(devFromLead.isError, true);

    const vague = await s.tool(athena, "admin_merge", {
      action: "schedule",
      at: "tonight",
    });
    assert.equal(vague.isError, true);
    assert.match(vague.text, /YYYY-MM-DD HH:MM/);

    const listed = await s.tool(athena, "admin_merge", { action: "list" });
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

test("the improvement review proposes an edit to an agent's instructions, and approving applies it in place, uncommitted, with no dev worktree", async () => {
  const { execFileSync } = await import("node:child_process");
  const { mkdtemp, readFile, rm, writeFile } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const root = await mkdtemp(join(tmpdir(), "ws-improve-"));
  const repo = join(root, "workstation");
  const profiles = join(repo, "apps", "core", "src", "profiles");
  await mkdir(profiles, { recursive: true });
  await writeFile(join(profiles, "coordinator.md"), "# Lead\n\nOld rule.\n");
  const git = (cwd: string, ...args: string[]) =>
    execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8" }).trim();
  git(repo, "init", "-q", "-b", "main");
  git(repo, "-c", "user.name=t", "-c", "user.email=t@t", "add", "-A");
  git(
    repo,
    "-c",
    "user.name=t",
    "-c",
    "user.email=t@t",
    "commit",
    "-qm",
    "init",
  );
  const s = await scriptedCore({ adminMode: "full", workstationRepo: repo });
  try {
    const prefs = await s.request<{ revision: string }>(
      "GET",
      "/api/preferences",
    );
    await s.request("PATCH", "/api/preferences", {
      revision: prefs.body.revision,
      set: { "chat.titleModel": "stub/stub-1" },
    });
    const { allItems, signIn, until } = await import("../testing/helpers.ts");
    const loose = (
      await s.request<ConversationInfo>("POST", "/api/conversations", {
        message: {
          clientId: randomUUID(),
          text: 'The Lead forgot again. reply with: [{"file": "coordinator.md", "before": "Old rule.", "after": "New rule.", "reason": "It kept forgetting."}]',
        },
      })
    ).body;
    const cookie = await signIn(s.core.url, s.core.home.token);
    await until(async () =>
      (await allItems(s.core.url, cookie, 20, loose.id)).some(
        (item) => item.kind === "assistant",
      )
        ? true
        : undefined,
    );
    const athena = (await s.workspace()).coordinator;
    const reviewed = await s.tool(athena, "admin_review", {
      action: "improvements",
    });
    assert.match(reviewed.text, /proposed 1 change/);
    const proposal = (await s.workspace()).proposals?.[0];
    assert.equal(proposal?.kind, "instructions");
    assert.equal(proposal?.target, join(profiles, "coordinator.md"));
    const decided = await s.request<{ state: string; error?: string }>(
      "POST",
      `/api/proposals/${proposal?.id}`,
      { decision: "approve" },
    );
    assert.equal(decided.body.state, "applied", decided.body.error);
    // No dev worktree: the change is in the folder itself, uncommitted, and none was made.
    assert.match(
      await readFile(join(profiles, "coordinator.md"), "utf8"),
      /New rule\./,
    );
    assert.equal(git(repo, "log", "-1", "--format=%s"), "init");
    assert.match(git(repo, "status", "--short"), /coordinator\.md/);
    assert.equal(existsSync(join(root, "workstation-dev")), false);
  } finally {
    await s.close();
    await rm(root, { recursive: true, force: true });
  }
});

test("the improvement review changes the coordinator's own files at once, and rejecting reverts it", async () => {
  const s = await scriptedCore({ adminMode: "full" });
  try {
    const { readFile } = await import("node:fs/promises");
    const { allItems, signIn, until } = await import("../testing/helpers.ts");
    const folder = join(s.core.data.root, "coordinator");
    const operating = join(folder, "operating.md");
    const line =
      (await readFile(operating, "utf8"))
        .split("\n")
        .filter((item) => item.trim().length > 30)
        .at(-1) ?? "";
    const prefs = await s.request<{ revision: string }>(
      "GET",
      "/api/preferences",
    );
    await s.request("PATCH", "/api/preferences", {
      revision: prefs.body.revision,
      set: { "chat.titleModel": "stub/stub-1" },
    });
    const loose = (
      await s.request<ConversationInfo>("POST", "/api/conversations", {
        message: {
          clientId: randomUUID(),
          text: `reply with: ${JSON.stringify([{ file: "operating.md", before: line, after: `${line} Learned.`, reason: "It kept asking." }])}`,
        },
      })
    ).body;
    const cookie = await signIn(s.core.url, s.core.home.token);
    await until(async () =>
      (await allItems(s.core.url, cookie, 20, loose.id)).some(
        (item) => item.kind === "assistant",
      )
        ? true
        : undefined,
    );
    const athena = (await s.workspace()).coordinator;
    await s.tool(athena, "admin_review", { action: "improvements" });
    const made = (await s.workspace()).proposals?.find(
      (item) => item.target === operating,
    );
    assert.equal(made?.state, "applied", made?.error);
    assert.equal(made?.auto, true);
    assert.match(await readFile(operating, "utf8"), / Learned\./);
    const reverted = await s.request<{ state: string; error?: string }>(
      "POST",
      `/api/proposals/${made?.id}`,
      { decision: "reject" },
    );
    assert.equal(reverted.body.state, "reverted", reverted.body.error);
    assert.doesNotMatch(await readFile(operating, "utf8"), / Learned\./);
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
