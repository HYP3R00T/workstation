import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  ActiveAgent,
  AgentDefCatalog,
  ConversationInfo,
  Item,
  Workspace,
} from "@workstation/protocol";
import { afterAll, beforeAll, describe, test } from "vitest";
import { silentLogger } from "../../base/logging/logger.ts";
import { listOf } from "../../base/shared/frontmatter-lists.ts";
import { startCore } from "../../core.ts";
import {
  allItems,
  assistantText,
  client,
  signIn,
  until,
} from "../../testing/helpers.ts";
import { askMessage, parseHash } from "./be.ts";
import { agentRoots, scanAgents } from "./scan.ts";
import { resolveAgents } from "./switches.ts";
import { mapToolName, narrowTools } from "./tools.ts";
import { toneText, voiceText } from "./voice.ts";

const agent = (name: string, description: string, extra = "") =>
  `---\nname: ${name}\ndescription: ${description}\n${extra}---\n\nYou are ${name}.\n`;

async function write(path: string, text: string): Promise<void> {
  await mkdir(join(path, ".."), { recursive: true });
  await writeFile(path, text);
}

/** Not one of Workstation's own profiles, which every scan ends with. */
const notBuiltin = (agent: { scope: string }) => agent.scope !== "builtin";

describe("agent definitions", () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "ws-agents-"));
  });
  afterAll(() => rm(dir, { recursive: true, force: true }));

  test("lists read comma lists and YAML lines", () => {
    assert.deepEqual(listOf("Read, Grep,Glob"), ["Read", "Grep", "Glob"]);
    assert.deepEqual(listOf("- Read - Grep"), ["Read", "Grep"]);
    assert.equal(listOf(""), undefined);
  });

  test("finds agents in every root, nearest first, and marks shadowed ones", async () => {
    const home = join(dir, "home");
    const project = join(dir, "project");
    await mkdir(join(project, ".git"), { recursive: true });
    await write(
      join(project, ".agents", "agents", "reviewer.md"),
      agent(
        "reviewer",
        "Project reviewer.",
        "tools: Read, Grep\nmodel: haiku\nmode: ask\n",
      ),
    );
    await write(
      join(project, ".claude", "agents", "reviewer.md"),
      agent("reviewer", "Claude project reviewer."),
    );
    await write(
      join(home, ".agents", "agents", "reviewer.md"),
      agent("reviewer", "Machine reviewer."),
    );
    await write(
      join(home, ".agents", "agents", "athena.md"),
      agent(
        "athena",
        "Coordinates.",
        "role: coordinator\ntone: calm and dry\navatar: Juno\ncolor: teal\nmaxTurns: 12\nskills: a, b\n",
      ),
    );
    await write(
      join(home, ".agents", "agents", "notes.md"),
      "Just documentation.\n",
    );
    await write(
      join(home, ".agents", "agents", "bad.md"),
      "---\nname: bad\n---\nNo description.\n",
    );
    await write(
      join(home, "egm", "agents", "style.md"),
      agent("egm-style", "Copy editor."),
    );
    const roots = await agentRoots({
      folder: project,
      userHome: home,
      owner: join(home, "Workstation"),
      installed: [{ id: "egm@shop", folder: join(home, "egm") }],
    });
    assert.deepEqual(
      roots.map((root) => [root.label, root.extra]),
      [
        ["Project .agents", false],
        ["Workstation", false],
        ["Your .agents", false],
        ["Project .claude", true],
        ["Claude Code", true],
        ["egm", true],
        // Workstation's own profiles are read last, so any file above with the same name replaces one.
        ["Built in", false],
      ],
    );
    const { agents, roots: info } = await scanAgents(roots);
    const byPath = (name: string) => agents.filter((a) => a.name === name);
    const [project1, machine, claudeProject] = byPath("reviewer");
    assert.equal(project1?.status, "ok");
    assert.equal(project1?.scope, "project");
    assert.deepEqual(project1?.tools, ["Read", "Grep"]);
    assert.equal(project1?.model, "haiku");
    assert.equal(project1?.mode, "ask");
    assert.equal(project1?.editable, false);
    assert.equal(machine?.status, "shadowed");
    assert.equal(machine?.shadowedBy, project1?.path);
    assert.equal(machine?.editable, true);
    assert.equal(claudeProject?.status, "shadowed");
    const athena = byPath("athena")[0];
    assert.equal(athena?.role, "coordinator");
    assert.equal(athena?.tone, "calm and dry");
    assert.equal(athena?.avatar, "Juno");
    assert.equal(athena?.color, "teal");
    assert.equal(athena?.mode, undefined);
    assert.deepEqual(athena?.skills, ["a", "b"]);
    assert.equal(athena?.maxTurns, 12);
    assert.equal(athena?.instructions, "You are athena.");
    assert.equal(byPath("bad")[0]?.status, "problem");
    assert.equal(
      agents.some((a) => a.path.endsWith("notes.md")),
      false,
    );
    const plugin = byPath("egm-style")[0];
    assert.equal(plugin?.scope, "plugin");
    assert.equal(plugin?.label, "egm");
    const [off] = resolveAgents(
      plugin === undefined ? [] : [plugin],
      { defaults: { "egm-style": true } },
      { defaults: { "plugin:egm@shop": false } },
    );
    assert.equal(off?.enabled, false);
    assert.equal(plugin?.editable, false);
    assert.ok((plugin?.listingTokens ?? 0) > 0);
    assert.equal(info.find((r) => r.label === "Your .agents")?.count, 3);
  });

  test("the read-only extras can be switched off", async () => {
    const home = join(dir, "extras-home");
    await write(
      join(home, ".claude", "agents", "claude-one.md"),
      agent("claude-one", "From .claude."),
    );
    await write(
      join(home, "egm", "agents", "p.md"),
      agent("plugin-one", "From a plugin."),
    );
    await write(
      join(home, ".agents", "agents", "own.md"),
      agent("own", "Shared."),
    );
    const names = async (sources: { claude?: boolean; plugins?: boolean }) =>
      (
        await scanAgents(
          await agentRoots({
            userHome: home,
            owner: join(home, "Workstation"),
            sources,
            installed: [{ id: "egm@shop", folder: join(home, "egm") }],
          }),
        )
      ).agents
        .filter(notBuiltin)
        .map((a) => a.name)
        .sort();
    assert.deepEqual(await names({}), ["claude-one", "own", "plugin-one"]);
    assert.deepEqual(await names({ claude: false }), ["own", "plugin-one"]);
    assert.deepEqual(await names({ plugins: false }), ["claude-one", "own"]);
    assert.deepEqual(await names({ claude: false, plugins: false }), ["own"]);
  });

  test("added folders are read last and a hidden folder is counted but not scanned", async () => {
    const home = join(dir, "home-added");
    const extra = join(dir, "extra-agents");
    await write(
      join(home, ".agents", "agents", "own.md"),
      agent("own", "Shared."),
    );
    await write(
      join(extra, "added.md"),
      agent("added", "From an added folder."),
    );
    const scan = async (hidden: string[]) =>
      scanAgents(
        await agentRoots({
          userHome: home,
          owner: join(home, "Workstation"),
          custom: [extra],
          hidden,
        }),
      );
    const shown = await scan([]);
    assert.deepEqual(
      shown.agents
        .filter(notBuiltin)
        .map((a) => a.name)
        .sort(),
      ["added", "own"],
    );
    const added = shown.roots.find((root) => root.path === extra);
    assert.equal(added?.custom, true);
    assert.equal(added?.active, true);
    assert.equal(added?.scope, "custom");
    const hidden = await scan([extra]);
    assert.deepEqual(
      hidden.agents.filter(notBuiltin).map((a) => a.name),
      ["own"],
    );
    const off = hidden.roots.find((root) => root.path === extra);
    assert.equal(off?.active, false);
    assert.equal(off?.count, 1);
  });

  test("a removed folder is left out of the list and its agents are not read", async () => {
    const home = join(dir, "home-removed");
    await write(
      join(home, ".claude", "agents", "c.md"),
      agent("claude-only", "From .claude."),
    );
    const claude = join(home, ".claude", "agents");
    const scan = async (removed: string[]) =>
      scanAgents(
        await agentRoots({
          userHome: home,
          owner: join(home, "Workstation"),
          removed,
        }),
      );
    const before = await scan([]);
    assert.ok(before.roots.some((root) => root.path === claude));
    const after = await scan([claude]);
    assert.ok(!after.roots.some((root) => root.path === claude));
    assert.deepEqual(after.agents.filter(notBuiltin), []);
  });

  test("three levels of switches decide which agents are on", () => {
    const found = [
      { name: "a", status: "ok" },
      { name: "b", status: "ok" },
      { name: "c", status: "shadowed" },
    ] as unknown as Parameters<typeof resolveAgents>[0];
    const state = (levels: Parameters<typeof resolveAgents>[1]) =>
      Object.fromEntries(
        resolveAgents(found, levels).map((a) => [
          a.name,
          `${a.enabled}:${a.source}`,
        ]),
      );
    assert.deepEqual(state({}), {
      a: "true:agent",
      b: "true:agent",
      c: "false:agent",
    });
    assert.deepEqual(
      state({
        defaults: { a: false, c: true },
        project: { a: true, b: false },
        conversation: { b: true },
      }),
      { a: "true:project", b: "true:conversation", c: "false:agent" },
    );
  });

  test("#name is read only at the start of a message", () => {
    assert.deepEqual(parseHash("#"), { kind: "clear" });
    assert.deepEqual(parseHash("  #  "), { kind: "clear" });
    assert.deepEqual(parseHash("#critic"), {
      kind: "agent",
      name: "critic",
      rest: "",
    });
    assert.deepEqual(parseHash("#critic. review this\nplease"), {
      kind: "agent",
      name: "critic",
      rest: "review this\nplease",
    });
    // A Markdown heading and a mid-sentence hash are text.
    assert.equal(parseHash("# Title"), undefined);
    assert.equal(parseHash("see #critic"), undefined);
  });

  test("the hand-over names the agent and keeps the whole request", () => {
    const text = askMessage("reviewer", "Check the notes.\nAll of them.");
    assert.match(text, /call the agent tool with agent "reviewer"/);
    assert.ok(text.endsWith("Check the notes.\nAll of them."));
  });

  test("a Claude tool name maps to ours and a tool only narrows", () => {
    const has = (name: string) => ["read", "write", "bash"].includes(name);
    assert.deepEqual(mapToolName("Read", has), ["read"]);
    assert.deepEqual(mapToolName("Grep", has), ["read"]);
    assert.deepEqual(mapToolName("bash", has), ["bash"]);
    assert.deepEqual(mapToolName("Edit", has), []);
    assert.deepEqual(mapToolName("Task", has), []);
    assert.deepEqual(
      mapToolName("Task", (name) => name === "agent"),
      ["agent"],
    );
    const available = [{ name: "read" }, { name: "subagent" }];
    assert.deepEqual(narrowTools(undefined, available, has), {
      tools: available,
      problems: [],
    });
    const narrowed = narrowTools(
      ["Read", "Bash", "Task", "subagent"],
      available,
      (name) => has(name) || name === "subagent",
    );
    assert.deepEqual(
      narrowed.tools.map((tool) => tool.name),
      ["read", "subagent"],
    );
    // A tool that is off is never turned on; an unknown one is reported.
    assert.deepEqual(narrowed.problems, [
      { name: "Bash", problem: "off" },
      { name: "Task", problem: "unknown" },
    ]);
  });

  test("a known tone has its wording and any other is used as written", () => {
    assert.match(toneText("Concise") ?? "", /short and to the point/);
    assert.equal(toneText("dry, with a rhyme"), "dry, with a rhyme");
    assert.equal(toneText("  "), undefined);
    assert.match(
      voiceText({ name: "ada", tone: "formal", instructions: "Plan." }),
      /You speak as ada\.[\s\S]*precise[\s\S]*Plan\./,
    );
  });
});

