import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import type {
  ConversationInfo,
  ConversationSetup,
  Project,
  Section,
  ToolCatalog,
  Workspace,
} from "@workstation/protocol";
import { type RunningCore, startCore } from "../core.ts";
import { silentLogger } from "../logging/logger.ts";
import { allItems, assistantText, signIn, until } from "../testing/helpers.ts";

describe("tools and a conversation's setup", () => {
  let home: string;
  let folder: string;
  let core: RunningCore;
  let cookie: string;

  const request = async <T>(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<{ status: number; body: T }> => {
    const response = await fetch(`${core.url}${path}`, {
      method,
      headers: {
        cookie,
        origin: core.url,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: (await response.json()) as T };
  };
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

  before(async () => {
    home = await mkdtemp(join(tmpdir(), "workstation-tools-test-"));
    folder = join(home, "site");
    await mkdir(folder);
    await writeFile(join(folder, "notes.txt"), "the secret word is heron\n");
    core = await startCore({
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

  after(async () => {
    await core.close();
    await rm(home, { recursive: true, force: true });
  });

  test("lists the groups, with folder tools off until switched on", async () => {
    const catalog = (await request<ToolCatalog>("GET", "/api/tools")).body;
    const ids = catalog.groups.map((group) => group.id);
    for (const id of ["files", "commands", "stub"]) assert.ok(ids.includes(id));
    const current = await setup(conversation.id);
    assert.equal(current.folder, folder);
    assert.equal(tool(current, "read")?.enabled, false);
    assert.equal(tool(current, "bash")?.enabled, false);
    assert.equal(tool(current, "stub_report")?.enabled, false);
    assert.match(current.instructions, /project "Site"/);
    assert.equal(current.context.used, undefined);
    assert.ok((current.context.limit ?? 0) > 0);
  });

  test("a switched-off tool cannot run; switched on, it reads the project's file", async () => {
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
    assert.ok(((await setup(conversation.id)).context.used ?? 0) > 0);
  });

  test("a conversation's switch wins over its project's, and null goes back to it", async () => {
    await request("PUT", `/api/projects/${project.id}/tools`, {
      tools: { bash: true, read: false },
    });
    let current = await setup(conversation.id);
    assert.equal(tool(current, "bash")?.enabled, true);
    assert.equal(tool(current, "bash")?.source, "project");
    assert.equal(tool(current, "read")?.enabled, true);

    await request("PUT", `/api/conversations/${conversation.id}/tools`, {
      tools: { read: null },
    });
    current = await setup(conversation.id);
    assert.equal(tool(current, "read")?.enabled, false);
    assert.equal(tool(current, "read")?.source, "project");
  });

  test("folder tools are unavailable outside projects, and unknown tools are refused", async () => {
    const workspace = (await request<Workspace>("GET", "/api/workspace")).body;
    await request("PUT", "/api/tools", { tools: { read: true } });
    const coordinator = await setup(workspace.coordinator);
    assert.equal(tool(coordinator, "read")?.enabled, true);
    assert.equal(tool(coordinator, "read")?.source, "defaults");
    assert.equal(
      tool(coordinator, "read")?.unavailable,
      "Needs a project folder",
    );
    assert.equal(coordinator.folder, undefined);

    const unknown = await request(
      "PUT",
      `/api/conversations/${conversation.id}/tools`,
      { tools: { rm_rf: true } },
    );
    assert.equal(unknown.status, 404);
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
    await request("PUT", "/api/instructions", {
      instructions: "Answer in British English.",
    });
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
        ["everyone", "Answer in British English."],
        ["project", "Prefer small pull requests."],
        ["section", ""],
        ["conversation", "Call the owner Captain."],
      ],
    );
    assert.match(
      current.instructions,
      /British English\.\n\nPrefer small pull requests\.\n\nCall the owner Captain\.$/,
    );
    const prompt = await ask(conversation.id, "Show the system prompt");
    assert.match(prompt, /Call the owner Captain/);
    assert.match(prompt, /British English/);
    // The model is told which tools are switched off, so it says what it needs instead of pretending.
    assert.match(prompt, /switched off in this conversation/);
    assert.match(prompt, /- read: .*\n/);

    await request("PATCH", `/api/conversations/${conversation.id}`, {
      instructions: "",
    });
    await request("PUT", "/api/instructions", { instructions: "" });
    const cleared = await setup(conversation.id);
    assert.doesNotMatch(cleared.instructions, /Captain|British/);
  });

  test("the owner's own tool description reaches the model, and null goes back", async () => {
    // The test tools are off until switched on.
    await request("PUT", `/api/conversations/${conversation.id}/tools`, {
      tools: { stub_report: true },
    });
    const before = (await request<ToolCatalog>("GET", "/api/tools")).body;
    const stub = before.groups
      .flatMap((group) => group.tools)
      .find((item) => item.name === "stub_report");
    assert.match(stub?.modelDescription ?? "", /numbered report/);

    const set = await request<ToolCatalog>("PUT", "/api/tools/descriptions", {
      descriptions: { stub_report: "Prints a heron report." },
    });
    assert.equal(set.status, 200);
    assert.equal(set.body.descriptions.stub_report, "Prints a heron report.");
    const told = await ask(conversation.id, "list your tools");
    assert.match(told, /stub_report: Prints a heron report\./);

    await request("PUT", "/api/tools/descriptions", {
      descriptions: { stub_report: null },
    });
    const back = await ask(conversation.id, "list your tools");
    assert.match(back, /stub_report: Print a numbered report/);
  });

  test("with the descriptions hook off, tools keep their own descriptions", async () => {
    const hook = async (value: boolean | null) => {
      const current = await request<{ revision: number }>(
        "GET",
        "/api/preferences",
      );
      const patched = await request("PATCH", "/api/preferences", {
        revision: current.body.revision,
        set: { "hooks.toolDescriptions": value },
      });
      assert.equal(patched.status, 200);
    };
    await request("PUT", "/api/tools/descriptions", {
      descriptions: { stub_report: "Prints a heron report." },
    });
    await hook(false);
    const own = await ask(conversation.id, "list your tools");
    assert.match(own, /stub_report: Print a numbered report/);
    await hook(null);
    const mine = await ask(conversation.id, "list your tools");
    assert.match(mine, /stub_report: Prints a heron report\./);
    await request("PUT", "/api/tools/descriptions", {
      descriptions: { stub_report: null },
    });
  });

  test("a tool's rule for the machine changes how its output is kept, and null goes back", async () => {
    const before = (await request<ToolCatalog>("GET", "/api/tools")).body;
    const own = before.groups
      .flatMap((group) => group.tools)
      .find((item) => item.name === "stub_report");
    assert.deepEqual(own?.rules, { replay: "safe" });
    const set = await request<ToolCatalog>("PUT", "/api/tools/rules", {
      rules: { stub_report: { maxLines: 50, retain: "tail" } },
    });
    assert.equal(set.status, 200);
    assert.deepEqual(set.body.rules?.stub_report, {
      maxLines: 50,
      retain: "tail",
    });
    const cut = await ask(conversation.id, "run the tool please");
    const lines = Number(/printed (\d+) lines/.exec(cut)?.[1]);
    assert.ok(lines > 0 && lines <= 60, cut);
    // The cut is a diagnostic beside the output, not in it, and the call's duration comes along.
    const result = (await allItems(core.url, cookie, 100, conversation.id))
      .filter((item) => item.kind === "toolResult")
      .at(-1);
    assert.ok(result?.kind === "toolResult");
    assert.ok((result.diagnostics?.length ?? 0) > 0, JSON.stringify(result));
    assert.doesNotMatch(result.output.text, /<harness>/);
    assert.equal(typeof result.durationMs, "number");
    const unknown = await request("PUT", "/api/tools/rules", {
      rules: { no_such_tool: { replay: "safe" } },
    });
    assert.equal(unknown.status, 404);
    const back = await request<ToolCatalog>("PUT", "/api/tools/rules", {
      rules: { stub_report: null },
    });
    assert.equal(back.body.rules?.stub_report, undefined);
  });

  test("with the review hook on, a final answer is sent back once", async () => {
    const setPreference = async (key: string, value: unknown) => {
      const current = await request<{ revision: number }>(
        "GET",
        "/api/preferences",
      );
      await request("PATCH", "/api/preferences", {
        revision: current.body.revision,
        set: { [key]: value },
      });
    };
    await setPreference("hooks.review", true);
    const fresh = (
      await request<ConversationInfo>("POST", "/api/conversations", {})
    ).body;
    try {
      await ask(fresh.id, "a short note on wrens");
      await until(async () => {
        const found = await allItems(core.url, cookie, 50, fresh.id);
        const idle = !(
          await request<Workspace>("GET", "/api/workspace")
        ).body.conversations.find((item) => item.id === fresh.id)?.busy;
        return idle &&
          found.filter((item) => item.kind === "assistant").length >= 2
          ? true
          : undefined;
      });
      const items = await allItems(core.url, cookie, 50, fresh.id);
      const users = items.filter((item) => item.kind === "user");
      assert.equal(users.length, 2);
      assert.match(
        users[1]?.kind === "user" ? users[1].text.text : "",
        /^Before this answer stands/,
      );
      assert.equal(items.filter((item) => item.kind === "assistant").length, 2);
    } finally {
      await setPreference("hooks.review", null);
    }
  });

  test("a project's own run settings: set, used by its conversations, and null goes back", async () => {
    const set = await request<Project>("PATCH", `/api/projects/${project.id}`, {
      model: { provider: "stub", modelId: "stub-1" },
      thinkingLevel: "high",
      autoCompaction: false,
      compaction: { reserveTokens: 20000 },
      review: true,
    });
    assert.equal(set.status, 200);
    assert.deepEqual(set.body.model, { provider: "stub", modelId: "stub-1" });
    assert.equal(set.body.thinkingLevel, "high");
    assert.equal(set.body.autoCompaction, false);
    assert.deepEqual(set.body.compaction, { reserveTokens: 20000 });
    assert.equal(set.body.review, true);
    // A new conversation in the project starts with its model, and its answers are reviewed though the machine's
    // review hook is off.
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
    await until(async () => {
      const users = (await allItems(core.url, cookie, 50, fresh.id)).filter(
        (item) => item.kind === "user",
      );
      return users.length >= 2 ? true : undefined;
    });
    const back = await request<Project>(
      "PATCH",
      `/api/projects/${project.id}`,
      {
        model: null,
        thinkingLevel: null,
        autoCompaction: null,
        compaction: { reserveTokens: null },
        review: null,
      },
    );
    for (const key of [
      "model",
      "thinkingLevel",
      "autoCompaction",
      "compaction",
      "review",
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
  });
});
