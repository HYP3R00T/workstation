// Durable's reports as the owner sees them: what each says, the newest few kept, and clearing them.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Workspace } from "@workstation/protocol";
import { test } from "vitest";
import { silentLogger } from "../../base/logging/logger.ts";
import { startCore } from "../../core.ts";
import type { Report } from "../../models/engine/durable.ts";
import { signIn } from "../../testing/helpers.ts";
import { Reports, toCoreReport } from "./reports.ts";

const faulted = {
  kind: "task_faulted",
  task: { id: 7, kind: "workstation.reminder", conversationId: 3 },
  extension: "workstation-reminders",
  reason: "threw",
  error: new Error("the reminder broke"),
} as unknown as Report;

test("a report says what failed, where, and why", () => {
  assert.deepEqual(toCoreReport(faulted, 1, 1000), {
    id: 1,
    at: 1000,
    kind: "task_faulted",
    message: "the reminder broke",
    conversationId: 3,
    task: "workstation.reminder",
    extension: "workstation-reminders",
    reason: "threw",
  });
  const hook = toCoreReport(
    {
      kind: "extension_error",
      extension: "workstation-checks",
      conversationId: 4,
      error: "a string",
    } as unknown as Report,
    2,
    2000,
  );
  assert.equal(hook.conversationId, 4);
  assert.equal(hook.message, "a string");
});

test("the newest twenty are kept, newest first", () => {
  const reports = new Reports();
  for (let index = 0; index < 25; index++) reports.add(faulted, index);
  assert.equal(reports.items.length, 20);
  assert.equal(reports.items[0]?.id, 25);
  reports.clear();
  assert.equal(reports.items.length, 0);
});

test("the workspace carries no reports until there are some, and clearing answers", async () => {
  const home = await mkdtemp(join(tmpdir(), "workstation-reports-test-"));
  const core = await startCore({
    scripted: true,
    home,
    port: 0,
    stubTokensPerSecond: 0,
    stubToolLineDelayMs: 0,
    log: silentLogger,
  });
  try {
    const cookie = await signIn(core.url, core.home.token);
    const headers = { cookie, origin: core.url };
    const workspace = (await (
      await fetch(`${core.url}/api/workspace`, { headers })
    ).json()) as Workspace;
    assert.equal(workspace.reports, undefined);
    const cleared = await fetch(`${core.url}/api/reports`, {
      method: "DELETE",
      headers,
    });
    assert.equal(cleared.status, 200);
  } finally {
    await core.close();
    await rm(home, { recursive: true, force: true });
  }
});
