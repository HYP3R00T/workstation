// A beta becomes the stable version only on the person's yes, and it is the one their card showed.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import type { QuestionInfo, Workspace } from "@workstation/protocol";
import { allItems, until } from "../../testing/helpers.ts";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../testing/scripted-core.ts";
import { admin } from "./ops.ts";

let s: ScriptedCore;
let athena: number;
let newest = "0.2.0-beta.4";
const released: string[] = [];

before(async () => {
  s = await scriptedCore({ adminMode: "full" });
  athena = (await s.workspace()).coordinator;
  Object.assign(admin.ops ?? {}, {
    beta: async () => ({
      ...{ version: newest, stable: "0.2.0", notes: "- Names wrap." },
    }),
    releaseStable: async (beta: string) => {
      released.push(beta);
      return "GitHub is making it.";
    },
  });
});
after(() => s.close());

const results = async () =>
  (await allItems(s.core.url, s.cookie, 100, athena)).flatMap((item) =>
    item.kind === "toolResult" && item.name === "admin_release" ? [item] : [],
  );

async function ask(value: boolean, shown?: (question: QuestionInfo) => void) {
  const count = (await results()).length;
  await s.request("POST", `/api/conversations/${athena}/messages`, {
    clientId: randomUUID(),
    text: "call the tool admin_release {}",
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

test("a yes releases the beta on the card", async () => {
  const said = await ask(true, ({ question }) => {
    assert.equal(
      question.title,
      "Release 0.2.0-beta.4 as the stable version 0.2.0?",
    );
    assert.match(question.message ?? "", /for everyone[\s\S]*Names wrap/);
    assert.equal(question.cardOnly, true);
    assert.deepEqual(released, []);
    newest = "0.2.0-beta.5";
  });
  assert.equal(said, "The owner said yes. GitHub is making it.");
  assert.deepEqual(released, ["0.2.0-beta.4"]);
});
