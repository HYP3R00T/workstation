import assert from "node:assert/strict";
import type { Item } from "@workstation/protocol";
import { test } from "vitest";
import {
  elapsedWork,
  finalAnswer,
  splitActivity,
  turns,
  workingFor,
  workTime,
} from "./work-groups.ts";

const content = { text: "text", length: 4, truncated: false };
const reply = (
  id: number,
  stopReason = "stop",
): Extract<Item, { kind: "assistant" }> => ({
  id,
  kind: "assistant",
  stopReason,
  blocks: [{ type: "text", text: content }],
});

test("only the final response stays outside the activity row", () => {
  const parts = [
    { label: "thought" },
    { label: "delegation" },
    { label: "interrupted" },
    { label: "retry" },
    { label: "response", answer: true },
  ];
  const { activity, reply } = splitActivity(parts);
  assert.deepEqual(
    activity.map((part) => part.label),
    ["thought", "delegation", "interrupted", "retry"],
  );
  assert.deepEqual(reply, [parts[4]]);
});

test("a retry shares the stopped turn and a later worker report can start its own update", () => {
  const report: Item = {
    id: 5,
    kind: "user",
    text: content,
    from: { source: { kind: "agent" }, trust: "peer", wake: "worker_report" },
  };
  const prompt: Item = { id: 1, kind: "user", text: content };
  const stopped = reply(2, "aborted");
  const retry = reply(3, "toolUse");
  const answer = reply(4);
  const update = reply(6);
  assert.deepEqual(turns([prompt, stopped, retry, answer, report, update]), [
    { kind: "item", item: prompt },
    { kind: "agent", items: [stopped, retry, answer] },
    { kind: "agent", items: [report, update] },
  ]);
  assert.equal(finalAnswer([stopped, retry]), undefined);
  assert.equal(finalAnswer([stopped, retry, answer]), answer);
});

test("elapsed time combines retries without counting a run twice or inventing old timing", () => {
  const first = {
    ...reply(2, "aborted"),
    workStartedAt: 1000,
    workFinishedAt: 70_000,
  };
  const second = {
    ...reply(3, "toolUse"),
    workStartedAt: 100_000,
    workFinishedAt: 221_000,
  };
  assert.equal(elapsedWork([first, second, { ...second, id: 4 }]), 190_000);
  assert.equal(workTime(190_000), "3m 10s");
  assert.equal(elapsedWork([reply(2)]), undefined);
});

test("the time of an answer under way goes on through its steps", () => {
  const step = (id: number, from: number, to: number, stop = "toolUse") => ({
    ...reply(id, stop),
    workStartedAt: from,
    workFinishedAt: to,
  });
  const steps = [step(2, 1000, 20_000), step(3, 20_000, 50_000)];
  assert.equal(workingFor([], [], 1000, 4000), 3000);
  assert.equal(workingFor(steps, steps, 1000, 61_000), 60_000);
  // Asked for while the answer before was written: it counts from the end of that one.
  const before = step(1, 1000, 30_000, "stop");
  assert.equal(workingFor([], [before], 1000, 32_000), 2000);
  const own = [step(4, 30_000, 40_000)];
  assert.equal(workingFor(own, [before, ...own], 1000, 45_000), 15_000);
  // Stopped, and going on later: the pause between is not work.
  const stopped = [step(5, 1000, 11_000, "aborted")];
  assert.equal(workingFor(stopped, stopped, 100_000, 105_000), 15_000);
});

test("initial and follow-up handoffs are visible once, outside activity, without changing provenance", () => {
  const from = {
    source: { kind: "agent" as const, name: "Athena", conversationId: 1 },
    trust: "peer" as const,
    wake: "delegation" as const,
    handoff: "first",
  };
  const first: Item = { id: 1, kind: "user", text: content, from };
  const follow: Item = {
    id: 3,
    kind: "user",
    text: { text: "follow-up", length: 9, truncated: false },
    from: { ...from, handoff: "second", relatesTo: "first" },
  };
  const answer = reply(2);
  const result = turns([first, answer, follow, reply(4)]);
  assert.deepEqual(result, [
    { kind: "item", item: first },
    { kind: "agent", items: [answer] },
    { kind: "item", item: follow },
    { kind: "agent", items: [reply(4)] },
  ]);
  assert.equal(first.from?.trust, "peer");
  assert.equal(follow.from?.relatesTo, "first");
});

test("what a studio sent stands above its answer, and stays the studio's", () => {
  const sent: Item = {
    id: 1,
    kind: "user",
    text: content,
    from: {
      source: { kind: "studio", id: "career", name: "Career" },
      trust: "system",
      wake: "studio_event",
    },
  };
  const answer = reply(2);
  assert.deepEqual(turns([sent, answer, { ...sent, id: 3 }]), [
    { kind: "item", item: sent },
    { kind: "agent", items: [answer] },
    { kind: "item", item: { ...sent, id: 3 } },
  ]);
});
