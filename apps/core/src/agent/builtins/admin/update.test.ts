// An agent asks for an update of the Workstation the owner runs; only a yes on its card starts one, for the commit shown.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { QuestionInfo, Workspace } from "@workstation/protocol";
import { afterAll, beforeAll, beforeEach, test } from "vitest";
import { allItems, until } from "../../../testing/helpers.ts";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../../testing/scripted-core.ts";
import { admin } from "../lent.ts";

let s: ScriptedCore;
let athena: number;
let newest: string;
const started: string[] = [];
const merged: { update?: string; work?: string }[] = [];
/** The call that is asked for, and the tool whose results count. */
let call = 'admin_dev {"action":"update","changed":"Names wrap."}';

beforeAll(async () => {
  // Even in Full: an update is never what a mode lets through.
  s = await scriptedCore({ adminMode: "full" });
  athena = (await s.workspace()).coordinator;
});
beforeEach(() => {
  started.length = 0;
  newest = "a".repeat(40);
});
afterAll(() => s.close());

const results = async () =>
  (await allItems(s.core.url, s.cookie, 100, athena)).flatMap((item) =>
    item.kind === "toolResult" && item.name === call.split(" ")[0]
      ? [item]
      : [],
  );

/** Asks for the update and answers its card with `value`. */
async function ask(value: boolean, shown?: (question: QuestionInfo) => void) {
  const count = (await results()).length;
  await s.request("POST", `/api/conversations/${athena}/messages`, {
    clientId: randomUUID(),
    text: `call the tool ${call}`,
  });
  const waiting = await until(async () =>
    (await s.request<Workspace>("GET", "/api/workspace")).body.questions?.find(
      (item) => item.state === "pending",
    ),
  );
  shown?.(waiting);
  await s.request("POST", `/api/conversations/${athena}/answer`, {
    callId: waiting.callId,
    answer: { outcome: "answered", value },
  });
  return (await until(async () => (await results())[count])).output.text;
}

test("without an app there is nothing to update", async () => {
  const mute = await s.tool(athena, "admin_dev", { action: "update" });
  assert.match(mute.text, /Give `changed`/);
  const said = await s.tool(athena, "admin_dev", {
    action: "update",
    changed: "Names wrap.",
  });
  assert.equal(said.isError, true);
  assert.match(said.text, /runs from a folder of code/);
});

test("the card shows the commit and all it brings, and the yes is for that one", async () => {
  Object.assign(admin.ops ?? {}, {
    next: async () => ({
      commit: newest,
      branch: "dev",
      subjects: Array.from({ length: 80 }, (_, at) => `change ${at}`),
      allows: ["A studio can play sound and record."],
      silent: ["fix: open the fence"],
    }),
    update: async (commit: string, work: string) => {
      started.push(commit);
      const row = (await s.workspace()).work?.find(({ id }) => id === work);
      assert.deepEqual([row?.state, row?.requestedBy], ["running", athena]);
    },
    merge: async (request: (typeof merged)[number]) => {
      merged.push(request);
      return "The merge started.";
    },
  });
  const said = await ask(true, ({ question }) => {
    assert.match(
      question.message ?? "",
      /newly allows:\n\n- A studio can play sound and record\.\n\nThese change [^\n]*\n\n- fix: open the fence\n/,
    );
    assert.match(question.title, /to aaaaaaa\?/);
    assert.match(
      question.message ?? "",
      /change 0\n[\s\S]*change 79\n\nIn the agent's words: Names wrap\.$/,
    );
    assert.equal(question.cardOnly, true);
    assert.deepEqual(started, []);
    // Someone commits while it waits.
    newest = "b".repeat(40);
  });
  assert.match(said, /^The owner said yes\. The update to aaaaaaa/);
  assert.deepEqual(started, ["a".repeat(40)]);
});

test("a no starts nothing", async () => {
  assert.match(await ask(false), /did not agree/);
  assert.deepEqual(started, []);
});

test("one yes is for a merge and the update to it, of the commit on the card", async () => {
  call = 'admin_dev {"action":"merge","update":true,"changed":"Names wrap."}';
  assert.match(await ask(false), /did not agree/);
  assert.equal(merged.length, 0);
  const said = await ask(true, ({ question }) => {
    assert.match(question.title, /Merge dev .* and update .* to aaaaaaa\?/);
    assert.equal(question.cardOnly, true);
    newest = "b".repeat(40);
  });
  assert.equal(said, "The owner said yes. The merge started.");
  const [asked] = merged;
  assert.equal(asked?.update, "a".repeat(40));
  // The merge begins the update itself.
  assert.deepEqual(started, []);
  const row = (await s.workspace()).work?.find(({ id }) => id === asked?.work);
  assert.equal(row?.state, "running");
});
