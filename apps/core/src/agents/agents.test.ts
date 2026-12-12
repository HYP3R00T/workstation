import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import type {
  AgentDefCatalog,
  ConversationInfo,
  Item,
} from "@workstation/protocol";
import { startCore } from "../core.ts";
import { silentLogger } from "../logging/logger.ts";
import { allItems, assistantText, signIn, until } from "../testing/helpers.ts";
import { agentRoots, listOf, scanAgents } from "./scan.ts";

const agent = (name: string, description: string, extra = "") =>
  `---\nname: ${name}\ndescription: ${description}\n${extra}---\n\nYou are ${name}.\n`;

async function write(path: string, text: string): Promise<void> {
  await mkdir(join(path, ".."), { recursive: true });
  await writeFile(path, text);
}

describe("agent definitions", () => {
  let dir: string;
  before(async () => {
    dir = await mkdtemp(join(tmpdir(), "ws-agents-"));
  });
  after(() => rm(dir, { recursive: true, force: true }));

  test("lists read comma lists and YAML lines", () => {
    assert.deepEqual(listOf("Read, Grep,Glob"), ["Read", "Grep", "Glob"]);
    assert.deepEqual(listOf("- Read - Grep"), ["Read", "Grep"]);
    assert.equal(listOf(""), undefined);
  });

  test("finds agents in every root, nearest first, and marks shadowed ones", async () => {
    const home = join(dir, "home");
    const ws = join(dir, "ws");
    const project = join(dir, "project");
    await mkdir(join(project, ".git"), { recursive: true });
    await write(
      join(project, ".claude", "agents", "reviewer.md"),
      agent(
        "reviewer",
        "Project reviewer.",
        "tools: Read, Grep\nmodel: haiku\n",
      ),
    );
    await write(
      join(ws, "agents", "reviewer.md"),
      agent("reviewer", "Machine reviewer."),
    );
    await write(
      join(ws, "agents", "athena.md"),
      agent(
        "athena",
        "Coordinates.",
        "role: coordinator\npersona: athena\nbackends: workstation, codex\nmaxTurns: 12\nskills: a, b\n",
      ),
    );
    await write(join(ws, "agents", "notes.md"), "Just documentation.\n");
    await write(
      join(ws, "agents", "bad.md"),
      "---\nname: bad\n---\nNo description.\n",
    );
    await write(
      join(
        home,
        ".claude",
        "plugins",
        "marketplaces",
        "egm",
        "agents",
        "style.md",
      ),
      agent("egm-style", "Copy editor."),
    );
    const roots = await agentRoots({
      folder: project,
      userHome: home,
      workstationHome: ws,
    });
    const { agents, roots: info } = await scanAgents(roots);
    const byPath = (name: string) => agents.filter((a) => a.name === name);
    const [project1, machine] = byPath("reviewer");
    assert.equal(project1?.status, "ok");
    assert.equal(project1?.scope, "project");
    assert.deepEqual(project1?.tools, ["Read", "Grep"]);
    assert.equal(project1?.model, "haiku");
    assert.equal(project1?.editable, false);
    assert.equal(machine?.status, "shadowed");
    assert.equal(machine?.shadowedBy, project1?.path);
    assert.equal(machine?.editable, true);
    const athena = byPath("athena")[0];
    assert.equal(athena?.role, "coordinator");
    assert.deepEqual(athena?.backends, ["workstation", "codex"]);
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
    assert.equal(plugin?.editable, false);
    assert.ok((plugin?.listingTokens ?? 0) > 0);
    assert.equal(info.find((r) => r.label === "Workstation")?.count, 3);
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
      const request = async <T>(
        method: string,
        path: string,
        body?: unknown,
      ) => {
        const response = await fetch(`${core.url}${path}`, {
          method,
          headers: {
            cookie,
            origin: core.url,
            ...(body === undefined
              ? {}
              : { "content-type": "application/json" }),
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
        return { status: response.status, body: (await response.json()) as T };
      };
      const first = await request<AgentDefCatalog>("GET", "/api/agent-defs");
      assert.equal(first.body.agents.length, 1);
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
        saved.body.agents.map((a) => [a.name, a.editable]).sort(),
        [
          ["explorer", false],
          ["mine", true],
        ],
      );
      const gone = await request<AgentDefCatalog>(
        "DELETE",
        "/api/agent-defs?name=mine",
      );
      assert.deepEqual(
        gone.body.agents.map((a) => a.name),
        ["explorer"],
      );
    } finally {
      await core.close();
      await rm(base, { recursive: true, force: true });
    }
  });
});

describe("using agents", () => {
  test("subagent plays a named agent, the prompt lists agents, and a fork skill points at its agent", async () => {
    const base = await mkdtemp(join(tmpdir(), "ws-agents-use-"));
    const userHome = join(base, "home");
    await write(
      join(userHome, ".claude", "agents", "reviewer.md"),
      agent("reviewer", "Checks notes.", "model: haiku\n"),
    );
    await write(
      join(userHome, ".claude", "skills", "audit", "SKILL.md"),
      "---\nname: audit\ndescription: Audit a note.\ncontext: fork\nagent: reviewer\n---\n\nAudit it.\n",
    );
    const core = await startCore({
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
      const request = async <T>(
        method: string,
        path: string,
        body?: unknown,
      ) => {
        const response = await fetch(`${core.url}${path}`, {
          method,
          headers: {
            cookie,
            origin: core.url,
            ...(body === undefined
              ? {}
              : { "content-type": "application/json" }),
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
        return { status: response.status, body: (await response.json()) as T };
      };
      const id = (
        await request<ConversationInfo>("POST", "/api/conversations", {})
      ).body.id;
      await request("PUT", `/api/conversations/${id}/tools`, {
        tools: { subagent: true },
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
                item.kind === "toolResult" && item.name === "subagent",
            );
            return found.length === 0 ? undefined : found;
          },
          30_000,
          "the subagent's result",
        );
      await send("delegate to reviewer: a short note on herons");
      const first = (await results())[0];
      assert.equal(first?.isError, false);
      assert.match(
        first?.output.text ?? "",
        /^Short answer to: You are the reviewer agent: Checks notes\./,
      );
      // An unknown name is refused with the names that exist.
      await send("delegate to nobody: a short note");
      const refused = await until(
        async () => (await results()).find((item) => item.isError === true),
        30_000,
        "the refusal",
      );
      assert.match(
        refused.output.text,
        /No agent is called "nobody"\. Agents: reviewer\./,
      );
      // The prompt lists the agents.
      await send("show the system prompt");
      const prompt = await until(
        async () => {
          const last = (await allItems(core.url, cookie, 100, id))
            .filter((item) => item.kind === "assistant")
            .at(-1);
          const text = last === undefined ? "" : assistantText(last);
          return /Agents you can start/.test(text) ? text : undefined;
        },
        30_000,
        "the prompt",
      );
      assert.match(prompt, /- reviewer: Checks notes\./);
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

describe("personas", () => {
  test("are saved as files, listed, and spoken as by an agent that names one", async () => {
    const base = await mkdtemp(join(tmpdir(), "ws-personas-"));
    const userHome = join(base, "home");
    await write(
      join(userHome, ".claude", "agents", "scribe.md"),
      agent("scribe", "Writes notes.", "persona: athena\n"),
    );
    const core = await startCore({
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
      const request = async <T>(
        method: string,
        path: string,
        body?: unknown,
      ) => {
        const response = await fetch(`${core.url}${path}`, {
          method,
          headers: {
            cookie,
            origin: core.url,
            ...(body === undefined
              ? {}
              : { "content-type": "application/json" }),
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
        return { status: response.status, body: (await response.json()) as T };
      };
      type Catalog = {
        personas: {
          name: string;
          tone?: string;
          avatar?: string;
          instructions: string;
          status: string;
        }[];
      };
      assert.deepEqual(
        (await request<Catalog>("GET", "/api/personas")).body.personas,
        [],
      );
      const text =
        "---\nname: athena\ndescription: The calm coordinator.\navatar: Juno\ntone: concise\n---\n\nPlan first.\n";
      const saved = await request<Catalog>("PUT", "/api/personas", {
        name: "athena",
        text,
      });
      assert.equal(saved.body.personas[0]?.name, "athena");
      assert.equal(saved.body.personas[0]?.tone, "concise");
      assert.equal(saved.body.personas[0]?.avatar, "Juno");
      assert.equal(saved.body.personas[0]?.instructions, "Plan first.");
      const id = (
        await request<ConversationInfo>("POST", "/api/conversations", {})
      ).body.id;
      await request("PUT", `/api/conversations/${id}/tools`, {
        tools: { subagent: true },
      });
      await request("POST", `/api/conversations/${id}/messages`, {
        clientId: randomUUID(),
        text: "delegate to scribe: a short note",
      });
      const result = await until(
        async () =>
          (await allItems(core.url, cookie, 100, id)).find(
            (item): item is Extract<Item, { kind: "toolResult" }> =>
              item.kind === "toolResult" && item.name === "subagent",
          ),
        30_000,
        "the subagent's result",
      );
      assert.match(
        result.output.text,
        /You are the scribe agent: Writes notes\.\s+You speak as athena\./,
      );
      const gone = await request<Catalog>(
        "DELETE",
        "/api/personas?name=athena",
      );
      assert.deepEqual(gone.body.personas, []);
    } finally {
      await core.close();
      await rm(base, { recursive: true, force: true });
    }
  });
});
