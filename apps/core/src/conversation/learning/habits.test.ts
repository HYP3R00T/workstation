// The habits: which words count, and what an agent is told after a promise, a repeated correction and a call that
// keeps failing.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Workspace } from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import { allItems, signIn, until } from "../../testing/helpers.ts";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../testing/scripted-core.ts";
import {
  isCorrection,
  likeness,
  promiseIn,
  sameFailures,
} from "./habit-checks.ts";

test("a promise to act later, and what only sounds like one", () => {
  for (const text of [
    "Done. I'll check the build again in 20 minutes.",
    "I’ll remind you tomorrow morning.",
    "I will keep an eye on the pull request.",
    "All set.\n\n- I'll report back once it finishes.",
    "I'm going to run this every night.",
  ])
    assert.ok(promiseIn(text), text);
  for (const text of [
    "If you want, I'll check it tomorrow.",
    "Shall I check again tomorrow?",
    "I'll run the tests now.",
    "Let me know and I'll send it later.",
    "Once you merge it, I'll update the docs later.",
    "The job runs every night and will report later.",
    "```\nI'll check tomorrow\n```",
    "I'll explain: the timer fires when it is due.",
  ])
    assert.equal(promiseIn(text), undefined, text);
});

test("a correction, and whether two are about the same thing", () => {
  for (const text of [
    "No, use pnpm not npm",
    "Don't add comments to the code",
    "I told you to keep it short",
    "That's not what I asked for.",
    "Thanks. But you keep adding semicolons.\nStop adding semicolons.",
  ])
    assert.ok(isCorrection(text), text);
  for (const text of [
    "Add a page for invoices",
    "Looks good, commit it",
    "What does this do?",
  ])
    assert.equal(isCorrection(text), false, text);
  assert.ok(
    likeness("No, use pnpm not npm", "please use pnpm instead of npm!") >= 0.6,
  );
  assert.equal(likeness("don't add comments", "use pnpm not npm"), 0);
});

test("only failures of the same call count, since it last worked", () => {
  const step = (text: string, error?: string) => ({
    kind: "tool" as const,
    name: "bash",
    at: 0,
    text,
    ...(error === undefined ? {} : { error }),
  });
  const call = { name: "bash", text: "a", error: "boom" };
  assert.equal(
    sameFailures([step("a", "x"), step("b", "boom")], call).length,
    2,
  );
  assert.equal(sameFailures([step("a", "x"), step("a")], call).length, 0);
  assert.equal(sameFailures([step("c", "other")], call).length, 0);
});

let s: ScriptedCore;
let cookie: string;
beforeAll(async () => {
  s = await scriptedCore({ adminMode: "full" });
  cookie = await signIn(s.core.url, s.core.home.token);
});
afterAll(() => s.close());

const chat = async () =>
  (await s.request<{ id: number }>("POST", "/api/conversations", {})).body.id;

const say = async (id: number, text: string) => {
  const sent = await s.request("POST", `/api/conversations/${id}/messages`, {
    clientId: randomUUID(),
    text,
  });
  assert.equal(sent.status < 300, true);
  await until(async () =>
    (
      await s.request<Workspace>("GET", "/api/workspace")
    ).body.conversations.some((item) => item.id === id && !item.busy)
      ? true
      : undefined,
  );
};

/** What Core told the agent of itself in a conversation. */
const told = async (id: number) =>
  (await allItems(s.core.url, cookie, 100, id)).flatMap((item) =>
    item.kind === "user" && item.from?.source.kind === "system"
      ? [item.text.text]
      : [],
  );

const set = (values: Record<string, unknown>) =>
  s.request<{ revision: number }>("GET", "/api/preferences").then(({ body }) =>
    s.request("PATCH", "/api/preferences", {
      revision: body.revision,
      set: values,
    }),
  );

test("an answer that promises something is followed by an offer to schedule it, once", async () => {
  const id = await chat();
  await say(id, "reply with: Done. I'll check the build again tomorrow.");
  const [note, ...more] = await told(id);
  assert.match(note ?? "", /offer to schedule it/);
  assert.deepEqual(more, []);

  await say(id, "reply with: All tests pass.");
  assert.equal((await told(id)).length, 1);

  await set({ "habits.promises": false });
  await say(id, "reply with: I'll check the build again tomorrow.");
  assert.equal((await told(id)).length, 1);
  await set({ "habits.promises": true });

  // With a background model, it has the last word. The scripted one answers what the text tells it to.
  await set({ "models.background": "stub/stub-1" });
  const judged = (answer: string) =>
    say(
      id,
      `reply with: I'll check the build tomorrow, reply with: {"sure": "${answer}"}`,
    );
  await judged("no");
  assert.equal((await told(id)).length, 1);
  await judged("yes");
  assert.equal((await told(id)).length, 2);
  await set({ "models.background": null });
});

test("the second time the same thing is corrected, in any conversation, the agent offers to make it stick", async () => {
  const first = await chat();
  await say(first, "Install the packages");
  await say(first, "No, use pnpm not npm for packages");
  assert.deepEqual(await told(first), []);
  const second = await chat();
  await say(second, "Install the packages");
  await say(second, "Don't write long comments");
  assert.deepEqual(await told(second), []);
  await say(second, "I said use pnpm not npm for packages");
  const [note] = await told(second);
  assert.match(note ?? "", /corrected this once already/);
  assert.match(note ?? "", /No, use pnpm not npm/);
  // Offered once: a third time is not another offer.
  await say(second, "Use pnpm not npm for packages!");
  assert.equal((await told(second)).length, 1);
});

test("a call that fails three times brings its tries, and a push to try another way", async () => {
  const id = await chat();
  const results = async () =>
    (await allItems(s.core.url, cookie, 100, id)).flatMap((item) =>
      item.kind === "toolResult" ? [item.output.text] : [],
    );
  await say(
    id,
    '4 times, call the tool schedule {"action":"cancel","id":"none"}',
  );
  const said = await results();
  assert.equal(said.length, 4);
  assert.deepEqual(
    said.map((text) => /has now failed 3 times/.test(text)),
    [false, false, true, false],
  );
  assert.match(said[2] ?? "", /Failed: No such schedule/);
  assert.match(said[2] ?? "", /try another way/);
});
