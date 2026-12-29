// Stop everything: answers, workers, commands, waits and questions end, whoever handed out work is not woken, and
// nothing starts or asks afterwards.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type {
  ConversationInfo,
  Project,
  StoppedAll,
} from "@workstation/protocol";
import { test } from "vitest";
import { until } from "../../testing/helpers.ts";
import { scriptedCore } from "../../testing/scripted-core.ts";

test("stops all there is, at once, and leaves nothing asking", async () => {
  const s = await scriptedCore({ adminMode: "full", stubTokensPerSecond: 20 });
  const create = async (title: string) =>
    (
      await s.request<ConversationInfo>("POST", "/api/conversations", {
        title,
      })
    ).body.id;
  const say = (id: number, text: string) =>
    s.request("POST", `/api/conversations/${id}/messages`, {
      text,
      clientId: randomUUID(),
    });
  try {
    const writing = await create("Writing");
    const asking = await create("Asking");
    const command = await create("Command");
    const parent = await create("Parent");
    await s.request("PUT", `/api/conversations/${parent}/tools`, {
      tools: { agent: true },
    });
    await say(writing, "Write a long essay about the sea");
    await say(writing, "And then another about the mountains");
    await say(
      asking,
      `call the tool ask_human ${JSON.stringify({ title: "Which?", kind: "confirm" })}`,
    );
    await say(
      command,
      'call the tool bash {"command":"sleep 300","background":true}',
    );
    await say(
      parent,
      'call the tool agent {"task":"Write a long essay about rivers","background":true}',
    );
    await mkdir(join(s.base, "project"), { recursive: true });
    const project = (
      await s.request<Project>("POST", "/api/projects", {
        name: "Drill",
        folders: [join(s.base, "project")],
      })
    ).body;
    await s.request("POST", `/api/projects/${project.id}/coordinator`, {});
    const athena = (await s.workspace()).coordinator;
    await s.tool(athena, "admin_delegate", {
      project: project.id,
      prompt: "Write the long page",
    });
    await until(
      async () => {
        const now = await s.workspace();
        const kinds = new Set(now.tasks?.map((task) => task.conversationId));
        return (
          (now.questions?.some((item) => item.state === "pending") &&
            [writing, asking, command, parent].every((id) => kinds.has(id)) &&
            now.tasks?.some((task) => task.kind === "workstation.command") &&
            kinds.size >= 6) ||
          undefined
        );
      },
      30_000,
      "everything under way",
    );
    const before = Date.now();
    const done = await s.request<StoppedAll>("POST", "/api/stop-everything");
    assert.equal(done.status, 200);
    assert.equal(done.body.left, 0);
    assert.ok(done.body.conversations >= 6, String(done.body.conversations));
    assert.ok(Date.now() - before < 10_000);
    const quiet = async () => {
      const now = await s.workspace();
      assert.deepEqual(now.tasks ?? [], []);
      assert.deepEqual(
        (now.questions ?? []).filter((item) => item.state !== "resolved"),
        [],
      );
      assert.equal(
        now.conversations.some((item) => item.busy),
        false,
      );
      assert.equal(
        now.conversations.some((item) => item.failure !== undefined),
        false,
      );
      assert.equal(
        now.work?.some((row) => ["running", "queued"].includes(row.state)),
        false,
      );
    };
    await quiet();
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await quiet();
    // And work goes on when asked.
    await say(writing, "reply with: back");
    await until(
      async () =>
        (await s.workspace()).tasks?.some(
          (task) => task.conversationId === writing,
        ),
      10_000,
      "a new answer",
    );
  } finally {
    await s.close();
  }
});