describe("agent definitions through Core", () => {
  test("lists found agents, saves and removes the owner's own", async () => {
    const base = await mkdtemp(join(tmpdir(), "ws-agents-core-"));
    const userHome = join(base, "home");
    await write(
      join(userHome, ".claude", "agents", "explorer.md"),
      agent("explorer", "Looks around."),
    );
    const core = await startCore({
      scripted: true,
      home: join(base, "data"),
      port: 0,
      stubTokensPerSecond: 0,
      stubToolLineDelayMs: 0,
      log: silentLogger,
      picker: null,
      userHome,
    });
    try {
      const cookie = await signIn(core.url, core.home.token);
      const request = client(() => ({ url: core.url, cookie }));
      const first = await request<AgentDefCatalog>("GET", "/api/agent-defs");
      // Workstation's own profiles are listed after the owner's, read-only.
      assert.deepEqual(
        first.body.agents
          .filter((a) => a.scope === "builtin")
          .map((a) => a.name),
        ["athena", "coordinator", "worker"],
      );
      assert.equal(first.body.agents.filter(notBuiltin).length, 1);
      assert.equal(first.body.agents[0]?.name, "explorer");
      assert.equal(first.body.agents[0]?.editable, false);
      const bad = await request<{ error: string }>("PUT", "/api/agent-defs", {
        name: "mine",
        text: agent("other", "Wrong name."),
      });
      assert.equal(bad.status, 400);
      const saved = await request<AgentDefCatalog>("PUT", "/api/agent-defs", {
        name: "mine",
        text: agent("mine", "My own."),
      });
      assert.deepEqual(
        saved.body.agents
          .filter(notBuiltin)
          .map((a) => [a.name, a.editable])
          .sort(),
        [
          ["explorer", false],
          ["mine", true],
        ],
      );
      // It is written to the shared folder, not to Workstation's own.
      assert.equal(
        saved.body.agents.find((a) => a.name === "mine")?.path,
        join(userHome, "Workstation", "agents", "mine.md"),
      );
      const gone = await request<AgentDefCatalog>(
        "DELETE",
        "/api/agent-defs?name=mine",
      );
      assert.deepEqual(
        gone.body.agents.filter(notBuiltin).map((a) => a.name),
        ["explorer"],
      );
    } finally {
      await core.close();
      await rm(base, { recursive: true, force: true });
    }
  });
});

