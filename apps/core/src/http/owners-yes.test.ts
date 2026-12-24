// Whatever takes the owner's yes asks the one check for it (`ownersYes`), by itself and before anything else: here with
// a sign-in that has none, past the list that holds previews.
import assert from "node:assert/strict";
import { test } from "node:test";
import { RunRecord } from "../storage/run-record.ts";
import { type Api, type Call, routeList } from "./router.ts";
import { conversationsRoutes } from "./routes/conversations.ts";
import { machineRoutes } from "./routes/machine.ts";

test("a card's answer, Keep and Go back all need the owner's yes", async () => {
  const { routes, on } = routeList();
  const reached: string[] = [];
  const record = new RunRecord();
  /** Core, as far as a route gets: each says that it was asked. */
  const options = {
    updates: {
      state: async () => ({ trial: { commit: "abc1234" } }),
      keep: () => reached.push("keep"),
      back: () => reached.push("back"),
    },
    conversation: {
      env: { record },
      questions: { answer: () => reached.push("answer") },
    },
  };
  const api = { on, options } as unknown as Api;
  conversationsRoutes(api);
  machineRoutes(api);
  const ask = async (name: string, session: object, waits = false) =>
    routes
      .find((route) => route.name === name)
      ?.handle({ session, waits, body: async () => ({}) } as unknown as Call);
  const takers = [
    "POST /api/conversations/:n/answer",
    "POST /api/trial/keep",
    "POST /api/trial/back",
  ];
  for (const name of takers) {
    await assert.rejects(
      ask(name, { preview: { id: "p", by: "s" } }),
      /Only the owner can say yes/,
      name,
    );
    await assert.rejects(ask(name, { kind: "command" }, true), /Only you can/);
    await assert.rejects(ask(name, {}, true), /This sign-in is new/, name);
  }
  assert.deepEqual(reached, []);
  assert.equal(record.find({}).entries.length, 0);
  for (const name of takers)
    await ask(name, { id: "s1", kind: "desktop", createdAt: 0 });
  assert.deepEqual(reached, ["answer", "keep", "back"]);
  // The card's answer is written down with its question.
  const said = record.find({}).entries.map(({ text }) => text);
  assert.equal(said.length, 2);
  for (const what of ["Keep", "Go back from"])
    assert.ok(
      said.some((text) =>
        new RegExp(
          `^${what} abc1234, the version on trial\\nGiven in: desktop app, signed in .*\\(s1\\)$`,
        ).test(text),
      ),
      what,
    );
  record.close();
});
