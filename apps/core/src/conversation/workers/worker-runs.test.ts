// How children share the machine: only so many run at once, a limit stops one with its reason, and effort is the child's own.
import assert from "node:assert/strict";
import type { ConversationInfo, SubagentList } from "@workstation/protocol";
import { afterAll, beforeAll, describe, test } from "vitest";
import { until } from "../../testing/helpers.ts";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../testing/scripted-core.ts";

describe("workers sharing the machine", () => {
  let s: ScriptedCore;
  const set = async (values: Record<string, string>) => {
    const { body } = await s.request<{ revision: string }>(
      "GET",
      "/api/preferences",
    );
    const done = await s.request("PATCH", "/api/preferences", {
      revision: body.revision,
      set: values,
    });
    assert.equal(done.status, 200);
  };
  const parent = async () => {
    const { id } = (
      await s.request<ConversationInfo>("POST", "/api/conversations", {})
    ).body;
    await s.request("PUT", `/api/conversations/${id}/tools`, {
      tools: { agent: true },
    });
    return id;
  };
  const agents = async (id: number) =>
    (await s.request<SubagentList>("GET", `/api/conversations/${id}/agents`))
      .body.agents;
  const start = (id: number, task: string, more = {}) =>
    s.tool(id, "agent", { task, background: true, ...more });

  beforeAll(async () => {
    s = await scriptedCore({
      stubTokensPerSecond: 40,
      stubToolLineDelayMs: 500,
    });
  });
  afterAll(() => s.close());

  test("one over the limit waits its turn, and stopping it there ends it", async () => {
    await set({ "agent.workersAtOnce": "1" });
    const id = await parent();
    await start(id, "write a long essay");
    await start(id, "write a long essay on owls");
    await start(id, "reply with: third");
    const seen = await until(
      async () => {
        const list = await agents(id);
        return list.length === 3 &&
          list.filter((item) => item.queued).length === 2
          ? list
          : undefined;
      },
      10_000,
      "two queued",
    );
    const [third, second, first] = seen;
    assert.equal(first?.queued, undefined);
    assert.equal(third?.queued, true);
    // The second is stopped while it waits, then the first: the third is next.
    await s.request("POST", `/api/tasks/${second?.taskId}/stop`);
    await s.request("POST", `/api/tasks/${first?.taskId}/stop`);
    await until(
      async () => {
        const now = (await agents(id)).find((item) => item.id === third?.id);
        return now?.running === false && now.queued === undefined
          ? true
          : undefined;
      },
      20_000,
      "the third answered",
    );
    await set({ "agent.workersAtOnce": "3" });
  });

  test("a child past its tokens is stopped, and its report says why", async () => {
    await set({ "agent.taskTokens": "1000" });
    await s.request("PUT", "/api/tools", { tools: { stub_report: true } });
    const id = await parent();
    // Its first step has been paid for while its tool still prints.
    const { text, isError } = await s.tool(id, "agent", {
      task: "use the report tool on owls",
    });
    assert.equal(isError, true);
    assert.match(text, /stopped at the limit of 1,000 tokens per task/);
    await set({ "agent.taskTokens": "0" });
  });

  test("the effort asked for becomes the child's, as near as its model has it", async () => {
    const id = await parent();
    const done = await s.tool(id, "agent", {
      task: "reply with: ok",
      effort: "high",
    });
    assert.equal(done.isError, false);
    const wrong = await s.tool(id, "agent", { task: "x", effort: "huge" });
    assert.equal(wrong.isError, true);
  });
});