describe("using agents", () => {
  test("the agent tool plays a named agent, a plain prompt lists none, and a fork skill points at its agent", async () => {
    const base = await mkdtemp(join(tmpdir(), "ws-agents-use-"));
    const userHome = join(base, "home");
    await write(
      join(userHome, ".claude", "agents", "reviewer.md"),
      agent("reviewer", "Checks notes.", "model: haiku\nskills: herons\n"),
    );
    await write(
      join(userHome, ".agents", "skills", "herons", "SKILL.md"),
      "---\nname: herons\ndescription: About herons.\n---\n\nHerons stand still.\n",
    );
    await write(
      join(userHome, ".claude", "agents", "reader.md"),
      agent("reader", "Reads.", "tools: Read, Bash\ndisallowedTools: Bash\n"),
    );
    await write(
      join(userHome, ".claude", "skills", "audit", "SKILL.md"),
      "---\nname: audit\ndescription: Audit a note.\ncontext: fork\nagent: reviewer\n---\n\nAudit it.\n",
    );
    // What is in an agent's own folder is for it alone.
    const keeper = join(userHome, ".agents", "agents", "keeper");
    await write(join(keeper, "keeper.md"), agent("keeper", "Keeps bees."));
    await write(
      join(keeper, "skills", "bees", "SKILL.md"),
      "---\nname: bees\ndescription: About bees.\n---\n\nBees dance the way.\n",
    );
    const core = await startCore({
      scripted: true,
      home: join(base, "data"),
      port: 0,
      stubTokensPerSecond: 0,
      stubToolLineDelayMs: 0,
      log: silentLogger,
      picker: null,
      userHome,
    });
    try {
      const cookie = await signIn(core.url, core.home.token);
      const request = client(() => ({ url: core.url, cookie }));
      const id = (
        await request<ConversationInfo>("POST", "/api/conversations", {})
      ).body.id;
      await request("PUT", `/api/conversations/${id}/tools`, {
        tools: { agent: true },
      });
      const send = (text: string) =>
        request("POST", `/api/conversations/${id}/messages`, {
          clientId: randomUUID(),
          text,
        });
      const results = () =>
        until(
          async () => {
            const found = (await allItems(core.url, cookie, 100, id)).filter(
              (item): item is Extract<Item, { kind: "toolResult" }> =>
                item.kind === "toolResult" && item.name === "agent",
            );
            return found.length === 0 ? undefined : found;
          },
          30_000,
          "the subagent's result",
        );
      await send("delegate to reviewer: a short note on herons");
      const first = (await results())[0];
      assert.equal(first?.isError, false);
      assert.match(first?.output.text ?? "", /^Short answer to: a short note/);
      // The call records which child conversation it ran in, so a card can open it.
      assert.equal(typeof first?.conversationId, "number");
      // Its file's tools are the only ones it has.
      await send("delegate to reader: list your tools");
      const tools = await until(
        async () => (await results())[1]?.output.text,
        30_000,
        "the reader's tools",
      );
      assert.match(tools, /\bread\b/);
      assert.doesNotMatch(tools, /^\W*(bash|write|edit|agent)\b/m);
      // The agent's instructions are in the child's system instructions, not in its first message (which is the bare
      // task, as above): the stub answers "show the instructions" with that part of the prompt it was given.
      await send(
        "delegate to reviewer: show the instructions about reviewer agent",
      );
      const system = await until(
        async () =>
          (await results()).find((item) =>
            /You are the reviewer agent: Checks notes/.test(item.output.text),
          ),
        30_000,
        "the child's instructions",
      );
      assert.equal(system.isError, false);
      // With the skill its file names.
      await send(
        "delegate to reviewer: show the instructions about herons stand",
      );
      await until(
        async () =>
          (await results()).some((item) =>
            /Herons stand still/.test(item.output.text),
          ) || undefined,
        30_000,
        "the child's skill",
      );
      // And one that is in its own folder, which no other agent gets.
      const asked = async (name: string) => {
        const before = (await results()).length;
        await send(
          `delegate to ${name}: show the instructions about bees dance`,
        );
        return until(
          async () => (await results())[before]?.output.text,
          30_000,
          `the skills of ${name}`,
        );
      };
      assert.match(await asked("keeper"), /Bees dance the way/);
      assert.doesNotMatch(await asked("reviewer"), /Bees dance the way/);
      // An unknown name is refused with the names that exist.
      await send("delegate to nobody: a short note");
      const refused = await until(
        async () => (await results()).find((item) => item.isError === true),
        30_000,
        "the refusal",
      );
      assert.match(
        refused.output.text,
        /No agent is called "nobody"\. Agents: keeper, reader, reviewer\./,
      );
      // A plain conversation's prompt does not list the agents: it starts one by a name it is given. (A coordinator's
      // does.)
      await send("show the system prompt");
      const prompt = await until(
        async () => {
          const last = (await allItems(core.url, cookie, 100, id))
            .filter((item) => item.kind === "assistant")
            .at(-1);
          const text = last === undefined ? "" : assistantText(last);
          return /You run inside Workstation/.test(text) ? text : undefined;
        },
        30_000,
        "the prompt",
      );
      assert.doesNotMatch(prompt, /Agents you can start/);
      const skills = await request<{
        skills: { name: string; fork?: boolean; agent?: string }[];
      }>("GET", "/api/skills");
      const audit = skills.body.skills.find((skill) => skill.name === "audit");
      assert.equal(audit?.fork, true);
      assert.equal(audit?.agent, "reviewer");
    } finally {
      await core.close();
      await rm(base, { recursive: true, force: true });
    }
  });
});

