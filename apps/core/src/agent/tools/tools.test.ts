import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  ConversationInfo,
  ConversationSetup,
  Project,
  Section,
  ToolCatalog,
  Workspace,
} from "@workstation/protocol";
import { afterAll, beforeAll, describe, test } from "vitest";
import { silentLogger } from "../../base/logging/logger.ts";
import { type RunningCore, startCore } from "../../core.ts";
import {
  allItems,
  assistantText,
  client,
  signIn,
  until,
} from "../../testing/helpers.ts";

describe("tools and a conversation's setup", () => {
  let home: string;
  let folder: string;
  let core: RunningCore;
  let cookie: string;

  const request = client(() => ({ url: core.url, cookie }));
  const setup = async (id: number) =>
    (await request<ConversationSetup>("GET", `/api/conversations/${id}/setup`))
      .body;
  const tool = (current: ConversationSetup, name: string) =>
    current.groups
      .flatMap((group) => group.tools)
      .find((item) => item.name === name);
  const answers = async (id: number) =>
    (await allItems(core.url, cookie, 50, id)).filter(
      (item) => item.kind === "assistant",
    );
  /** Sends a message, waits for a new answer that is not busy, and returns its text. */
  const ask = async (id: number, text: string) => {
    const seen = (await answers(id)).length;
    await request("POST", `/api/conversations/${id}/messages`, {
      clientId: randomUUID(),
      text,
    });
    return until(
      async () => {
        const workspace = (await request<Workspace>("GET", "/api/workspace"))
          .body;
        if (workspace.conversations.find((item) => item.id === id)?.busy)
          return undefined;
        const all = await answers(id);
        const last = all.at(-1);
        return all.length > seen + 1 ||
          (all.length > seen && !/^Reading/.test(assistantText(last)))
          ? assistantText(last)
          : undefined;
      },
      20_000,
      "an answer",
    );
  };

  let project: Project;
  let conversation: ConversationInfo;

  beforeAll(async () => {
    home = await mkdtemp(join(tmpdir(), "workstation-tools-test-"));
    folder = join(home, "site");
    await mkdir(folder);
    await writeFile(join(folder, "notes.txt"), "the secret word is heron\n");
    core = await startCore({
      scripted: true,
      home: join(home, "data"),
      port: 0,
      stubTokensPerSecond: 0,
      stubToolLineDelayMs: 0,
      log: silentLogger,
    });
    cookie = await signIn(core.url, core.home.token);
    project = (
      await request<Project>("POST", "/api/projects", {
        name: "Site",
        folders: [folder],
      })
    ).body;
    const workspace = (await request<Workspace>("GET", "/api/workspace")).body;
    const section = workspace.sections.find(
      (item: Section) => item.projectId === project.id,
    );
    conversation = (
      await request<ConversationInfo>("POST", "/api/conversations", {
        sectionId: section?.id,
        title: "Tools",
      })
    ).body;
  });

  afterAll(async () => {
    await core.close();
    await rm(home, { recursive: true, force: true });
  });

  test("lists the groups, with files and shell on in a project folder", async () => {
    const catalog = (await request<ToolCatalog>("GET", "/api/tools")).body;
    const ids = catalog.groups.map((group) => group.id);
    for (const id of ["files", "commands", "stub"]) assert.ok(ids.includes(id));
    const current = await setup(conversation.id);
    assert.equal(current.folder, folder);
    assert.equal(tool(current, "read")?.enabled, true);
    assert.equal(tool(current, "bash")?.enabled, true);
    assert.equal(tool(current, "stub_report")?.enabled, false);
    assert.match(current.instructions, /project "Site"/);
    assert.equal(current.context.used, undefined);
    assert.ok((current.context.limit ?? 0) > 0);
  });

  test("a switched-off tool cannot run; switched on, it reads the project's file", async () => {
    await request("PUT", `/api/conversations/${conversation.id}/tools`, {
      tools: { read: false },
    });
    const refused = await ask(conversation.id, "read the file notes.txt");
    assert.doesNotMatch(refused, /heron/);

    const changed = await request<ConversationSetup>(
      "PUT",
      `/api/conversations/${conversation.id}/tools`,
      { tools: { read: true } },
    );
    assert.equal(changed.status, 200);
    assert.equal(tool(changed.body, "read")?.enabled, true);
    assert.equal(tool(changed.body, "read")?.source, "conversation");

    const answer = await ask(conversation.id, "read the file notes.txt");
    assert.match(answer, /heron/);
    assert.match(
      await ask(conversation.id, "read the file ."),
      /in this folder, the newest first[\s\S]*\d\d:\d\d {2}notes\.txt/,
    );
    assert.ok(((await setup(conversation.id)).context.used ?? 0) > 0);
  });

  test("a conversation's switch wins over its project's, and null goes back to it", async () => {
    await request("PUT", `/api/projects/${project.id}/tools`, {
      tools: { bash: false, read: false },
    });
    let current = await setup(conversation.id);
    assert.equal(tool(current, "bash")?.enabled, false);
    assert.equal(tool(current, "bash")?.source, "project");
    assert.equal(tool(current, "read")?.enabled, true);

    await request("PUT", `/api/conversations/${conversation.id}/tools`, {
      tools: { read: null },
    });
    current = await setup(conversation.id);
    assert.equal(tool(current, "read")?.enabled, false);
    assert.equal(tool(current, "read")?.source, "project");
  });

  test("the global coordinator works in the Workstation folder, and unknown tools are refused", async () => {
    const workspace = (await request<Workspace>("GET", "/api/workspace")).body;
    const coordinator = await setup(workspace.coordinator);
    assert.equal(tool(coordinator, "read")?.enabled, true);
    assert.equal(tool(coordinator, "read")?.unavailable, undefined);
    assert.ok(coordinator.folder !== undefined);

    const unknown = await request(
      "PUT",
      `/api/conversations/${conversation.id}/tools`,
      { tools: { rm_rf: true } },
    );
    assert.equal(unknown.status, 404);
  });

  test("a project coordinator's tools that start off can each be switched on", async () => {
    const { id: coordinator } = (
      await request<{ id: number }>(
        "POST",
        `/api/projects/${project.id}/coordinator`,
        {},
      )
    ).body;
    // Off for the project is off for it too, so the switches of the test above are taken away, and put back at the end.
    await request("PUT", `/api/projects/${project.id}/tools`, {
      tools: { bash: null, read: null },
    });
    await request("PUT", "/api/tools", { tools: { write: true } });
    // Off by default for it, whatever the machine's switch says, and never locked.
    let current = await setup(coordinator);
    assert.equal(tool(current, "write")?.enabled, false);
    assert.equal(tool(current, "read")?.enabled, true);
    assert.doesNotMatch(tool(current, "write")?.unavailable ?? "", /Not for/);
    await request("PUT", `/api/conversations/${coordinator}/tools`, {
      tools: { write: true, read: false },
    });
    current = await setup(coordinator);
    assert.equal(tool(current, "write")?.enabled, true);
    assert.equal(tool(current, "read")?.enabled, false);
    await request("PUT", `/api/conversations/${coordinator}/tools`, {
      tools: { write: null, read: null },
    });
    current = await setup(coordinator);
    assert.equal(tool(current, "write")?.enabled, false);
    await request("PUT", `/api/projects/${project.id}/tools`, {
      tools: { bash: false, read: false },
    });
    current = await setup(coordinator);
    assert.equal(tool(current, "read")?.enabled, false);
  });

  test("shows where the context goes", async () => {
    const current = await setup(conversation.id);
    const { used, parts } = current.context;
    assert.ok(used !== undefined && used > 0);
    assert.ok(parts.system > 0);
    assert.ok(parts.tools > 0, "read is on, so its definition counts");
    assert.equal(parts.system + parts.tools + parts.messages <= used + 1, true);
  });

  test("instructions come in layers, each editable, and the agent gets them all", async () => {
    await request("PATCH", "/api/personalization", { nickname: "Raj" });
    await request("PATCH", `/api/projects/${project.id}`, {
      instructions: "Prefer small pull requests.",
    });
    await request("PATCH", `/api/conversations/${conversation.id}`, {
      instructions: "Call the owner Captain.",
    });
    const current = await setup(conversation.id);
    assert.deepEqual(
      current.layers.map((layer) => [layer.level, layer.text]),
      [
        ["workstation", current.layers[0]?.text],
        ["personal", "Call the owner Raj."],
        ["place", current.layers[2]?.text],
        ["project", "Prefer small pull requests."],
        ["section", ""],
        ["conversation", "Call the owner Captain."],
        ["state", ""],
      ],
    );
    assert.match(
      current.instructions,
      /Call the owner Raj\.\n\nThis conversation is in the project "Site"[\s\S]*\n\nPrefer small pull requests\.\n\nCall the owner Captain\.(\n\nCommands in bash may run through rtk[^\n]*)?$/,
    );
    const prompt = await ask(conversation.id, "Show the system prompt");
    assert.match(prompt, /Call the owner Captain/);
    assert.match(prompt, /Call the owner Raj/);
    // The model is told which tools are switched off, so it says what it needs instead of pretending.
    assert.match(prompt, /switched off in this conversation/);
    assert.match(prompt, /- Files \(read\): /);

    await request("PATCH", `/api/conversations/${conversation.id}`, {
      instructions: "",
    });
    await request("PATCH", "/api/personalization", { nickname: "" });
    const cleared = await setup(conversation.id);
    assert.doesNotMatch(cleared.instructions, /Captain|Raj/);
  });

  test("a project's own run settings: set, used by its conversations, and null goes back", async () => {
    const set = await request<Project>("PATCH", `/api/projects/${project.id}`, {
      model: { provider: "stub", modelId: "stub-1" },
      thinkingLevel: "high",
      autoCompaction: false,
      compaction: { reserveTokens: 20000 },
    });
    assert.equal(set.status, 200);
    assert.deepEqual(set.body.model, { provider: "stub", modelId: "stub-1" });
    assert.equal(set.body.thinkingLevel, "high");
    assert.equal(set.body.autoCompaction, false);
    assert.deepEqual(set.body.compaction, { reserveTokens: 20000 });
    // A new conversation in the project starts with its model.
    const workspace = (await request<Workspace>("GET", "/api/workspace")).body;
    const section = workspace.sections.find(
      (item: Section) => item.projectId === project.id,
    );
    const fresh = (
      await request<ConversationInfo>("POST", "/api/conversations", {
        sectionId: section?.id,
      })
    ).body;
    assert.deepEqual(fresh.model, { provider: "stub", modelId: "stub-1" });
    await ask(fresh.id, "a short note on herons");
    const back = await request<Project>(
      "PATCH",
      `/api/projects/${project.id}`,
      {
        model: null,
        thinkingLevel: null,
        autoCompaction: null,
        compaction: { reserveTokens: null },
      },
    );
    for (const key of [
      "model",
      "thinkingLevel",
      "autoCompaction",
      "compaction",
    ] as const)
      assert.equal(back.body[key], undefined, key);
    const bad = await request("PATCH", `/api/projects/${project.id}`, {
      compaction: { reserveTokens: 0 },
    });
    assert.equal(bad.status, 400);
  });

  test("code mode is one tool; its helpers follow it", async () => {
    const catalog = (await request<ToolCatalog>("GET", "/api/tools")).body;
    const codemode = catalog.groups.find((group) => group.id === "codemode");
    if (codemode === undefined) return;
    assert.deepEqual(
      codemode.tools.map((tool) => tool.name),
      ["codemode"],
    );
    assert.equal(codemode.tools[0]?.enabledByDefault, true);
  });
});
