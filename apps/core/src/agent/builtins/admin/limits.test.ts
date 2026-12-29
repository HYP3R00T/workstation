// What Athena may change of the limits herself, and what waits for the person's yes on a card.
import "../../../testing/throwaway-home.ts";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type {
  AskQuestion,
  LimitsInfo,
  Preferences,
  Workspace,
} from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import { allItems, until } from "../../../testing/helpers.ts";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../../testing/scripted-core.ts";
import { home, removeHome } from "../../../testing/throwaway-home.ts";

let s: ScriptedCore;
let athena: number;
let site: string;

beforeAll(async () => {
  // Not the whole of it: changing settings is off, sorting projects is on.
  s = await scriptedCore({ adminMode: "organize" });
  athena = (await s.workspace()).coordinator;
  mkdirSync(join(home, "site"), { recursive: true });
  site = (
    await s.request<{ id: string }>("POST", "/api/projects", {
      name: "Site",
      folders: [join(home, "site")],
    })
  ).body.id;
});
afterAll(async () => {
  await s.close();
  removeHome();
});

const limits = async () =>
  (await s.request<LimitsInfo>("GET", "/api/limits")).body;
const value = async (key: string) =>
  (await s.request<Preferences>("GET", "/api/preferences")).body.values[key];

/** Calls the tool, and answers the card when one is to come. */
async function call(args: object, answer?: (question: AskQuestion) => boolean) {
  const results = async () =>
    (await allItems(s.core.url, s.cookie, 100, athena)).flatMap((item) =>
      item.kind === "toolResult" ? [item] : [],
    );
  const count = (await results()).length;
  await s.request("POST", `/api/conversations/${athena}/messages`, {
    clientId: randomUUID(),
    text: `admin admin_settings ${JSON.stringify({ action: "limit", ...args })}`,
  });
  if (answer !== undefined) {
    const waiting = await until(async () =>
      (
        await s.request<Workspace>("GET", "/api/workspace")
      ).body.questions?.find((item) => item.state === "pending"),
    );
    await s.request("POST", `/api/conversations/${athena}/answer`, {
      callId: waiting.callId,
      answer: { outcome: "answered", value: answer(waiting.question) },
    });
  }
  const result = await until(async () => (await results())[count]);
  return { text: result.output.text, isError: result.isError === true };
}

test("limits are off until the person says yes on a card", async () => {
  assert.equal((await limits()).on, false);
  const no = await call({ on: true, memory: 2048 }, (question) => {
    assert.equal(question.cardOnly, true);
    assert.match(question.message ?? "", /Turn limits on/);
    assert.match(question.message ?? "", /in all: 2 GB/);
    return false;
  });
  assert.equal(no.isError, true);
  assert.equal((await limits()).on, false);
  const yes = await call({ on: true, memory: 2048 }, () => true);
  assert.equal(yes.isError, false, yes.text);
  assert.equal(await value("limits.on"), true);
  // Without what the app itself takes.
  assert.equal((await limits()).memory, 1024);
});

test("a project's is hers to change, within what all have together", async () => {
  const more = await call({ project: "Site", memory: 2048 });
  assert.equal(more.isError, true);
  assert.match(more.text, /1024 MB together/);
  const done = await call({ project: "Site", memory: 512, threads: 1 });
  assert.equal(done.isError, false, done.text);
  const { used: _, ...own } = (await limits()).projects[site] ?? {};
  assert.deepEqual(own, { memory: 512, threads: 1, by: "agent" });
});

test("what the person chose for a project, she changes on their yes only", async () => {
  await s.request("PUT", `/api/limits/project/${site}`, { memory: 256 });
  await call({ project: "Site", memory: 768 }, (question) => {
    assert.equal(question.title, "Change the limits of Site?");
    return false;
  });
  assert.equal((await limits()).projects[site]?.memory, 256);
  await call({ project: "Site", memory: 768 }, () => true);
  assert.equal((await limits()).projects[site]?.memory, 768);
});
