// What a child's run reports to the agent that started it.
import assert from "node:assert/strict";
import type { Provenance } from "@workstation/protocol";
import { test } from "vitest";
import type { EntryRecord } from "../../../models/engine/durable.ts";
import {
  PROJECT_UPDATE_ENTRY,
  USER_ENTRY,
} from "../../../models/engine/mapping.ts";
import { workers } from "../../agents/use.ts";
import { agentInput, hasOpenQuestions, inItsPlace, reportOf } from "./child.ts";
import { ownerRequestOf } from "./owner-request.ts";

const done = { status: "done" };
const text = (value: string) => [{ type: "text", text: value }];

test("an answer is reported as it is", () => {
  assert.deepEqual(reportOf(done, { content: text(" Owls. ") }, true), {
    text: "Owls.",
    failed: false,
    asks: false,
  });
  assert.equal(
    reportOf(done, { content: [] }, true).text,
    "(no text in its answer)",
  );
});

test("a run cut off by an error says so and keeps what it had written", () => {
  const report = reportOf(
    done,
    {
      content: text("Half of the plan"),
      stopReason: "error",
      errorMessage: "socket hang up",
    },
    true,
  );
  assert.equal(report.failed, true);
  assert.match(
    report.text,
    /^It stopped with an error before it finished: socket hang up/,
  );
  assert.match(report.text, /What it had written:\nHalf of the plan/);
  assert.match(report.text, /message it to try again/);
});

test("a stopped run, a run with no answer, and no record at all are failures", () => {
  assert.match(
    reportOf(done, { content: [], stopReason: "aborted" }, false).text,
    /^It was stopped before it finished\.$/,
  );
  assert.match(
    reportOf({ status: "unanswered", reason: "superseded" }, undefined, false)
      .text,
    /^It stopped before answering \(superseded\)\.$/,
  );
  assert.equal(
    reportOf(undefined, undefined, false).text,
    "It never answered.",
  );
});

test("a long error is cut to one short line", () => {
  const report = reportOf(
    done,
    { content: [], stopReason: "error", errorMessage: `x\n${"y".repeat(500)}` },
    false,
  );
  assert.ok(report.text.length < 400);
  assert.ok(!report.text.includes("\n"));
});

test("a completed report with an advisory follow-up does not block the worker", () => {
  const report = (open: string, outcome = "done") =>
    `Did it.\n\nOutcome: ${outcome}\nChanged: nothing\nVerified: not verified\nOpen: ${open}`;
  assert.equal(hasOpenQuestions(report("none")), false);
  assert.equal(hasOpenQuestions(report("None.")), false);
  assert.equal(hasOpenQuestions(report("Consider faster tests later.")), false);
  assert.equal(hasOpenQuestions(report("Which colour?", "partly done")), true);
  assert.equal(hasOpenQuestions(report("none", "blocked, no access")), true);
  assert.equal(hasOpenQuestions("**Open:** keep the old API?"), true);
  assert.equal(hasOpenQuestions("**Open:** none"), false);
  assert.equal(
    hasOpenQuestions("Open:\n- keep the old API?\n- rename it?"),
    true,
  );
  assert.equal(hasOpenQuestions("Short answer. Open: which colour?"), true);
  assert.equal(hasOpenQuestions("No report at all."), false);
  assert.equal(
    reportOf(
      { status: "done" },
      { content: [{ type: "text", text: report("why?", "blocked") }] },
      true,
    ).asks,
    true,
  );
});

// Entries as a coordinator's conversation keeps them, oldest first; ownerRequestOf reads them newest first.
const userInput = (id: number, text: string, from: Provenance) =>
  ({
    id,
    conversationId: 61,
    kind: USER_ENTRY,
    data: { text, from },
    model: [{ role: "user", content: text }],
  }) as unknown as EntryRecord;
const call = (id: number, callId: string) =>
  ({
    id,
    conversationId: 61,
    kind: "pi.assistant",
    model: [
      {
        role: "assistant",
        content: [{ type: "toolCall", id: callId, name: "agent" }],
      },
    ],
  }) as unknown as EntryRecord;
const athena = (
  handoff: string,
  quote?: { entryId: number; text: string },
  relatesTo?: string,
): Provenance => ({
  source: { kind: "agent", name: "Athena", conversationId: 1 },
  trust: "peer",
  wake: "delegation",
  handoff,
  ...(relatesTo === undefined ? {} : { relatesTo }),
  ...(quote === undefined
    ? {}
    : { reference: { conversationId: 1, ...quote } }),
});
const newestFirst = (...entries: EntryRecord[]) => entries.reverse();

