// That agents find the right ability from the owner's own words, and are told the habits the owner relies on: a card
// for a choice, a look at each screen. What a real model then does is live/, which costs and is started by hand.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, test } from "vitest";
import { REQUESTS } from "../../../testing/requests.ts";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../../testing/scripted-core.ts";

let s: ScriptedCore;
beforeAll(async () => {
  s = await scriptedCore({ adminMode: "full" });
});
afterAll(() => s.close());

test("the owner's own words find the right ability", async () => {
  const { body } = await s.request<{ id: number }>(
    "POST",
    "/api/conversations",
    {},
  );
  const missed: string[] = [];
  for (const { say, reach } of REQUESTS) {
    const { text } = await s.tool(body.id, "abilities", { query: say });
    const found = [...text.matchAll(/^(?:tool|skill) (\S+) \(/gm)].map(
      ([, name]) => name ?? "",
    );
    if (!reach.some((name) => found.includes(name)))
      missed.push(
        `"${say}" found ${found.join(", ") || "nothing"}, not ${reach.join(" or ")}`,
      );
  }
  assert.deepEqual(missed, []);
});

test("every agent is told to ask on a card and to look at the screens it changes", async () => {
  const { coordinator } = await s.workspace();
  const folder = join(s.base, "garden");
  await mkdir(folder);
  const project = await s.request<{ id: string }>("POST", "/api/projects", {
    name: "Garden",
    folders: [folder],
  });
  const lead = await s.request<{ id: number }>(
    "POST",
    `/api/projects/${project.body.id}/coordinator`,
    {},
  );
  const plain = await s.request<{ id: number }>(
    "POST",
    "/api/conversations",
    {},
  );
  for (const id of [coordinator, lead.body.id, plain.body.id]) {
    // Its first turn, which writes the prompt.
    await s.tool(id, "abilities", { query: "models" });
    const { body } = await s.request<{ sections: { text: string }[] }>(
      "GET",
      `/api/conversations/${id}/prompt`,
    );
    const text = body.sections.map((section) => section.text).join("\n");
    assert.match(text, /ask with ask_human .*choices to press/, `${id}`);
    assert.match(text, /anything with a screen, open it with `browser`/);
    assert.match(text, /private about the owner.* never goes into a project/);
  }
});
