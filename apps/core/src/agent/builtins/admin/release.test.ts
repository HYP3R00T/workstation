// A dev version becomes the stable one only on the person's yes, as the version they pick on its card.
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
let newest = "0.2.0-dev.4";
const released: string[] = [];

beforeAll(async () => {
  s = await scriptedCore({ adminMode: "full" });
  athena = (await s.workspace()).coordinator;
  Object.assign(admin.ops ?? {}, {
    stable: async () => ({
      ...{ version: newest, notes: "- Names wrap." },
      choices: [
        { level: "minor", version: "0.2.0", suggested: true },
        { level: "major", version: "1.0.0", suggested: false },
      ],
    }),
    releaseStable: async (dev: string, level: string) => {
      released.push(`${dev} ${level}`);
      return "GitHub is making it.";
    },
  });
});
afterAll(() => s.close());

const results = async () =>
  (await allItems(s.core.url, s.cookie, 100, athena)).flatMap((item) =>
    item.kind === "toolResult" && item.name === "admin_dev" ? [item] : [],
  );

async function ask(value: string, shown?: (question: QuestionInfo) => void) {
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
  assert.match(await ask("no"), /did not agree/);
  assert.deepEqual(released, []);
});

test("the version they pick on the card is released, of the dev version it named", async () => {
  const said = await ask("major", ({ question }) => {
    assert.equal(question.title, "Release 0.2.0-dev.4 as the stable version?");
    assert.match(question.message ?? "", /for everyone[\s\S]*Names wrap/);
    assert.deepEqual(
      question.options?.map(({ label }) => label),
      ["Release as 0.2.0", "Release as 1.0.0", "Not now"],
    );
    assert.match(question.options?.[0]?.reason ?? "", /call for this one/);
    assert.equal(question.cardOnly, true);
    assert.deepEqual(released, []);
    newest = "0.2.0-dev.5";
  });
  assert.equal(said, "The owner chose 1.0.0. GitHub is making it.");
  assert.deepEqual(released, ["0.2.0-dev.4 major"]);
});
