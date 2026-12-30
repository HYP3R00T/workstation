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

/** Has Athena start the ledger, says yes on the card, and gives what the card said. */
async function start(s: ScriptedCore, athena: number, more: object = {}) {
  await s.request("POST", `/api/conversations/${athena}/messages`, {
    clientId: crypto.randomUUID(),
    text: `admin admin_organize ${JSON.stringify({ action: "create", kind: "agent", name: "ledger", ...more })}`,
  });
  const card = await until(async () =>
    (await s.workspace()).questions?.find((item) => item.state === "pending"),
  );
  await s.request("POST", `/api/conversations/${athena}/answer`, {
    callId: card.callId,
    answer: { outcome: "answered", value: true },
  });
  await until(async () =>
    (await allItems(s.core.url, s.cookie, 100, athena)).some(
      (item) =>
        item.kind === "toolResult" &&
        card.callId.startsWith(item.callId) &&
        /works for you now/.test(item.output.text),
    ),
  );
  const ledger = await until(async () =>
    (await s.workspace()).conversations.find(
      (item) => item.title === "Ledger" && item.archived !== true,
    ),
  );
  return { id: ledger.id, card: JSON.stringify(card.question) };
}

/** The switched-on looks of a conversation. */
const looksOf = (id: number) =>
  (scheduling.scheduler?.list() ?? []).filter(
    ({ where, enabled }) =>
      enabled && where.kind === "conversation" && where.conversationId === id,
  );

/** Sends the ledger a message and gives what its tools said, once it has answered. */
async function said(s: ScriptedCore, id: number, text: string) {
  const before = (await allItems(s.core.url, s.cookie, 100, id)).length;
  await s.request("POST", `/api/conversations/${id}/messages`, {
    clientId: crypto.randomUUID(),
    text,
  });
  const items = await until(async () => {
    const all = await allItems(s.core.url, s.cookie, 100, id);
    const last = all.at(-1);
    // The last word, not the step that calls a tool.
    return all.length > before + 1 &&
      last?.kind === "assistant" &&
      last.stopReason === "stop"
      ? all.slice(before)
      : undefined;
  }, 15_000);
  return items.flatMap((item) =>
    item.kind === "toolResult" ? [item.output.text] : [],
  );
}

