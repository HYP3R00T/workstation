// Whatever takes the owner's yes asks the one check for it (`ownersYes`), by itself and before anything else: here with
// a sign-in that has none, past the list that holds previews.
import assert from "node:assert/strict";
import { test } from "node:test";
import { type Api, type Call, routeList } from "./router.ts";
import { conversationsRoutes } from "./routes/conversations.ts";
import { machineRoutes } from "./routes/machine.ts";

test("a card's answer, Keep and Go back all need the owner's yes", async () => {
  const { routes, on } = routeList();
  const reached: string[] = [];
  /** Core, as far as a route gets: each says that it was asked. */
  const options = {
    updates: {
      keep: () => reached.push("keep"),
      back: () => reached.push("back"),
    },
    conversation: { questions: { answer: () => reached.push("answer") } },
  };
  const api = { on, options } as unknown as Api;
  conversationsRoutes(api);
  machineRoutes(api);
  const ask = async (name: string, session: object) =>
    routes
      .find((route) => route.name === name)
      ?.handle({ session, body: async () => ({}) } as unknown as Call);
  const takers = [
    "POST /api/conversations/:n/answer",
    "POST /api/trial/keep",
    "POST /api/trial/back",
  ];
  for (const name of takers)
    await assert.rejects(
      ask(name, { preview: { id: "p", by: "s" } }),
      /Only the owner can say yes/,
      name,
    );
  assert.deepEqual(reached, []);
  for (const name of takers) await ask(name, {});
  assert.deepEqual(reached, ["answer", "keep", "back"]);
});
