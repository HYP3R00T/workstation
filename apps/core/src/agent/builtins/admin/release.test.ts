// A stable version is released only on the person's yes, who reads its part of the changelog on the card.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { QuestionInfo, Workspace } from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import { allItems, until } from "../../../testing/helpers.ts";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../../testing/scripted-core.ts";
import { admin } from "../lent.ts";

let s: ScriptedCore;
let athena: number;
let notes = "Names wrap.";
const released: string[] = [];

beforeAll(async () => {
  s = await scriptedCore({ adminMode: "full" });
  athena = (await s.workspace()).coordinator;
  Object.assign(admin.ops ?? {}, {
    stable: async () => ({ version: "0.2.0", commit: "c0", notes }),
    merge: async ({ release }: { release?: string }) => {
      released.push(String(release));
      return "The merge started.";
    },
  });
});
afterAll(() => s.close());

const results = async () =>
  (await allItems(s.core.url, s.cookie, 100, athena)).flatMap((item) =>
    item.kind === "toolResult" && item.name === "admin_dev" ? [item] : [],
  );

async function ask(value: boolean, shown?: (question: QuestionInfo) => void) {
  const count = (await results()).length;
  await s.request("POST", `/api/conversations/${athena}/messages`, {
    clientId: randomUUID(),
    text: 'call the tool admin_dev {"action":"release"}',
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

test("a no releases nothing", async () => {
  assert.match(await ask(false), /did not agree/);
  assert.deepEqual(released, []);
});

test("a yes merges the commit whose changelog was on the card", async () => {
  const said = await ask(true, ({ question }) => {
    assert.equal(question.title, "Release 0.2.0 as the stable version?");
    assert.match(question.message ?? "", /for everyone[\s\S]*Names wrap/);
    assert.equal(question.cardOnly, true);
    assert.deepEqual(released, []);
  });
  assert.match(said, /^The owner said yes\. The merge started\./);
  assert.deepEqual(released, ["c0"]);
});

test("a changelog too long to read on the card is asked for shorter", async () => {
  notes = "x".repeat(6001);
  const count = (await results()).length;
  await s.request("POST", `/api/conversations/${athena}/messages`, {
    clientId: randomUUID(),
    text: 'call the tool admin_dev {"action":"release"}',
  });
  const said = await until(async () => (await results())[count]);
  assert.match(said.output.text, /too long for the card/);
  assert.deepEqual(released, ["c0"]);
});