/** A Core on a temporary home with a request helper that signs in once. */
async function withCore(
  files: Record<string, string>,
  body: (tools: {
    core: Awaited<ReturnType<typeof startCore>>;
    cookie: string;
    base: string;
    request: <T>(
      method: string,
      path: string,
      body?: unknown,
    ) => Promise<{ status: number; body: T }>;
  }) => Promise<void>,
) {
  const base = await mkdtemp(join(tmpdir(), "ws-agents-be-"));
  const userHome = join(base, "home");
  for (const [path, text] of Object.entries(files))
    await write(join(base, path), text);
  const core = await startCore({
    scripted: true,
    home: join(base, "data"),
    port: 0,
    stubTokensPerSecond: 0,
    stubToolLineDelayMs: 0,
    log: silentLogger,
    picker: null,
    userHome,
  });
  try {
    const cookie = await signIn(core.url, core.home.token);
    const request = client(() => ({ url: core.url, cookie }));
    await body({ core, cookie, base, request });
  } finally {
    await core.close();
    await rm(base, { recursive: true, force: true });
  }
}

describe("switches through Core", () => {
  test("agents are on until a level switches them off, and the model's list follows", async () => {
    await withCore(
      {
        "home/.agents/agents/critic.md": agent("critic", "Finds flaws."),
        "home/.agents/agents/writer.md": agent("writer", "Writes."),
      },
      async ({ request }) => {
        const names = (catalog: AgentDefCatalog) =>
          catalog.agents
            .filter((a) => a.enabled && notBuiltin(a))
            .map((a) => a.name);
        const first = await request<AgentDefCatalog>("GET", "/api/agent-defs");
        assert.deepEqual(names(first.body), ["critic", "writer"]);
        const off = await request<AgentDefCatalog>(
          "PUT",
          "/api/agent-defs/switches",
          { agents: { writer: false } },
        );
        assert.deepEqual(names(off.body), ["critic"]);
        assert.deepEqual(off.body.defaults, { writer: false });
        const id = (
          await request<ConversationInfo>("POST", "/api/conversations", {})
        ).body.id;
        // The conversation's own switch wins over the defaults; null follows them again.
        await request("PUT", `/api/conversations/${id}/agents`, {
          agents: { writer: true },
        });
        const allowed = await request<{ error: string }>(
          "POST",
          `/api/conversations/${id}/messages`,
          { clientId: randomUUID(), text: "#writer a short note" },
        );
        assert.equal(allowed.status, 200);
        await request("PUT", `/api/conversations/${id}/agents`, {
          agents: { writer: null },
        });
        const refused = await request<{ error: string }>(
          "POST",
          `/api/conversations/${id}/messages`,
          { clientId: randomUUID(), text: "#writer a short note" },
        );
        assert.equal(refused.status, 404);
        assert.match(refused.body.error, /No agent is called writer\./);
      },
    );
  });
});

