// One piece of work is news once: the answers of those who only had a part in it are quiet.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import {
  type ConversationInfo,
  type Item,
  type MessageSource,
  type Project,
  provenance,
  type WakeReason,
} from "@workstation/protocol";
import { test } from "vitest";
import { until } from "../../testing/helpers.ts";
import { scriptedCore } from "../../testing/scripted-core.ts";
import { reports, requestOf, waits } from "./answer-news.ts";

let id = 0;
const text = { text: "", length: 0, truncated: false };
const asked = (kind: MessageSource["kind"], wake: WakeReason): Item => ({
  kind: "user",
  id: ++id,
  text,
  from: provenance({ kind }, wake),
});
const answered = (workStartedAt: number): Item => ({
  kind: "assistant",
  id: ++id,
  blocks: [],
  stopReason: "stop",
  workStartedAt,
});

test("an answer works on the newest request, not on what is told about it", () => {
  assert.equal(requestOf([answered(1)]), undefined);
  assert.deepEqual(
    requestOf([
      asked("agent", "delegation"),
      answered(10),
      asked("owner", "owner_message"),
      answered(20),
      asked("agent", "worker_report"),
      answered(30),
    ]),
    { by: "owner", at: 20 },
  );
});

test("work that still runs holds back only the answers about it", () => {
  const request = { by: "owner", at: 20 } as const;
  assert.equal(waits(request, []), false);
  assert.equal(waits(request, [25]), true);
  // The owner asked something else while older work runs.
  assert.equal(waits(request, [15]), false);
});

test("a worker and a Lead that report are quiet, unless the owner wrote to them", () => {
  const byAgent = { by: "agent", at: 0 } as const;
  const byOwner = { by: "owner", at: 0 } as const;
  assert.equal(reports({ workerOf: 1 }, byAgent, 1), true);
  assert.equal(reports({ workerOf: 1 }, undefined, 1), true);
  assert.equal(reports({ workerOf: 1 }, byOwner, 1), false);
  assert.equal(reports({ coordinatorOf: "p" }, byAgent, 1), true);
  assert.equal(reports({ coordinatorOf: "p" }, byOwner, 1), false);
  // A conversation outside every project that Athena, here 1, gave work to.
  assert.equal(reports({ delegatedBy: 1 }, byAgent, 1), true);
  assert.equal(reports({ delegatedBy: 1 }, byOwner, 1), false);
  assert.equal(reports({ delegatedBy: 2 }, byAgent, 1), false);
  assert.equal(reports({ delegatedBy: 1, sectionId: "s" }, byAgent, 1), false);
  assert.equal(reports({}, byAgent, 1), false);
});

test("what the schedule of an agent on her team finds goes to Athena, and what others find to the owner", () => {
  const bySchedule = { by: "schedule", at: 0 } as const;
  assert.equal(reports({ delegatedBy: 1, agent: "mail" }, bySchedule, 1), true);
  assert.equal(reports({ delegatedBy: 1 }, bySchedule, 1), false);
  assert.equal(reports({ agent: "mail" }, bySchedule, 1), false);
});

test("work through Athena, a Lead and a worker is news once, when it is done", async () => {
  const s = await scriptedCore({ adminMode: "full", stubToolLineDelayMs: 10 });
  try {
    await s.request("PUT", "/api/tools", { tools: { stub_report: true } });
    const folder = join(s.base, "project");
    await mkdir(folder, { recursive: true });
    const project = (
      await s.request<Project>("POST", "/api/projects", {
        name: "Drill",
        folders: [folder],
      })
    ).body;
    const athena = (await s.workspace()).coordinator;
    /** Every answer the lists showed, by who gave it. */
    const seen = new Map<string, boolean>();
    const look = async () => {
      const { conversations } = await s.workspace();
      for (const item of conversations)
        if (item.lastAnswer !== undefined)
          seen.set(
            `${item.id === athena ? "athena" : item.workerOf === undefined ? "lead" : "worker"} ${item.lastAnswer.at}`,
            item.lastAnswer.quiet === true,
          );
      return conversations;
    };
    await s.request("POST", `/api/conversations/${athena}/messages`, {
      clientId: randomUUID(),
      text: `admin admin_delegate ${JSON.stringify({ project: project.id, prompt: "Start a worker\nin the background run the report tool" })}`,
    });
    const news = await until(
      async () => {
        await look();
        const loud = [...seen].filter(([, quiet]) => !quiet);
        return loud.length > 0 ? loud : undefined;
      },
      60_000,
      "the news",
    );
    assert.deepEqual(
      news.map(([who]) => who.split(" ")[0]),
      ["athena"],
    );
    for (const who of ["athena", "lead", "worker"])
      assert.ok(
        [...seen].some(([key, quiet]) => key.startsWith(who) && quiet),
        who,
      );
    // Written to directly, the worker answers the owner.
    const worker = (await look()).find(
      (item) => item.workerOf !== undefined,
    ) as ConversationInfo;
    await s.request("POST", `/api/conversations/${worker.id}/messages`, {
      clientId: randomUUID(),
      text: "hello",
    });
    await until(
      async () => {
        const now = (await look()).find((item) => item.id === worker.id);
        return (
          now?.lastAnswer !== undefined &&
          now.lastAnswer.at !== worker.lastAnswer?.at &&
          now.lastAnswer.quiet !== true
        );
      },
      30_000,
      "the worker's answer to the owner",
    );
  } finally {
    await s.close();
  }
});
