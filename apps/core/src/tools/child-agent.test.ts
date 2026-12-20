// What a child's run reports to the agent that started it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { hasOpenQuestions, reportOf } from "./child-agent.ts";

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
