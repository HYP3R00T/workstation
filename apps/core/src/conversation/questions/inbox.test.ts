// The owner's inbox: a worker's report lands in it once, the workspace carries it, and reading it marks it read.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ConversationInfo, Workspace } from "@workstation/protocol";
import { provenance } from "@workstation/protocol";
import { test } from "vitest";
import { scheduleItem } from "../../agent/builtins/kernel.ts";
import { silentLogger } from "../../base/logging/logger.ts";
import { startCore } from "../../core.ts";
import { signIn, until } from "../../testing/helpers.ts";

test("a schedule's run is listed under the schedule's name", () => {
  const from = provenance(
    { kind: "schedule", id: "s1", name: "Morning check" },
    "schedule",
  );
  assert.deepEqual(scheduleItem(4, "Check the build", from), {
    kind: "schedule",
    conversationId: 4,
    title: "Morning check",
    text: "Check the build",
  });
});

test("a background agent's report lands in the inbox, and reading marks it read", async () => {
  const home = await mkdtemp(join(tmpdir(), "workstation-inbox-test-"));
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
    const request = async <T>(method: string, path: string, body?: unknown) =>
      (await (
        await fetch(`${core.url}${path}`, {
          method,
          headers: {
            cookie,
            origin: core.url,
            "content-type": "application/json",
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        })
      ).json()) as T;
    const workspace = () => request<Workspace>("GET", "/api/workspace");
    assert.equal((await workspace()).inbox, undefined);
    const id = (
      await request<ConversationInfo>("POST", "/api/conversations", {})
    ).id;
    await request("PUT", `/api/conversations/${id}/tools`, {
      tools: { agent: true },
    });
    await request("POST", `/api/conversations/${id}/messages`, {
      clientId: randomUUID(),
      text: "in the background give a short note on owls",
    });
    const item = await until(
      async () => (await workspace()).inbox?.[0],
      30_000,
      "the inbox item",
    );
    assert.equal(item.kind, "worker_report");
    assert.equal(item.conversationId, id);
    assert.equal(item.outcome, "answered");
    assert.match(item.text, /Short answer to/);
    assert.equal(item.read, undefined);
    assert.equal((await workspace()).inbox?.length, 1);
    await request("POST", "/api/inbox/read", { ids: [item.id] });
    assert.equal((await workspace()).inbox?.[0]?.read, true);
  } finally {
    await core.close();
    await rm(home, { recursive: true, force: true });
  }
});