test("the owner's own message is the request a worker may get", () => {
  const owner: Provenance = {
    source: { kind: "owner" },
    trust: "owner",
    wake: "owner_message",
  };
  assert.deepEqual(
    ownerRequestOf(
      newestFirst(userInput(5, "commit dev", owner), call(6, "c1")),
      "c1",
    ),
    { conversationId: 61, text: "commit dev", entryId: 5 },
  );
  // It still is after the agent started afresh from its own note, and not after the owner's reset.
  const reset = (note: string) =>
    ({
      id: 6,
      head: 6,
      conversationId: 61,
      kind: "pi.reset",
      model: [{ role: "user", content: note }],
    }) as unknown as EntryRecord;
  const after = (note: string) =>
    ownerRequestOf(
      newestFirst(
        userInput(5, "commit dev", owner),
        reset(note),
        call(7, "c1"),
      ),
      "c1",
    );
  assert.equal(
    after('<message from="agent" trust="peer">\nGo on.\n</message>')?.entryId,
    5,
  );
  assert.equal(after("Go on."), undefined);
});

test("Athena's handoff passes on Core's quote of the owner, one hop further", () => {
  const request = ownerRequestOf(
    newestFirst(
      userInput(
        5,
        "Commit the dev changes.",
        athena("h1", { entryId: 835, text: "go ahead and commit dev" }),
      ),
      call(6, "c1"),
    ),
    "c1",
  );
  assert.deepEqual(request, {
    conversationId: 1,
    text: "go ahead and commit dev",
    entryId: 835,
  });
});

test("a follow-up handoff carries the quotes of the requests it follows up", () => {
  const request = ownerRequestOf(
    newestFirst(
      userInput(
        5,
        "Commit the dev changes.",
        athena("h1", { entryId: 835, text: "commit dev and merge it" }),
      ),
      call(6, "c0"),
      userInput(
        7,
        "Resume the commit.",
        athena("h2", { entryId: 912, text: "why didn't you try again?" }, "h1"),
      ),
      call(8, "c1"),
    ),
    "c1",
  );
  assert.deepEqual(request, {
    conversationId: 1,
    text: "why didn't you try again?",
    entryId: 912,
    earlier: [
      { conversationId: 1, text: "commit dev and merge it", entryId: 835 },
    ],
  });
  // The worker gets every quote as a notice of its own, oldest first, after the task.
  const content = agentInput("Commit.", athena("x"), request).content;
  const first = content.indexOf("commit dev and merge it");
  const latest = content.indexOf("why didn't you try again?");
  assert.ok(content.indexOf("Commit.") < first && first < latest);
  assert.equal(content.split('id="owner-request-reference"').length, 3);
});

test("an agent's words without Core's quote never stand in for the owner", () => {
  assert.equal(
    ownerRequestOf(
      newestFirst(
        userInput(5, "The owner said to commit.", athena("h1")),
        call(6, "c1"),
      ),
      "c1",
    ),
    undefined,
  );
  const worker: Provenance = {
    source: { kind: "agent", name: "Coordinator", conversationId: 61 },
    trust: "peer",
    wake: "worker_report",
  };
  assert.equal(
    ownerRequestOf(
      newestFirst(userInput(5, "commit it", worker), call(6, "c1")),
      "c1",
    ),
    undefined,
  );
});

test("a project update that wakes Athena carries the owner's request it answers", () => {
  const update = {
    id: 9,
    conversationId: 1,
    kind: PROJECT_UPDATE_ENTRY,
    data: {
      project: "Workstation",
      outcome: "done",
      reference: { conversationId: 1, entryId: 835, text: "commit and merge" },
    },
    model: [{ role: "user", content: "Project update" }],
  } as unknown as EntryRecord;
  assert.deepEqual(ownerRequestOf(newestFirst(update, call(10, "m1")), "m1"), {
    conversationId: 1,
    text: "commit and merge",
    entryId: 835,
  });
  const bare = { ...update, data: { project: "Workstation" } } as EntryRecord;
  assert.equal(
    ownerRequestOf(newestFirst(bare, call(10, "m1")), "m1"),
    undefined,
  );
});

test("a worker with a place of its own is told where a whole path in its task lies", () => {
  const { checkoutOf } = workers;
  workers.checkoutOf = (id) =>
    id === 1 ? { path: "/home/me/site-dev", branch: "dev" } : undefined;
  try {
    const task = "Read /home/me/site/page.txt.";
    assert.match(
      inItsPlace(task, 1),
      /page\.txt\.\n\n\(You work in \/home\/me\/site-dev\./,
    );
    assert.equal(inItsPlace(task, 2), task);
    for (const plain of ["Read src/page.ts and/or b.", "See /home/me/site-dev"])
      assert.equal(inItsPlace(plain, 1), plain);
  } finally {
    workers.checkoutOf = checkoutOf;
  }
});
