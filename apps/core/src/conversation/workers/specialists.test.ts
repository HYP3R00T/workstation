import assert from "node:assert/strict";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Item } from "@workstation/protocol";
import { test } from "vitest";
import { scheduling } from "../../agent/builtins/lent.ts";
import { allItems, until } from "../../testing/helpers.ts";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../testing/scripted-core.ts";

const FILE = `---
name: ledger
description: Keeps an eye on the bills.
tools: read
---

You look at the bills.
`;

async function withLedger(
  run: (s: ScriptedCore, athena: number) => Promise<void>,
) {
  const s = await scriptedCore({ adminMode: "full" });
  try {
    const space = await s.workspace();
    const agents = join(s.core.home.root, "user", "Workstation", "agents");
    await mkdir(agents, { recursive: true });
    await writeFile(join(agents, "ledger.md"), FILE);
    await run(s, space.coordinator);
  } finally {
    await s.close();
  }
}

/** What reports reached Athena, the newest last. */
const reports = async (s: ScriptedCore, athena: number) =>
  (await allItems(s.core.url, s.cookie, 100, athena)).flatMap((item: Item) =>
    item.kind === "note" && item.projectUpdate !== undefined
      ? [item.projectUpdate]
      : [],
  );

/** Athena hands the ledger work whose answer is `words`; gives the conversation it went to. */
async function hand(s: ScriptedCore, athena: number, words: string) {
  // Said as a plain call, as the stub model answers "reply with" anywhere else in a message at once.
  await s.request("POST", `/api/conversations/${athena}/messages`, {
    clientId: crypto.randomUUID(),
    text: `call the tool admin_delegate ${JSON.stringify({ agent: "ledger", prompt: `reply with: ${words}` })}`,
  });
  return (await reported(s, athena, words)).conversationId;
}

const reported = (s: ScriptedCore, athena: number, words: string) =>
  until(
    async () =>
      (await reports(s, athena)).find(({ summary }) => summary.includes(words)),
    8000,
    `a report with "${words}"`,
  );

test("Athena hands work to a specialist by name, in one lasting conversation, and hears what came of it", () =>
  withLedger(async (s, athena) => {
    const first = await hand(s, athena, "The water bill is paid.");
    const second = await hand(s, athena, "The rent went up.");
    assert.equal(first, second);
    for (const { project, outcome } of await reports(s, athena))
      assert.deepEqual([project, outcome], ["Ledger", "done"]);
    const found = (await s.workspace()).conversations.filter(
      ({ title }) => title === "Ledger",
    );
    assert.equal(found.length, 1);
  }));

test("a look that finds something wakes Athena, and one that finds nothing does not", () =>
  withLedger(async (s, athena) => {
    const id = await hand(s, athena, "Ready.");
    const last = async () =>
      (await s.workspace()).conversations.find((item) => item.id === id)
        ?.lastAnswer;
    /** Runs a look, and gives how the lists show its answer. */
    const look = async (prompt: string, quiet = false) => {
      const before = (await allItems(s.core.url, s.cookie, 100, id)).length;
      const at = (await last())?.at ?? 0;
      const item = await scheduling.scheduler?.create({
        prompt,
        quiet,
        when: { kind: "once", at: Date.now() + 86_400_000 },
        where: { kind: "conversation", conversationId: id },
      });
      assert.ok(item);
      await scheduling.scheduler?.runNow(item.id);
      await until(
        async () => {
          const items = await allItems(s.core.url, s.cookie, 100, id);
          return (
            items.length >= before + 2 && items.at(-1)?.kind === "assistant"
          );
        },
        8000,
        "the look",
      );
      return until(async () => {
        const answer = await last();
        return answer !== undefined && answer.at > at ? answer : undefined;
      });
    };
    const silent = await look("reply with: Nothing new.");
    const found = await look("reply with: A bill is due on Friday.");
    await reported(s, athena, "due on Friday");
    const again = await look("reply with: The rent is due.", true);
    await reported(s, athena, "The rent is due");
    assert.equal((await reports(s, athena)).length, 3);
    // Beside what Athena is told, the owner gets nothing of the specialist's own: no alert, no unread mark, no item.
    for (const answer of [silent, found, again])
      assert.deepEqual([answer.quiet, answer.nothing], [true, true]);
    assert.deepEqual(
      ((await s.workspace()).inbox ?? []).filter(
        (item) => item.conversationId === id,
      ),
      [],
    );

    // Athena starts afresh, and it answers to her as before.
    await s.request("POST", "/api/coordinator/clear", {});
    const fresh = (await s.workspace()).coordinator;
    assert.notEqual(fresh, athena);
    const later = await look("reply with: The gas went up.");
    await reported(s, fresh, "The gas went up");
    assert.deepEqual([later.quiet, later.nothing], [true, true]);
  }));

test("a specialist whose file is gone gets no tools, instead of all of them", () =>
  withLedger(async (s, athena) => {
    const id = await hand(s, athena, "Ready.");
    const agents = join(s.core.home.root, "user", "Workstation", "agents");
    await rm(join(agents, "ledger.md"));
    const before = (await allItems(s.core.url, s.cookie, 100, id)).length;
    await s.request("POST", `/api/conversations/${id}/messages`, {
      clientId: crypto.randomUUID(),
      text: `call the tool bash ${JSON.stringify({ command: "echo reached" })}`,
    });
    const items = await until(async () => {
      const all = await allItems(s.core.url, s.cookie, 100, id);
      return all.length > before + 1 && all.at(-1)?.kind === "assistant"
        ? all.slice(before)
        : undefined;
    }, 8000);
    for (const item of items)
      if (item.kind === "toolResult") assert.equal(item.isError, true);
  }));