describe("#name through Core", () => {
  const files = {
    "home/.agents/agents/critic.md": agent(
      "critic",
      "Finds flaws in plans.",
      "tone: dry as a bone\nskills: helper\ntools: Task, Bash, Juggle\navatar: Juno\ncolor: teal\nmodel: gpt-nowhere\n",
    ),
    "home/.agents/agents/reviewer.md": agent(
      "reviewer",
      "Checks notes.",
      "mode: ask\n",
    ),
    "home/.agents/agents/boxed.md": agent(
      "boxed",
      "Works without a shell.",
      "disallowedTools: bash\non: stub_report\n",
    ),
    "home/.agents/skills/helper/SKILL.md":
      "---\nname: helper\ndescription: Helps.\n---\n\nHelper steps go here.\n",
  };

  test("an agent a conversation becomes never has what it rules out, and has what it switches on", async () => {
    await withCore(files, async ({ core, cookie, request }) => {
      const project = (
        await request<{ id: string; sections?: unknown }>(
          "POST",
          "/api/projects",
          { name: "Box", folders: [core.home.root] },
        )
      ).body;
      const workspace = (await request<Workspace>("GET", "/api/workspace"))
        .body;
      const sectionId = workspace.sections.find(
        (section) => section.projectId === project.id,
      )?.id;
      const id = (
        await request<ConversationInfo>("POST", "/api/conversations", {
          sectionId,
        })
      ).body.id;
      const ask = async (text: string) => {
        const before = (await allItems(core.url, cookie, 100, id)).filter(
          (item) => item.kind === "assistant",
        ).length;
        await request("POST", `/api/conversations/${id}/messages`, {
          clientId: randomUUID(),
          text,
        });
        return until(
          async () => {
            const items = (await allItems(core.url, cookie, 100, id)).filter(
              (item) => item.kind === "assistant",
            );
            return items.length > before
              ? assistantText(items.at(-1) as Item)
              : undefined;
          },
          30_000,
          "the answer",
        );
      };
      // In a project folder the shell is on by default, and the test tool is off.
      const plain = await ask("list your tools");
      assert.match(plain, /^bash:/m);
      assert.doesNotMatch(plain, /^stub_report:/m);
      await ask("#boxed a short note");
      const boxed = await ask("list your tools");
      assert.doesNotMatch(boxed, /^bash:/m);
      assert.match(boxed, /^stub_report:/m);
      assert.match(boxed, /^read:/m);
    });
  });

  test("a new conversation starts as the agent the machine names, until that is cleared", async () => {
    await withCore(files, async ({ request }) => {
      const set = await request<AgentDefCatalog>(
        "PUT",
        "/api/agent-defs/switches",
        { agents: {}, startAs: "critic" },
      );
      assert.equal(set.body.startAs, "critic");
      const made = async () => {
        const id = (
          await request<ConversationInfo>("POST", "/api/conversations", {})
        ).body.id;
        return (
          await request<{ agent: ActiveAgent | null }>(
            "GET",
            `/api/conversations/${id}/agent`,
          )
        ).body.agent;
      };
      assert.equal((await made())?.name, "critic");
      const cleared = await request<AgentDefCatalog>(
        "PUT",
        "/api/agent-defs/switches",
        { agents: {}, startAs: null },
      );
      assert.equal(cleared.body.startAs, undefined);
      assert.equal(await made(), null);
    });
  });

  test("Be: the agent stays until changed, its instructions are added and the text goes without #name", async () => {
    await withCore(files, async ({ core, cookie, request }) => {
      const id = (
        await request<ConversationInfo>("POST", "/api/conversations", {})
      ).body.id;
      await request("PUT", `/api/conversations/${id}/tools`, {
        tools: { agent: true, bash: false },
      });
      const last = async () => {
        const items = await allItems(core.url, cookie, 100, id);
        return items.filter((item) => item.kind === "assistant").length;
      };
      const send = async (text: string) => {
        const before = await last();
        const sent = await request(
          "POST",
          `/api/conversations/${id}/messages`,
          {
            clientId: randomUUID(),
            text,
          },
        );
        assert.equal(sent.status, 200);
        return until(
          async () => {
            const items = (await allItems(core.url, cookie, 100, id)).filter(
              (item) => item.kind === "assistant",
            );
            return items.length > before && items.at(-1) !== undefined
              ? assistantText(items.at(-1) as Item)
              : undefined;
          },
          30_000,
          "the answer",
        );
      };
      // The model gets the text without the #name.
      assert.equal(
        await send("#critic a short note on herons"),
        "Short answer to: a short note on herons",
      );
      const active = await request<{ agent: ActiveAgent | null }>(
        "GET",
        `/api/conversations/${id}/agent`,
      );
      assert.equal(active.body.agent?.name, "critic");
      assert.equal(active.body.agent?.avatar, "Juno");
      assert.equal(active.body.agent?.color, "teal");
      assert.deepEqual(active.body.agent?.skills, ["helper"]);
      // A model the owner cannot use is shown as missing; the conversation's own is used.
      assert.equal(active.body.agent?.modelMissing, true);
      // Bash is off here and Juggle is not a tool: both are shown, neither turns anything on.
      assert.deepEqual(active.body.agent?.toolProblems, [
        { name: "Bash", problem: "off" },
        { name: "Juggle", problem: "unknown" },
      ]);
      // Its instructions, tone and listed skill are in the prompt of the next message, with no #name needed.
      const prompt = await send("show the system prompt");
      assert.match(prompt, /You are the critic agent: Finds flaws in plans\./);
      assert.match(prompt, /dry as a bone/);
      assert.match(prompt, /Helper steps go here\./);
      // Its tools only narrow the conversation's.
      const tools = await send("list your tools");
      assert.match(tools, /^agent:/m);
      assert.doesNotMatch(tools, /ask_human/);
      // A lone # drops it.
      const cleared = await request<{ agent: ActiveAgent | null }>(
        "PUT",
        `/api/conversations/${id}/agent`,
        { agent: null },
      );
      assert.equal(cleared.body.agent, null);
      assert.doesNotMatch(
        await send("show the system prompt"),
        /You are the critic agent/,
      );
    });
  });

  test("Be: a second #name replaces the first, a missing one is a 404, and a lone # is not a message", async () => {
    await withCore(files, async ({ request }) => {
      const id = (
        await request<ConversationInfo>("POST", "/api/conversations", {})
      ).body.id;
      const post = (text: string) =>
        request<{ error?: string }>(
          "POST",
          `/api/conversations/${id}/messages`,
          {
            clientId: randomUUID(),
            text,
          },
        );
      const missing = await post("#nobody hello");
      assert.equal(missing.status, 404);
      assert.match(missing.body.error ?? "", /No agent is called nobody\./);
      // No message to send after the name, so the agent control is the way.
      assert.equal((await post("#critic")).status, 400);
      assert.equal((await post("#")).status, 400);
      const set = await request<{ agent: ActiveAgent | null }>(
        "PUT",
        `/api/conversations/${id}/agent`,
        { agent: "critic" },
      );
      assert.equal(set.body.agent?.name, "critic");
      const info = (
        await request<{ conversations: ConversationInfo[] }>(
          "GET",
          "/api/workspace",
        )
      ).body.conversations.find((item) => item.id === id);
      assert.equal(info?.agent, "critic");
      // An Ask agent cannot be switched to; it needs a task.
      const ask = await request<{ error: string }>(
        "PUT",
        `/api/conversations/${id}/agent`,
        { agent: "reviewer" },
      );
      assert.equal(ask.status, 400);
      const unknown = await request("PUT", `/api/conversations/${id}/agent`, {
        agent: "nobody",
      });
      assert.equal(unknown.status, 404);
      // Switching the agent off leaves the conversation itself, shown as missing.
      await request("PUT", `/api/conversations/${id}/agents`, {
        agents: { critic: false },
      });
      const gone = await request<{ agent: ActiveAgent | null }>(
        "GET",
        `/api/conversations/${id}/agent`,
      );
      assert.equal(gone.body.agent?.missing, true);
      assert.equal(gone.body.agent?.name, "critic");
    });
  });

  test("Ask: mode ask hands the text to the agent as a child and the conversation stays itself", async () => {
    await withCore(files, async ({ core, cookie, request }) => {
      const id = (
        await request<ConversationInfo>("POST", "/api/conversations", {})
      ).body.id;
      const post = (text: string) =>
        request<{ error?: string }>(
          "POST",
          `/api/conversations/${id}/messages`,
          {
            clientId: randomUUID(),
            text,
          },
        );
      // With subagents off, the hand-over says so instead of failing in the model.
      await request("PUT", `/api/conversations/${id}/tools`, {
        tools: { agent: false },
      });
      const off = await post("#reviewer a short note");
      assert.equal(off.status, 409);
      assert.equal((await post("#reviewer")).status, 409);
      await request("PUT", `/api/conversations/${id}/tools`, {
        tools: { agent: true },
      });
      assert.equal((await post("#reviewer")).status, 400);
      // The stub model reads the task in the hand-over and starts the named agent, so the child's answer comes back.
      assert.equal(
        (await post("#reviewer delegate to reviewer: a short note")).status,
        200,
      );
      const result = await until(
        async () =>
          (await allItems(core.url, cookie, 100, id)).find(
            (item): item is Extract<Item, { kind: "toolResult" }> =>
              item.kind === "toolResult" && item.name === "agent",
          ),
        30_000,
        "the subagent's result",
      );
      assert.equal(result.isError, false);
      assert.match(result.output.text, /^Short answer to: a short note/);
      const active = await request<{ agent: ActiveAgent | null }>(
        "GET",
        `/api/conversations/${id}/agent`,
      );
      assert.equal(active.body.agent, null);
    });
  });
});