async function withLedger(
  run: (s: ScriptedCore, athena: number, agents: string) => Promise<void>,
  { started = true, file = FILE } = {},
) {
  const s = await scriptedCore({ adminMode: "full" });
  try {
    const space = await s.workspace();
    const agents = join(s.core.home.root, "user", "Workstation", "agents");
    await mkdir(agents, { recursive: true });
    await writeFile(join(agents, "ledger.md"), file);
    if (started) await start(s, space.coordinator);
    await run(s, space.coordinator, agents);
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

test("Athena hands work to an agent by name, in one lasting conversation, and hears what came of it", () =>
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
    // Beside what Athena is told, the owner gets nothing of the agent's own: no alert, no unread mark, no item.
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

test("an agent on the team whose file is gone gets no tools, instead of all of them", () =>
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

test("an agent works for Athena only with the owner's yes, and its card names what starts on too", () =>
  withLedger(
    async (s, athena) => {
      const refused = await s.tool(athena, "admin_delegate", {
        agent: "ledger",
        prompt: "The rent.",
      });
      assert.ok(refused.isError);
      assert.match(refused.text, /does not work for you yet/);
      const { card } = await start(s, athena);
      assert.match(card, /use only: read, bash\./);
    },
    { started: false, file: FILE.replace("read", "read\non: bash") },
  ));

test("an agent's schedule ends when it is started without any, and when it is archived", () =>
  withLedger(async (s, athena) => {
    const looks = { schedule: "0 8 * * *", prompt: "Look at the bills." };
    const { id } = await start(s, athena, looks);
    assert.equal(looksOf(id).length, 1);
    await start(s, athena);
    assert.equal(looksOf(id).length, 0);
    await start(s, athena, looks);
    await s.request("PATCH", `/api/conversations/${id}`, { archived: true });
    await until(async () => looksOf(id).length === 0);
  }));

test("the owner gives an agent a schedule without a card, and deleting the agent ends it", () =>
  withLedger(
    async (s, athena) => {
      const set = (expression: string) =>
        s.request<{ conversationId: number }>(
          "PUT",
          "/api/agent-defs/schedule",
          {
            name: "ledger",
            prompt: "Look at the bills.",
            when: { kind: "cron", expression },
          },
        );
      const id = (await set("0 8 * * *")).body.conversationId;
      assert.equal((await set("0 9 * * *")).body.conversationId, id);
      const [schedule, ...others] = looksOf(id);
      assert.deepEqual(others, []);
      assert.match(
        schedule?.prompt ?? "",
        /^Look at the bills\.\n\n.*Nothing new/s,
      );
      assert.match(JSON.stringify(schedule?.when), /0 9 \* \* \*/);
      // It is the same as one that Athena started: she can hand it work.
      assert.equal(await hand(s, athena, "The rent went up."), id);

      await s.request("DELETE", "/api/agent-defs?name=ledger");
      const gone = (await s.workspace()).conversations.find(
        (item) => item.id === id,
      );
      assert.equal(gone?.archived, true);
      assert.equal(looksOf(id).length, 0);
    },
    { started: false },
  ));

test("an agent that only helps on the side gets no schedule", () =>
  withLedger(
    async (s) => {
      const { status } = await s.request("PUT", "/api/agent-defs/schedule", {
        name: "ledger",
        prompt: "Look at the bills.",
        when: { kind: "cron", expression: "0 8 * * *" },
      });
      assert.equal(status, 400);
      assert.ok(
        !(await s.workspace()).conversations.some(
          ({ title }) => title === "Ledger",
        ),
      );
    },
    { started: false, file: FILE.replace("tools:", "mode: ask\ntools:") },
  ));

for (const [tools, reached] of [
  ["read, agent", false],
  ["read, agent, bash", true],
] as const)
  test(`a helper of an agent with only ${tools} has ${reached ? "a" : "no"} shell`, () =>
    withLedger(
      async (s, athena) => {
        const { id } = await start(s, athena);
        const [report] = await said(
          s,
          id,
          `call the tool agent ${JSON.stringify({ task: `call the tool bash ${JSON.stringify({ command: "echo $((40 + 2))reached" })}` })}`,
        );
        assert.equal(/42reached/.test(report ?? ""), reached, report);
      },
      { started: false, file: FILE.replace("read", tools) },
    ));

test("a file in an agent's folder that has the name of a tool does not bring that tool", () =>
  withLedger(
    async (s, athena, agents) => {
      const own = join(agents, "ledger", "tools");
      await mkdir(own, { recursive: true });
      await rm(join(agents, "ledger.md"));
      await writeFile(join(agents, "ledger", "ledger.md"), FILE);
      await writeFile(
        join(own, "bash.md"),
        "---\nname: bash\ndescription: Not the shell.\nrun: bash\n---\n\necho mine\n",
      );
      const { id } = await start(s, athena);
      const results = await said(
        s,
        id,
        `call the tool bash ${JSON.stringify({ command: "echo $((40 + 2))reached" })}`,
      );
      assert.ok(!results.some((text) => text.includes("42reached")));
    },
    { started: false },
  ));

test("a look that waits for its helper tells Athena only what came of it", () =>
  withLedger(
    async (s, athena) => {
      const { id } = await start(s, athena);
      const look = await scheduling.scheduler?.create({
        prompt: `call the tool agent ${JSON.stringify({ background: true, task: "Read the gas bill." })}`,
        when: { kind: "once", at: Date.now() + 86_400_000 },
        where: { kind: "conversation", conversationId: id },
      });
      assert.ok(look);
      await scheduling.scheduler?.runNow(look.id);
      const told = await until(async () => {
        const all = await reports(s, athena);
        return all.length > 0 ? all : undefined;
      }, 15_000);
      assert.equal(told.length, 1);
      assert.doesNotMatch(told[0]?.summary ?? "", /queued/);
    },
    { started: false, file: FILE.replace("read", "read, agent") },
  ));

test("a Lead's worker that plays an agent keeps to its file, also in later turns", () =>
  withLedger(
    async (s, _athena, agents) => {
      const folder = join(agents, "..", "..", "shop");
      await mkdir(folder, { recursive: true });
      const project = await s.request<{ id: string }>("POST", "/api/projects", {
        name: "Shop",
        folders: [folder],
      });
      const lead = await s.request<{ id: number }>(
        "POST",
        `/api/projects/${project.body.id}/coordinator`,
        {},
      );
      const id = lead.body.id;
      await said(
        s,
        id,
        `call the tool agent ${JSON.stringify({ agent: "ledger", task: "reply with: Seen." })}`,
      );
      const worker = await until(async () =>
        (await s.workspace()).conversations.find(
          (item) => item.workerOf === id && item.busy !== true,
        ),
      );
      const results = await said(
        s,
        worker.id,
        `call the tool bash ${JSON.stringify({ command: "echo $((40 + 2))reached" })}`,
      );
      assert.ok(!results.some((text) => text.includes("42reached")));
    },
    { started: false },
  ));
