// The daily brief: what a small model makes of the day, and that nothing it says becomes a task by itself.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { TaskState } from "@workstation/protocol";
import { test } from "vitest";
import { admin } from "../../agent/builtins/kernel.ts";
import { allItems, until } from "../../testing/helpers.ts";
import { scriptedCore } from "../../testing/scripted-core.ts";
import { dayOf, readBrief } from "./daily-brief.ts";

test("an answer around its JSON is read, and a part that is wrong is left out", () => {
  const read = readBrief(
    'Here it is: {"order": ["N1"], "start": {"ref": "N1"}, "tasks": [{"text": "Water", "from": "C1"}, 4]} Done.',
  );
  assert.deepEqual(read?.order, ["N1"]);
  assert.equal(read?.start, undefined);
  assert.deepEqual(read?.tasks, [{ text: "Water", from: "C1" }, undefined]);
  assert.equal(readBrief("No."), undefined);
});

test("a day begins at five", () => {
  const at = (day: number, hour: number) =>
    new Date(2026, 5, day, hour).getTime();
  assert.equal(dayOf(at(10, 4)), at(9, 5));
  assert.equal(dayOf(at(10, 5)), at(10, 5));
  assert.equal(dayOf(at(10, 23)), at(10, 5));
});

test("it says where to start and suggests, and only the owner's yes makes a task", async () => {
  const s = await scriptedCore();
  try {
    const conversation = admin.ops?.host ?? assert.fail();
    const tasks = async () =>
      (await s.request<TaskState>("GET", "/api/tasks")).body;
    const athena = (await s.workspace()).coordinator;
    await s.request("POST", "/api/tasks", { kind: "task", text: "Weed" });
    await s.request("POST", "/api/tasks", {
      kind: "idea",
      text: "A pond",
      conversationId: athena,
    });
    const { id } = (await tasks()).items[0] ?? assert.fail();
    const { revision } = (
      await s.request<{ revision: string }>("GET", "/api/preferences")
    ).body;
    await s.request("PATCH", "/api/preferences", {
      revision,
      set: { "models.background": "stub/stub-1" },
    });
    // The scripted model answers what the conversation it reads says.
    const answer = {
      order: [],
      start: { ref: "T1", line: "Start with the weeds.", why: "They grow." },
      tasks: [
        { text: "Buy seeds", from: `C${athena}` },
        { text: "Dig", from: `C${athena}` },
        { text: "Made up", from: "C999" },
        { text: "a pond", from: `C${athena}` },
      ],
    };
    await s.request("POST", `/api/conversations/${athena}/messages`, {
      clientId: randomUUID(),
      text: `reply with: ${JSON.stringify(answer)}`,
    });
    await until(
      async () =>
        (await allItems(s.core.url, s.cookie, 100, athena)).some(
          ({ kind }) => kind === "assistant",
        ) || undefined,
    );
    let seen = "";
    const { background } = conversation;
    const ask = background.askBackground.bind(background);
    background.askBackground = (...all) => {
      seen = all[3];
      return ask(...all);
    };
    await conversation.dailyBrief.write();
    assert.match(seen, /T1 Weed/);
    assert.match(seen, /not to be suggested:\n- A pond/);
    const { brief, items } = await tasks();
    assert.equal(brief?.start?.key, id);
    assert.equal(brief?.start?.line, "Start with the weeds");
    assert.deepEqual(
      brief?.suggestions.map(({ text }) => text),
      ["Buy seeds", "Dig"],
    );
    assert.equal(items.length, 2);

    const [buy, dig] = brief?.suggestions ?? [];
    await s.request("POST", `/api/tasks/suggestions/${buy?.id}`, { add: true });
    await s.request("POST", `/api/tasks/suggestions/${dig?.id}`, {
      add: false,
    });
    const after = await tasks();
    assert.deepEqual(after.brief?.suggestions, []);
    assert.deepEqual(
      after.items.map(({ text, conversationId }) => [text, conversationId]),
      [
        ["Weed", undefined],
        ["A pond", athena],
        ["Buy seeds", athena],
      ],
    );
    await conversation.dailyBrief.write();
    assert.deepEqual((await tasks()).brief?.suggestions, []);
  } finally {
    await s.close();
  }
});
