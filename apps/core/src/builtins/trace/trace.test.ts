// A run's steps, over HTTP and through the `trace` tool, and who may look at whose.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { RunTrace, Workspace } from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import { until } from "../../testing/helpers.ts";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../testing/scripted-core.ts";

let s: ScriptedCore;
beforeAll(async () => {
  s = await scriptedCore();
});
afterAll(() => s.close());

const chat = async () =>
  (await s.request<{ id: number }>("POST", "/api/conversations", {})).body.id;

const trace = async (id: number, query = "") =>
  (await s.request<RunTrace>("GET", `/api/conversations/${id}/trace${query}`))
    .body;

const idle = (id: number) =>
  until(async () =>
    (
      await s.request<Workspace>("GET", "/api/workspace")
    ).body.conversations.some((item) => item.id === id && !item.busy)
      ? true
      : undefined,
  );

test("a run's steps have times, tokens and sizes", async () => {
  const id = await chat();
  await s.tool(id, "abilities", { query: "schedule" });
  await s.tool(id, "schedule", { action: "list" });
  await idle(id);
  const first = await trace(id);
  assert.equal(first.conversationId, id);
  assert.match(first.text, /call the tool schedule/);
  assert.deepEqual(
    first.steps.map((step) => step.kind),
    ["model", "tool", "model"],
  );
  const [asked, called, answered] = first.steps;
  assert.ok((asked?.input ?? 0) > 0 && (answered?.output ?? 0) > 0);
  assert.equal(called?.name, "schedule");
  assert.equal(called?.text, '{"action":"list"}');
  assert.ok((called?.size ?? 0) > 0);
  assert.ok(called?.ms !== undefined);
  // In order, and inside the run.
  assert.ok((asked?.at ?? 0) <= (called?.at ?? 0));
  assert.ok((called?.at ?? 0) <= (answered?.at ?? 0));
  assert.ok((answered?.at ?? 0) <= first.at + first.ms);

  // A failed call says why, and an older run is found by its message, by the one before, and by time.
  await s.tool(id, "schedule", { action: "cancel", id: "none" });
  await idle(id);
  const second = await trace(id);
  assert.equal(second.previous, first.id);
  assert.match(second.steps[1]?.error ?? "", /No such schedule/);
  assert.equal((await trace(id, `?entry=${second.previous}`)).id, first.id);
  assert.equal((await trace(id, `?at=${second.at - 1}`)).id, first.id);
});

test("an agent reads its own runs, its steps and what failed, not another's", async () => {
  const id = await chat();
  const other = await chat();
  await s.tool(id, "schedule", { action: "cancel", id: "none" });
  const runs = await s.tool(id, "trace", { action: "runs" });
  const run = /run (\d+) .*1 failed/.exec(runs.text)?.[1];
  assert.ok(run, runs.text);
  const steps = await s.tool(id, "trace", { action: "run", id: Number(run) });
  assert.match(steps.text, /Failed: No such schedule/);
  assert.match(steps.text, /gave \d+ characters/);
  const denied = await s.tool(id, "trace", {
    action: "runs",
    conversation: other,
  });
  assert.equal(denied.isError, true);
  assert.equal(
    (await s.tool(id, "trace", { action: "errors" })).text,
    "Nothing failed.",
  );
});

test("Athena sees every conversation, and a missing one is not found", async () => {
  const { coordinator } = (await s.request<Workspace>("GET", "/api/workspace"))
    .body;
  const id = await chat();
  await s.request("POST", `/api/conversations/${id}/messages`, {
    clientId: randomUUID(),
    text: "reply with: hello",
  });
  await idle(id);
  const seen = await s.tool(coordinator, "trace", {
    action: "runs",
    conversation: id,
  });
  assert.match(seen.text, /^run \d+/);
  const activity = await until(async () => {
    const { text } = await s.tool(coordinator, "trace", { action: "activity" });
    return text.includes(`conversation ${id} `) ? text : undefined;
  });
  assert.match(activity, /answered/);
  assert.equal(
    (await s.request("GET", "/api/conversations/99999/trace")).status,
    404,
  );
});
