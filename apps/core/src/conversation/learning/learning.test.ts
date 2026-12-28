// The review of past work: what is counted, and the changes it proposes, which only the owner makes and can undo.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type {
  ConversationInfo,
  Item,
  Learning,
  Proposal,
} from "@workstation/protocol";
import { test } from "vitest";
import { admin } from "../../agent/builtins/admin/ops.ts";
import { allItems, until } from "../../testing/helpers.ts";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../testing/scripted-core.ts";
import {
  countOf,
  type Moment,
  requestsIn,
  requestsToJudge,
  signalsIn,
} from "./learning.ts";
import { ownerAsked } from "./proposals.ts";

const at = (text: string, conversation: number, tool?: string): Moment => ({
  text,
  conversation,
  at: conversation,
  tool,
});

test("a correction counts from the second time, a failure from the third", () => {
  const said = [
    at("No, use pnpm, never npm.", 1),
    at("I told you: use pnpm instead of npm here", 2),
    at("Please add a login page", 3),
    at("No, make the header blue", 4),
  ];
  const failed = [
    at("pnpm test --port 41", 1, "bash"),
    at("pnpm test --port 42", 1, "bash"),
    at("pnpm test --port 43", 2, "bash"),
    at("ls", 2, "bash"),
  ];
  const signals = signalsIn(said, failed);
  assert.deepEqual(
    signals.map(({ kind, times, conversations }) => [
      kind,
      times,
      conversations,
    ]),
    [
      ["failure", 3, 2],
      ["correction", 2, 2],
    ],
  );
  const [failure, correction] = signals;
  assert.ok(failure && correction);
  assert.equal(countOf(failure, failed), 3);
  assert.equal(countOf(correction, said), 2);
});

const say = async (s: ScriptedCore, text: string) => {
  const { id } = (
    await s.request<ConversationInfo>("POST", "/api/conversations", {
      message: { clientId: randomUUID(), text },
    })
  ).body;
  await until(async () =>
    (await allItems(s.core.url, s.cookie, 20, id)).some(
      (item) => item.kind === "assistant",
    )
      ? true
      : undefined,
  );
};

const set = async (s: ScriptedCore, values: Record<string, unknown>) => {
  const { revision } = (
    await s.request<{ revision: string }>("GET", "/api/preferences")
  ).body;
  await s.request("PATCH", "/api/preferences", { revision, set: values });
};

const decide = (s: ScriptedCore, id: string, decision: string) =>
  s.request<Proposal>("POST", `/api/proposals/${id}`, { decision });

test("a review proposes changes and makes none; each is made on a yes, measured, and can be undone", async () => {
  const s = await scriptedCore();
  try {
    const folder = join(s.core.data.root, "skills", "tidy");
    const file = join(folder, "SKILL.md");
    const skill =
      "---\nname: tidy\ndescription: Tidy up.\n---\n\nRun npm test.\n";
    await mkdir(folder, { recursive: true });
    await writeFile(file, skill);
    await set(s, { "learning.model": "stub/stub-1" });
    await say(s, "No, use pnpm, never npm.");
    // The scripted model answers what the last conversation says; F2 is the skill, after Athena's own instructions.
    await say(
      s,
      `I told you to use pnpm, not npm. reply with: ${JSON.stringify([
        {
          do: "change",
          file: "F2",
          replace: "Run npm test.",
          with: "Run pnpm test.",
          reason: "Corrected twice.",
          signal: "S1",
        },
        {
          do: "note",
          scope: "global",
          text: "Use pnpm.",
          reason: "Holds everywhere.",
          signal: "S1",
        },
        {
          do: "change",
          file: "F2",
          replace: "Not in the file",
          with: "x",
          reason: "Cannot be done.",
        },
      ])}`,
    );
    const { coordinator } = await s.workspace();
    const review = async () =>
      (await s.tool(coordinator, "admin_review", { action: "work" })).text;
    assert.match(await review(), /proposed 2 changes/);
    assert.equal(await readFile(file, "utf8"), skill);
    const proposals = (await s.workspace()).proposals ?? [];
    const edit = proposals.find((item) => item.edit?.kind === "skill");
    const line = proposals.find((item) => item.note !== undefined);
    assert.ok(edit && line);
    assert.equal(edit.because?.times, 2);

    assert.equal((await decide(s, edit.id, "approve")).body.state, "applied");
    assert.match(await readFile(file, "utf8"), /pnpm test/);
    assert.equal((await decide(s, line.id, "approve")).body.state, "applied");
    const told = async () =>
      ((await s.workspace()).notes ?? []).map((note) => note.text);
    assert.deepEqual(await told(), ["Use pnpm."]);
    const { learned, using } = (
      await s.request<Learning>("GET", "/api/learning")
    ).body;
    assert.equal(using, "stub/stub-1");
    assert.equal(learned.length, 2);
    assert.deepEqual(learned[0]?.effect, { before: 2, since: 0, days: 0 });
    // Athena reads the same.
    const all = await s.tool(coordinator, "admin_review", {
      action: "list",
      all: true,
    });
    assert.match(all.text, /applied: add note.*Use pnpm/);
    assert.match(all.text, /Came up 2 times before it, 0 since/);

    assert.equal((await decide(s, edit.id, "undo")).body.state, "reverted");
    assert.equal(await readFile(file, "utf8"), skill);
    await decide(s, line.id, "undo");
    assert.deepEqual(await told(), []);
    assert.equal((await decide(s, line.id, "undo")).status, 409);

    // Athena undoes one when the owner asks, once, and the record stays.
    assert.ok(admin.ops);
    const { proposals: host } = admin.ops.host;
    const kept = await host.applyNow({
      target: "notes.md",
      note: { scope: "global", action: "add", text: "Likes tea." },
      reason: "Said so.",
    });
    assert.ok(kept);
    const undo = (id: string) =>
      s.tool(coordinator, "admin_review", { action: "undo", id });
    assert.deepEqual(await told(), ["Likes tea."]);
    assert.match((await undo(kept.id)).text, /Undone.*\n.*reverted: add note/);
    assert.deepEqual(await told(), []);
    assert.equal((await undo(kept.id)).isError, true);
    const listed = await s.tool(coordinator, "admin_review", {
      action: "list",
      all: true,
    });
    assert.match(listed.text, /reverted: add note.*Likes tea/);
    // One that waits for the owner's yes is not decided this way.
    const open = await host.propose({
      target: "notes.md",
      note: { scope: "global", action: "add", text: "Likes coffee." },
      reason: "Said so.",
    });
    assert.match((await undo(open?.id ?? "")).text, /this one is pending/);

    // Nothing was said since: nothing is asked.
    assert.match(await review(), /proposed nothing new/);

    // One from when there were instructions for every agent says why it can no longer be made.
    assert.ok(admin.ops);
    const old = await admin.ops.host.proposals.propose({
      target: "every agent",
      edit: { kind: "instructions", name: "every agent", after: "Be brief." },
      reason: "Corrected twice.",
    });
    const failed = (await decide(s, old?.id ?? "", "approve")).body;
    assert.equal(failed.state, "failed");
    assert.match(failed.error ?? "", /Ask your coordinator/);
  } finally {
    await s.close();
  }
});

