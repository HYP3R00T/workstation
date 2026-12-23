// Athena's memory: her own notes file, searching past conversations, and the review pass that proposes notes for the
// owner to approve.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import type {
  ConversationInfo,
  FoundLine,
  MemoryTopic,
  Project,
  Proposal,
} from "@workstation/protocol";
import { queries } from "../shared/search-words.ts";
import { allItems, signIn, until } from "../testing/helpers.ts";
import { scriptedCore } from "../testing/scripted-core.ts";
import { SearchIndex } from "./search.ts";

test("a query is asked by the words that carry meaning, quoted, so punctuation never breaks the search", () => {
  assert.deepEqual(queries('what about "X" (the plan)?'), [
    '"x" AND "plan"',
    '"x" OR "plan"',
  ]);
  assert.deepEqual(queries("that talk about caching"), ['"caching"']);
  assert.deepEqual(queries("what we said"), [
    '"what" AND "we" AND "said"',
    '"what" OR "we" OR "said"',
  ]);
  assert.deepEqual(queries("  ?! "), []);
});

test("the index reads only what is new, and keeps to the allowed conversations", async () => {
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const dir = await mkdtemp(join(tmpdir(), "ws-search-"));
  const index = new SearchIndex(join(dir, "search.sqlite"));
  try {
    const reads: number[] = [];
    const lines = new Map([
      [1, [{ id: 3, role: "user" as const, text: "The zebra plan", at: 5 }]],
      [
        2,
        [{ id: 4, role: "assistant" as const, text: "Zebra crossing", at: 6 }],
      ],
    ]);
    const read = async (id: number, after: number) => {
      reads.push(id);
      return (lines.get(id) ?? []).filter((line) => line.id > after);
    };
    await index.update(
      [
        { id: 1, updatedAt: 10 },
        { id: 2, updatedAt: 10 },
      ],
      read,
    );
    assert.equal((await index.search("zebra", undefined)).length, 2);
    assert.deepEqual(
      (await index.search("zebra", new Set([2]))).map(
        (hit) => hit.conversationId,
      ),
      [2],
    );
    reads.length = 0;
    await index.update([{ id: 1, updatedAt: 10 }], read);
    assert.deepEqual(reads, []);
    assert.equal(index.recent(6, new Set([1, 2]), 1000).length, 1);
  } finally {
    index.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("Athena keeps her own notes, searches conversations, and the review proposes notes the owner approves", async () => {
  const s = await scriptedCore({ adminMode: "full" });
  try {
    const athena = (await s.workspace()).coordinator;
    const noted = await s.tool(athena, "admin_remember", {
      text: "The owner reviews merges in the evening.",
    });
    assert.equal(noted.isError, false);
    const notesPath = join(s.core.data.root, "coordinator", "notes.md");
    assert.match(
      await readFile(notesPath, "utf8"),
      /^- The owner reviews merges in the evening\.$/m,
    );
    const setup = await s.request<{ instructions: string }>(
      "GET",
      `/api/conversations/${athena}/setup`,
    );
    assert.match(setup.body.instructions, /Your own notes/);

    // A conversation in a project, and one outside.
    await mkdir(join(s.base, "garden"));
    const garden = (
      await s.request<Project>("POST", "/api/projects", {
        name: "Garden",
        folders: [join(s.base, "garden")],
      })
    ).body;
    const section = (await s.workspace()).sections.find(
      (item) => item.projectId === garden.id,
    );
    const inGarden = (
      await s.request<ConversationInfo>("POST", "/api/conversations", {
        sectionId: section?.id,
        message: { clientId: randomUUID(), text: "Plan the zebra beds" },
      })
    ).body;
    const loose = (
      await s.request<ConversationInfo>("POST", "/api/conversations", {
        message: {
          clientId: randomUUID(),
          text: 'Zebra stripes. reply with: [{"scope": "global", "action": "add", "text": "The owner likes tea.", "reason": "They said so."}]',
        },
      })
    ).body;
    const cookie = await signIn(s.core.url, s.core.home.token);
    for (const id of [inGarden.id, loose.id])
      await until(async () =>
        (await allItems(s.core.url, cookie, 20, id)).some(
          (item) => item.kind === "assistant",
        )
          ? true
          : undefined,
      );

    // The review needs a background model; the stub answers what the conversation told it to.
    const noModel = await s.tool(athena, "admin_review", { action: "memory" });
    assert.match(noModel.text, /Needs an account with a small chat model/);
    const prefs = await s.request<{ revision: string }>(
      "GET",
      "/api/preferences",
    );
    await s.request("PATCH", "/api/preferences", {
      revision: prefs.body.revision,
      set: { "models.background": "stub/stub-1" },
    });
    const reviewed = await s.tool(athena, "admin_review", { action: "memory" });
    assert.match(reviewed.text, /proposed 1 change/);
    const proposal = (await s.workspace()).proposals?.[0] as Proposal;
    assert.equal(proposal.state, "pending");
    assert.deepEqual(proposal.note, {
      scope: "global",
      action: "add",
      text: "The owner likes tea.",
    });
    const decided = await s.request<Proposal>(
      "POST",
      `/api/proposals/${proposal.id}`,
      { decision: "approve" },
    );
    assert.equal(decided.body.state, "applied");
    assert.match(await readFile(notesPath, "utf8"), /- The owner likes tea\./);
    const again = await s.request("POST", `/api/proposals/${proposal.id}`, {
      decision: "reject",
    });
    assert.equal(again.status, 409);

    // Searching: everything for Athena, its own project for a Lead.
    const found = await s.tool(athena, "search_conversations", {
      query: "zebra",
    });
    assert.ok(found.text.includes(`[${inGarden.id}:`));
    assert.ok(found.text.includes(`[${loose.id}:`));
    assert.match(found.text, /\(Garden\)/);
    const lead = (
      await s.request<ConversationInfo>(
        "POST",
        `/api/projects/${garden.id}/coordinator`,
        {},
      )
    ).body;
    const leads = await s.tool(lead.id, "search_conversations", {
      query: "zebra",
    });
    assert.ok(leads.text.includes(`[${inGarden.id}:`));
    assert.ok(!leads.text.includes(`[${loose.id}:`));

    // A place opens for whoever may search there, and the page's search finds a word half typed.
    const [place] = /\d+:\d+/.exec(leads.text) ?? [];
    const opened = await s.tool(lead.id, "search_conversations", {
      open: place,
    });
    assert.match(opened.text, /Plan the zebra beds/);
    const [away] = new RegExp(`${loose.id}:\\d+`).exec(found.text) ?? [];
    assert.equal(
      (await s.tool(lead.id, "search_conversations", { open: away })).isError,
      true,
    );
    const typed = async (project: string) =>
      (
        await s.request<{ found: FoundLine[] }>(
          "GET",
          `/api/search?q=zeb${project}`,
        )
      ).body.found.map((line) => line.conversationId);
    assert.ok((await typed("")).includes(inGarden.id));
    assert.ok(!(await typed("&project=none")).includes(inGarden.id));
    assert.ok((await typed("&project=none")).includes(loose.id));
  } finally {
    await s.close();
  }
});

test("the owner sees what is remembered and where it came from, and can correct and delete it", async () => {
  const s = await scriptedCore({ adminMode: "full" });
  try {
    const { coordinator } = await s.workspace();
    await s.tool(coordinator, "admin_remember", { text: "Likes tea." });
    await s.request("POST", "/api/notes", { scope: "global", text: "Mine." });
    const folder = join(s.core.data.root, "coordinator");
    await writeFile(
      join(folder, "notes.md"),
      `${await readFile(join(folder, "notes.md"), "utf8")}- By hand.\n`,
    );
    await s.tool(coordinator, "admin_remember", { text: "Later." });
    const known = async () =>
      ((await s.workspace()).notes ?? []).map(({ text, from }) => [text, from]);
    assert.deepEqual(await known(), [
      ["Likes tea.", coordinator],
      ["Mine.", "you"],
      ["By hand.", "file"],
      ["Later.", coordinator],
    ]);
    const first = (await s.workspace()).notes?.[0]?.id;
    await s.request("PATCH", `/api/notes/${first}`, { text: "Likes coffee." });
    assert.deepEqual((await known())[0], ["Likes coffee.", coordinator]);

    await writeFile(join(folder, "topics/tea.md"), "Green\n");
    const topics = async () =>
      (await s.request<MemoryTopic[]>("GET", "/api/memory/topics")).body.map(
        ({ name, text }) => [name, text],
      );
    assert.deepEqual(await topics(), [["tea", "Green\n"]]);
    await s.request("PUT", "/api/memory/topics/tea", { text: "Black" });
    assert.deepEqual(await topics(), [["tea", "Black\n"]]);
    for (const name of ["none", "..%2Fnotes", "README"])
      assert.equal(
        (await s.request("DELETE", `/api/memory/topics/${name}`)).status,
        404,
        name,
      );
    await s.request("DELETE", "/api/memory/topics/tea");
    assert.deepEqual(await topics(), []);
  } finally {
    await s.close();
  }
});

test("after the coordinator's turn, a fact is kept at once and waits in the Inbox, where rejecting reverts it", async () => {
  const s = await scriptedCore();
  try {
    const athena = (await s.workspace()).coordinator;
    const prefs = await s.request<{ revision: string }>(
      "GET",
      "/api/preferences",
    );
    await s.request("PATCH", "/api/preferences", {
      revision: prefs.body.revision,
      set: { "models.background": "stub/stub-1" },
    });
    // The stub answers the "reply with" line, and the background model reading the turn answers it too.
    await s.request("POST", `/api/conversations/${athena}/messages`, {
      clientId: randomUUID(),
      text: 'reply with: [{"scope": "global", "action": "add", "text": "The owner drinks coffee.", "reason": "They said so."}]',
    });
    const learned = await until(
      async () =>
        (await s.workspace()).proposals?.find(
          (item) => item.state === "applied",
        ),
      30_000,
      "the learned note",
    );
    assert.equal(learned.auto, true);
    assert.equal(learned.decidedAt, undefined);
    assert.equal(learned.conversationId, athena);
    const notesPath = join(s.core.data.root, "coordinator", "notes.md");
    assert.match(await readFile(notesPath, "utf8"), /The owner drinks coffee/);
    const reverted = await s.request<Proposal>(
      "POST",
      `/api/proposals/${learned.id}`,
      { decision: "reject" },
    );
    assert.equal(reverted.body.state, "reverted");
    assert.doesNotMatch(
      await readFile(notesPath, "utf8"),
      /The owner drinks coffee/,
    );
  } finally {
    await s.close();
  }
});
