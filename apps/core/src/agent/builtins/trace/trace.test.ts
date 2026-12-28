// A run's steps, over HTTP and through the `trace` tool, and who may look at whose.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import type { RunTrace, Workspace } from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import { RunRecord } from "../../../base/storage/run-record.ts";
import { until } from "../../../testing/helpers.ts";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../../testing/scripted-core.ts";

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

test("a step that failed keeps why and what worked next, and only for whom it is near", async () => {
  const id = await chat();
  const other = await chat();
  const none = await s.tool(id, "trace", { action: "failed" });
  assert.match(none.text, /Nothing found/);
  await s.tool(id, "schedule", { action: "cancel", id: "none" });
  const alone = (await s.tool(id, "trace", { action: "failed" })).text;
  assert.match(alone, /schedule {2}failed/);
  assert.match(alone, /action: cancel/);
  assert.match(alone, /Why:\n {4}No such schedule/);
  assert.match(alone, /No later call of this tool worked/);
  assert.match(alone, /30 days: schedule 1 of 1/);
  await s.tool(id, "schedule", { action: "list" });
  assert.match(
    (await s.tool(id, "trace", { action: "failed", query: "cancel" })).text,
    /The next schedule there that worked, .* later:\n {4}action: list/,
  );
  assert.match(
    (await s.tool(other, "trace", { action: "failed" })).text,
    /in 30 days: none\.\nNothing found/,
  );
  // Nothing held it back.
  assert.match(
    (await s.tool(id, "trace", { action: "refused" })).text,
    /Nothing found/,
  );
});

test("a question is kept whole: its reasons, how it ended and how long it took", async () => {
  const id = await chat();
  const ask = async (kind: string) => {
    await s.request("POST", `/api/conversations/${id}/messages`, {
      clientId: randomUUID(),
      text: `ask me ${kind}`,
    });
    return until(
      async () =>
        (await s.workspace()).questions?.find(
          (item) => item.conversationId === id && item.state === "pending",
        )?.callId,
    );
  };
  const single = await ask("single");
  await s.request("POST", `/api/conversations/${id}/answer`, {
    callId: single,
    answer: { outcome: "answered", value: "green", note: "Like grass." },
  });
  await idle(id);
  // One that is never answered, as the work is stopped.
  await ask("confirm");
  await s.request("POST", `/api/conversations/${id}/stop`, {});
  await until(async () => {
    const db = new DatabaseSync(s.core.home.record, { readOnly: true });
    const kept = db
      .prepare("SELECT count(*) AS n FROM asked WHERE conversation = ?")
      .get(id)?.n;
    db.close();
    return kept === 2 ? true : undefined;
  });
  await idle(id);
  const { text } = await s.tool(id, "trace", { action: "asked" });
  assert.match(text, /never answered: the work stopped or went on after/);
  assert.match(text, /- Blue: Matches the links\./);
  assert.match(text, /Answer:\n {4}Green\n {2}Their note:\n {4}Like grass\./);
  assert.match(
    (await s.tool(await chat(), "trace", { action: "asked" })).text,
    /Nothing found/,
  );
});

test("a warning of Core's own can be looked up after the owner cleared it", async () => {
  const id = await chat();
  const record = new RunRecord(s.core.home.record);
  record.warn({
    ...{ at: Date.now(), kind: "extension_error" },
    ...{ message: "The hook fell over", conversationId: id },
  });
  record.close();
  await s.request("DELETE", "/api/reports");
  assert.match(
    (await s.tool(id, "trace", { action: "errors" })).text,
    /extension_error: The hook fell over/,
  );
});

test("a step the person stopped is kept as stopped", async () => {
  const id = await chat();
  await s.request("POST", `/api/conversations/${id}/messages`, {
    clientId: randomUUID(),
    text: 'call the tool bash {"command":"echo began; sleep 30"}',
  });
  await new Promise((resolve) => setTimeout(resolve, 1500));
  await s.request("POST", `/api/conversations/${id}/stop`, {});
  await idle(id);
  assert.match(
    (await s.tool(id, "trace", { action: "failed" })).text,
    /bash {2}stopped/,
  );
});
