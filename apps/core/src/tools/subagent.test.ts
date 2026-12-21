// `subagent` and the task graph: a child conversation owned by the call answers, the parent reads its answer, and
// the workspace lists the live tasks, which can be stopped.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import type {
  ConversationInfo,
  Item,
  Page,
  SubagentList,
  Workspace,
} from "@workstation/protocol";
import { type RunningCore, startCore } from "../core.ts";
import { silentLogger } from "../logging/logger.ts";
import { allItems, EventStream, signIn, until } from "../testing/helpers.ts";

describe("subagents and the task graph", () => {
  let home: string;
  let core: RunningCore;
  let cookie: string;

  const request = async <T>(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<{ status: number; body: T }> => {
    const response = await fetch(`${core.url}${path}`, {
      method,
      headers: {
        cookie,
        origin: core.url,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: (await response.json()) as T };
  };
  const withSubagents = async (): Promise<number> => {
    const id = (
      await request<ConversationInfo>("POST", "/api/conversations", {})
    ).body.id;
    const switched = await request("PUT", `/api/conversations/${id}/tools`, {
      tools: { agent: true },
    });
    assert.equal(switched.status, 200);
    return id;
  };
  const sendTo = (id: number, text: string) =>
    request("POST", `/api/conversations/${id}/messages`, {
      clientId: randomUUID(),
      text,
    });
  const subagentResult = (id: number) =>
    until(
      async () =>
        (await allItems(core.url, cookie, 100, id)).find(
          (item): item is Extract<Item, { kind: "toolResult" }> =>
            item.kind === "toolResult" && item.name === "agent",
        ),
      30_000,
      "the subagent's result",
    );

  before(async () => {
    home = await mkdtemp(join(tmpdir(), "workstation-subagent-test-"));
    core = await startCore({
      scripted: true,
      home,
      port: 0,
      stubTokensPerSecond: 300,
      stubToolLineDelayMs: 0,
      log: silentLogger,
    });
    cookie = await signIn(core.url, core.home.token);
  });

  after(async () => {
    await core.close();
    await rm(home, { recursive: true, force: true });
  });

  test("the parent reads the subagent's answer", async () => {
    const id = await withSubagents();
    const events = await EventStream.open(core.url, cookie);
    try {
      await sendTo(id, "delegate a short sum of two numbers");
      // While the child works, the workspace lists the call that owns it.
      const owning = await events.next(
        "workspace",
        (event) =>
          event.workspace.tasks?.some(
            (task) =>
              task.conversationId === id && task.conversations.length > 0,
          ) ?? false,
        30_000,
      );
      const call = owning.workspace.tasks?.find(
        (task) => task.conversationId === id && task.conversations.length > 0,
      );
      assert.ok(call !== undefined);
      const result = await subagentResult(id);
      assert.equal(result.isError, false);
      assert.match(
        result.output.text,
        /^Short answer to: a short sum of two numbers/,
      );
      await events.next(
        "workspace",
        (event) =>
          !(event.workspace.tasks ?? []).some(
            (task) => task.conversationId === id,
          ),
        30_000,
        events.events.indexOf(owning),
      );
    } finally {
      await events.close();
    }
  });

  test("the parent lists its subagents and reads their transcripts, read-only", async () => {
    const id = await withSubagents();
    await sendTo(id, "delegate a short note on herons");
    await subagentResult(id);
    const listed = await request<SubagentList>(
      "GET",
      `/api/conversations/${id}/agents`,
    );
    assert.equal(listed.status, 200);
    const [agent] = listed.body.agents;
    assert.ok(agent !== undefined);
    assert.match(agent.task, /a short note on herons/);
    assert.equal(agent.running, false);
    const page = await request<Page>("GET", `/api/agents/${agent.id}/messages`);
    assert.equal(page.status, 200);
    assert.ok(page.body.items.some((item) => item.kind === "assistant"));
    // A child is not a conversation of the list, and only children are served as agents.
    const workspace = await request<Workspace>("GET", "/api/workspace");
    assert.ok(
      !workspace.body.conversations.some((item) => item.id === agent.id),
    );
    const notChild = await request("GET", `/api/agents/${id}/messages`);
    assert.equal(notChild.status, 404);
    const send = await request("POST", `/api/agents/${agent.id}/messages`, {
      clientId: randomUUID(),
      text: "hello",
    });
    assert.equal(send.status, 404);
  });

  test("stopping the call stops the subagent", async () => {
    const id = await withSubagents();
    const events = await EventStream.open(core.url, cookie);
    try {
      await sendTo(id, "delegate write a long essay");
      const owning = await events.next(
        "workspace",
        (event) =>
          event.workspace.tasks?.some(
            (task) =>
              task.conversationId === id && task.conversations.length > 0,
          ) ?? false,
        30_000,
      );
      const call = owning.workspace.tasks?.find(
        (task) => task.conversationId === id && task.conversations.length > 0,
      );
      assert.ok(call !== undefined);
      const child = call.conversations[0];
      // The child's own work shows too.
      await events.next(
        "workspace",
        (event) =>
          event.workspace.tasks?.some(
            (task) => task.conversationId === child,
          ) ?? false,
        30_000,
      );
      const from = events.events.length;
      const stopped = await request("POST", `/api/tasks/${call.id}/stop`);
      assert.equal(stopped.status, 200);
      await events.next(
        "workspace",
        (event) =>
          !(event.workspace.tasks ?? []).some(
            (task) => task.conversationId === child || task.id === call.id,
          ),
        30_000,
        from,
      );
      const missing = await request("POST", `/api/tasks/${call.id}/stop`);
      assert.equal(missing.status, 404);
    } finally {
      await events.close();
    }
  });

  test("a background agent works while the parent is idle, reports back, and stops", async () => {
    const id = (
      await request<ConversationInfo>("POST", "/api/conversations", {})
    ).body.id;
    await request("PUT", `/api/conversations/${id}/tools`, {
      tools: { agent: true },
    });
    await sendTo(id, "in the background give a short note on owls");
    // Its answer comes back to the parent as a message, and the parent answers it.
    const reported = await until(
      async () => {
        const items = await allItems(core.url, cookie, 100, id);
        const at = items.findIndex(
          (item) =>
            item.kind === "user" &&
            /^Background agent \d+ answered:/.test(item.text.text),
        );
        return at !== -1 && items[at + 1]?.kind === "assistant"
          ? items[at]
          : undefined;
      },
      30_000,
      "the report",
    );
    assert.ok(
      reported.kind === "user" &&
        /Short answer to: give a short note on owls/.test(reported.text.text),
    );
    const agentId = Number(
      /^Background agent (\d+)/.exec(
        reported.kind === "user" ? reported.text.text : "",
      )?.[1],
    );
    // The panel lists it as a background agent.
    const listed = await request<SubagentList>(
      "GET",
      `/api/conversations/${id}/agents`,
    );
    const agent = listed.body.agents.find((item) => item.taskId === agentId);
    assert.equal(agent?.background, true);
    // It answered, so it no longer runs, though it stays open to a message until it is stopped.
    assert.equal(agent?.running, false);
    assert.equal(
      (await request<Workspace>("GET", "/api/workspace")).body.tasks?.some(
        (task) => task.id === agentId,
      ),
      true,
    );
    // The tool lists it as idle, then stops it; the anchor and its child end.
    await sendTo(id, "list agents");
    const list = await until(
      async () =>
        (await allItems(core.url, cookie, 100, id)).find(
          (item): item is Extract<Item, { kind: "toolResult" }> =>
            item.kind === "toolResult" &&
            item.name === "agent" &&
            item.output.text.startsWith(`${agentId}:`),
        ),
      30_000,
      "the list",
    );
    assert.match(list.output.text, new RegExp(`^${agentId}: idle · `));
    await sendTo(id, `stop agent ${agentId}`);
    await until(
      async () =>
        (await request<Workspace>("GET", "/api/workspace")).body.tasks?.some(
          (task) => task.id === agentId,
        )
          ? undefined
          : true,
      30_000,
      "the agent stopped",
    );
  });

  test("a subagent that fails says why, not just that it has no answer", async () => {
    const id = await withSubagents();
    await sendTo(id, "delegate fail with an error");
    const result = await subagentResult(id);
    assert.equal(result.isError, true);
    assert.match(
      result.output.text,
      /^The subagent did not finish\. It stopped with an error before it finished: 400:/,
    );
  });

  test("a background agent that fails reports why, and that it can be messaged again", async () => {
    const id = (
      await request<ConversationInfo>("POST", "/api/conversations", {})
    ).body.id;
    await request("PUT", `/api/conversations/${id}/tools`, {
      tools: { agent: true },
    });
    await sendTo(id, "in the background fail with an error");
    const reported = await until(
      async () =>
        (await allItems(core.url, cookie, 100, id)).find(
          (item) =>
            item.kind === "user" &&
            /^Background agent \d+ stopped without finishing:/.test(
              item.text.text,
            ),
        ),
      30_000,
      "the failure report",
    );
    assert.ok(reported.kind === "user");
    assert.match(reported.text.text, /stopped with an error/);
    assert.match(reported.text.text, /message it to try again/);
  });

  test("waiting for a background agent takes its answer here instead of a report", async () => {
    const id = (
      await request<ConversationInfo>("POST", "/api/conversations", {})
    ).body.id;
    await request("PUT", `/api/conversations/${id}/tools`, {
      tools: { agent: true },
    });
    await sendTo(id, "in the background write a long essay");
    const started = await until(
      async () =>
        (await allItems(core.url, cookie, 100, id)).find(
          (item): item is Extract<Item, { kind: "toolResult" }> =>
            item.kind === "toolResult" && item.name === "agent",
        ),
      30_000,
      "the spawn",
    );
    const agentId = Number(
      /Background agent (\d+)/.exec(started.output.text)?.[1],
    );
    await sendTo(id, `wait for agent ${agentId}`);
    const join = await until(async () =>
      (await request<Workspace>("GET", "/api/workspace")).body.tasks?.find(
        (task) =>
          task.conversationId === id &&
          task.kind === "workstation.agent-join" &&
          task.status === "waiting",
      ),
    );
    assert.equal(join.until, undefined, "waiting has no deadline");
    const waited = await until(
      async () =>
        (await allItems(core.url, cookie, 100, id)).filter(
          (item): item is Extract<Item, { kind: "toolResult" }> =>
            item.kind === "toolResult" && item.name === "agent",
        )[1],
      30_000,
      "the wait",
    );
    assert.ok(waited.output.text.length > 200, waited.output.text);
    const idle = await until(async () => {
      const info = (
        await request<Workspace>("GET", "/api/workspace")
      ).body.conversations.find((item) => item.id === id);
      return info?.busy === false ? true : undefined;
    });
    assert.ok(idle);
    const items = await allItems(core.url, cookie, 100, id);
    assert.ok(
      !items.some(
        (item) =>
          item.kind === "user" &&
          /^Background agent \d+ answered/.test(item.text.text),
      ),
    );
    await request("POST", `/api/tasks/${agentId}/stop`);
  });

  test("stopping a wait leaves the background worker running and delivers its report", async () => {
    const id = await withSubagents();
    await sendTo(id, "in the background write a long essay");
    const started = await subagentResult(id);
    const agentId = Number(
      /Background agent (\d+)/.exec(started.output.text)?.[1],
    );
    await sendTo(id, `wait for agent ${agentId}`);
    const waiter = await until(
      async () =>
        (await request<Workspace>("GET", "/api/workspace")).body.tasks?.find(
          (task) =>
            task.conversationId === id &&
            task.kind === "workstation.agent-join" &&
            task.status === "waiting",
        )?.owner,
    );
    assert.equal(
      (await request("POST", `/api/tasks/${waiter}/stop`)).status,
      200,
    );
    const report = await until(async () =>
      (await allItems(core.url, cookie, 100, id)).find(
        (item) =>
          item.kind === "user" &&
          item.text.text.startsWith(`Background agent ${agentId} answered:`),
      ),
    );
    assert.equal(report.kind === "user" && report.from?.wake, "worker_report");
    await request("POST", `/api/tasks/${agentId}/stop`);
  });
});