test("only the owner's own newest message asks for an undo", () => {
  const text = { text: "Undo it", truncated: false, length: 7 };
  const owner: Item = { kind: "user", id: 1, text };
  const peer: Item = {
    kind: "user",
    id: 2,
    text,
    from: { source: { kind: "agent" }, trust: "peer", wake: "worker_message" },
  };
  const report: Item = {
    kind: "note",
    id: 3,
    entryKind: "workstation.project-update",
    text: "Done",
    projectUpdate: {
      project: "Site",
      conversationId: 9,
      outcome: "done",
      task: "Header",
      summary: "Undo it",
    },
  };
  assert.equal(ownerAsked([peer, owner]), true);
  assert.equal(ownerAsked([owner, peer]), false);
  assert.equal(ownerAsked([owner, report]), false);
  assert.equal(ownerAsked([]), false);
});

test("the same request in three conversations is one; chat and what names a skill are not", () => {
  const weekly = (id: number, more = "") =>
    at(`Write the weekly sales report for the team${more}`, id);
  assert.equal(requestsIn([weekly(1), weekly(1), weekly(2)]).length, 0);
  const [found] = requestsIn([weekly(1), weekly(2, ", please"), weekly(3)]);
  assert.equal(found?.signal.conversations, 3);
  assert.equal(found?.last.conversation, 3);
  for (const text of [
    "go ahead",
    "yes, do it please",
    "$report weekly sales team",
  ])
    assert.deepEqual(requestsIn([1, 2, 3].map((id) => at(text, id))), []);
});

test("a model finds the same request in other words, and tells apart what only sounds the same", () => {
  const reworded = [
    at("Write the weekly sales report for the team", 1),
    at("Put together the sales numbers for the team", 2),
    at("The team needs its sales figures again", 3),
  ];
  assert.equal(requestsIn(reworded).length, 0);
  const ask = requestsToJudge(reworded);
  assert.ok(ask);
  assert.deepEqual(Object.keys(ask.questions), ["B1", "B2"]);
  assert.match(ask.about, /^A1: Write the weekly/m);
  const answers = (...yes: boolean[]) =>
    Object.fromEntries(
      yes.map((answer, n) => [`B${n + 1}`, { type: "bool" as const, answer }]),
    );
  assert.equal(ask.answered(answers(true, true))[0]?.signal.conversations, 3);
  assert.equal(ask.answered(answers(true, false)).length, 0);
  // Nothing that may repeat: no model is asked.
  assert.equal(requestsToJudge(reworded.slice(0, 2)), undefined);
});

test("one offer at a time, and what is turned down for good does not come back", async () => {
  const s = await scriptedCore();
  try {
    assert.ok(admin.ops);
    const { offers } = admin.ops.host;
    const ask = "Write the weekly sales report for the team";
    for (let n = 0; n < 2; n++) await say(s, ask);
    assert.equal(await offers.offer(), undefined);
    await say(s, ask);
    const offer = await offers.offer();
    assert.match(offer?.offer ?? "", /weekly sales report/);
    assert.equal(offer?.because?.times, 3);
    assert.equal(await offers.offer(), undefined);
    assert.ok(offer);
    assert.equal((await decide(s, offer.id, "never")).body.never, true);
    await admin.ops.host.store.update(async (state) => ({
      ...state,
      proposals: state.proposals?.map((item) => ({ ...item, createdAt: 1 })),
    }));
    assert.equal(await offers.offer(), undefined);
  } finally {
    await s.close();
  }
});
