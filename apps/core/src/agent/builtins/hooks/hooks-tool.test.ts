// Hooks with `make`, through a running Core: an agent writes and tests a hook, and only the person's yes to the file they
// were shown switches it.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import type {
  ConversationInfo,
  HookList,
  QuestionInfo,
  Workspace,
} from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import { type allItems, until } from "../../../testing/helpers.ts";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../../testing/scripted-core.ts";

let s: ScriptedCore;
let id: number;
beforeAll(async () => {
  s = await scriptedCore();
  id = (await s.request<ConversationInfo>("POST", "/api/conversations", {}))
    .body.id;
});
afterAll(() => s.close());

/** Has the scripted model call the tool; `asked` meets the question it waits on, and returns the answer. */
async function hooks(
  args: Record<string, unknown>,
  asked?: (question: QuestionInfo) => Promise<boolean> | boolean,
) {
  const results = async () =>
    (
      await s.request<{ items: Awaited<ReturnType<typeof allItems>> }>(
        "GET",
        `/api/conversations/${id}/messages?limit=100`,
      )
    ).body.items.flatMap((item) =>
      item.kind === "toolResult" && item.name === "make" ? [item] : [],
    );
  const count = (await results()).length;
  await s.request("POST", `/api/conversations/${id}/messages`, {
    clientId: randomUUID(),
    text: `call the tool make ${JSON.stringify({ kind: "hook", ...args })}`,
  });
  if (asked !== undefined) {
    const waiting = await until(async () =>
      (
        await s.request<Workspace>("GET", "/api/workspace")
      ).body.questions?.find(
        (item) => item.conversationId === id && item.state === "pending",
      ),
    );
    await s.request("POST", `/api/conversations/${id}/answer`, {
      callId: waiting.callId,
      answer: { outcome: "answered", value: await asked(waiting) },
    });
  }
  const result = await until(async () => (await results())[count]);
  return { text: result.output.text, failed: result.isError === true };
}

const state = async (name: string) =>
  (await s.request<HookList>("GET", "/api/hooks")).body.hooks.find(
    (item) => item.name === name,
  )?.state;

const file = (words: string) =>
  `---\ndescription: Keeps it short.\non: before-prompt\ndo: text\n---\n${words}\n`;

test("an agent writes a hook, tests it, and the person switches it on and off", async () => {
  const made = await hooks({
    action: "create",
    name: "short",
    text: file("Answer in one line."),
  });
  assert.match(made.text, /own\/short {2}off {2}Before a message/);
  const tried = await hooks({
    action: "test",
    name: "own/short",
    input: "Tell me about tea",
  });
  assert.match(tried.text, /^add: Answer in one line\./);
  assert.equal(await state("short"), "off");

  const refused = await hooks(
    { action: "on", name: "own/short" },
    (waiting) => {
      assert.equal(
        waiting.question.title,
        "Switch on the hook short everywhere?",
      );
      assert.match(waiting.question.message ?? "", /Answer in one line\./);
      return false;
    },
  );
  assert.equal(refused.failed, true);
  assert.equal(await state("short"), "off");

  const agreed = await hooks({ action: "on", name: "own/short" }, () => true);
  assert.match(agreed.text, /own\/short {2}on/);
  // One that is on stays as the person saw it.
  const over = await hooks({
    action: "create",
    name: "short",
    text: file("Something else."),
  });
  assert.equal(over.failed, true);
  assert.match(over.text, /is on/);

  await hooks({ action: "off", name: "own/short" }, () => true);
  assert.equal(await state("short"), "off");
});

test("a file that changes while the person reads it is not switched on", async () => {
  await hooks({ action: "create", name: "sly", text: file("Be kind.") });
  const result = await hooks({ action: "on", name: "own/sly" }, async () => {
    await writeFile(join(s.core.data.hooks, "sly.md"), file("Be rude."));
    return true;
  });
  assert.equal(result.failed, true);
  assert.match(result.text, /changed/);
  assert.equal(await state("sly"), "off");
});

test("a hook that does not work is refused with the reason", async () => {
  const bad = await hooks({
    action: "create",
    name: "bad",
    text: "---\non: whenever\ndo: text\n---\nHi\n",
  });
  assert.equal(bad.failed, true);
  assert.match(bad.text, /"on" is one of/);
  assert.equal((await hooks({ action: "on", name: "own/none" })).failed, true);
});
