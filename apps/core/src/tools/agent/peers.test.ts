// Two workers of one agent: one tells the other something while it works, and both conversations show it.
import assert from "node:assert/strict";
import { test } from "node:test";
import type {
  ConversationInfo,
  Item,
  Page,
  SubagentList,
} from "@workstation/protocol";
import { until } from "../../testing/helpers.ts";
import { scriptedCore } from "../../testing/scripted-core.ts";

test("a worker messages one beside it, and only one that runs", async () => {
  const s = await scriptedCore();
  try {
    const { id } = (
      await s.request<ConversationInfo>("POST", "/api/conversations", {})
    ).body;
    await s.request("PUT", `/api/conversations/${id}/tools`, {
      tools: { agent: true },
    });
    const start = (task: string) =>
      s.tool(id, "agent", { background: true, task });
    const agents = async () =>
      (await s.request<SubagentList>("GET", `/api/conversations/${id}/agents`))
        .body.agents;
    const items = async (agent: number) =>
      (await s.request<Page>("GET", `/api/agents/${agent}/messages`)).body
        .items;
    const call = (name: string, args: object) =>
      `call the tool ${name} ${JSON.stringify(args)}`;
    await start(call("bash", { command: "sleep 4" }));
    const first = await until(
      async () => (await agents())[0]?.id,
      10_000,
      "the first worker",
    );
    await start(call("message_worker", { id: first, text: "Use port 81." }));
    const got = await until(
      async () =>
        (await items(first)).find(
          (item): item is Extract<Item, { kind: "user" }> =>
            item.kind === "user" && item.text.text === "Use port 81.",
        ),
      15_000,
      "the message in the first worker",
    );
    assert.equal(got.from?.trust, "peer");
    assert.equal(got.from?.wake, "worker_message");
    const second = (await agents())[0]?.id;
    assert.ok(second !== undefined && second !== first);
    const sent = (await items(second)).find(
      (item) => item.kind === "toolResult",
    );
    assert.ok(sent?.kind === "toolResult");
    assert.equal(sent.output.text, `Sent to worker ${first}.`);

    // Both have finished: a third finds nobody to tell.
    await until(
      async () =>
        (await agents()).every((agent) => !agent.running) ? true : undefined,
      15_000,
      "both ended",
    );
    await start(call("message_worker", { id: first, text: "Late." }));
    const third = await until(
      async () => {
        const [newest] = await agents();
        if (newest === undefined || newest.id === second) return undefined;
        return (await items(newest.id)).find(
          (item) => item.kind === "toolResult",
        );
      },
      15_000,
      "the refusal",
    );
    assert.ok(third.kind === "toolResult" && third.isError);
    assert.match(third.output.text, /No worker \d+ is running beside you/);

    // The parent, nobody's worker, does not have it.
    const own = (
      await s.request<{
        groups: { tools: { name: string; unavailable?: string }[] }[];
      }>("GET", `/api/conversations/${id}/setup`)
    ).body.groups
      .flatMap((group) => group.tools)
      .find((tool) => tool.name === "message_worker");
    assert.equal(own?.unavailable, "Only for workers");
  } finally {
    await s.close();
  }
});

test("a worker does not get a tool that is switched off", async () => {
  const s = await scriptedCore();
  try {
    const { id } = (
      await s.request<ConversationInfo>("POST", "/api/conversations", {})
    ).body;
    await s.request("PUT", `/api/conversations/${id}/tools`, {
      tools: { agent: true, bash: false },
    });
    const { text } = await s.tool(id, "agent", { task: "list your tools" });
    assert.match(text, /message_worker/);
    assert.doesNotMatch(text, /\bbash\b:|ask_human:|stub_report/);
  } finally {
    await s.close();
  }
});
