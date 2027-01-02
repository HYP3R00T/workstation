// The common set: from the same files of the owner's and of a project, a conversation gets the same skills, agents,
// servers and tools whether Claude Code answers in it or a provider's model. What only one program has is named here,
// and is said before the program of a conversation is changed.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type {
  ConversationSetup,
  FinalPrompt,
  ProviderState,
  ToolCatalog,
} from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import { allItems, send, until } from "../../testing/helpers.ts";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../testing/scripted-core.ts";

const HERE = import.meta.dirname;
const SERVER = JSON.stringify({
  command: process.execPath,
  args: [join(HERE, "../../agent/tools/server/fixtures/notes.mjs")],
});
const PROGRAMS = ["pi", "claude-code"] as const;
type Program = (typeof PROGRAMS)[number];

let base: string;
let s: ScriptedCore;
let sectionId: string;
let pi: ProviderState["defaultModel"];

const write = async (path: string, text: string) => {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text);
};

/** The same things at one level: the owner's, or a project's. */
async function fill(folder: string, of: string): Promise<void> {
  await write(
    join(folder, "skills", `${of}-knots`, "SKILL.md"),
    `---\nname: ${of}-knots\ndescription: Ties the knots of ${of}.\n---\nTie a bowline for ${of}.\n`,
  );
  await write(
    join(folder, "agents", `${of}-sailor.md`),
    `---\nname: ${of}-sailor\ndescription: Sails for ${of}.\n---\nYou sail for ${of}.\n`,
  );
  await write(join(folder, "mcp", `${of}-log.json`), SERVER);
}

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), "ws-same-"));
  const account = join(base, "account");
  await mkdir(account);
  const project = join(base, "boats");
  await fill(join(project, ".agents"), "boats");
  s = await scriptedCore({
    userHome: join(base, "home"),
    claudeEnv: { CLAUDE_CONFIG_DIR: account },
  });
  await fill(s.core.data.root, "own");
  await s.request("POST", "/api/skills/refresh");
  await s.request("POST", "/api/agent-defs/refresh");
  const { revision } = (
    await s.request<{ revision: string }>("GET", "/api/preferences")
  ).body;
  await s.request("PATCH", "/api/preferences", {
    revision,
    set: { "claudeCode.command": join(HERE, "../../testing/fake-claude.ts") },
  });
  const { id } = (
    await s.request<{ id: string }>("POST", "/api/projects", {
      name: "Boats",
      folders: [project],
    })
  ).body;
  sectionId =
    (await s.workspace()).sections.find((item) => item.projectId === id)?.id ??
    "";
  pi = (await s.request<ProviderState>("GET", "/api/providers")).body
    .defaultModel;
});
afterAll(async () => {
  await s.close();
  await rm(base, { recursive: true, force: true });
});

const use = async (id: number, program: Program) =>
  assert.equal(
    (
      await s.request(
        "PUT",
        `/api/conversations/${id}/model`,
        program === "pi"
          ? pi
          : { provider: "claude-code", modelId: "claude-sonnet-5-6" },
      )
    ).status,
    200,
  );

async function make(program: Program): Promise<number> {
  const { id } = (
    await s.request<{ id: number }>("POST", "/api/conversations", { sectionId })
  ).body;
  await use(id, program);
  return id;
}

const setup = async (id: number) =>
  (await s.request<ConversationSetup>("GET", `/api/conversations/${id}/setup`))
    .body;

/** What the tools a message calls answered, once all is quiet. */
async function answers(id: number, text: string): Promise<string[]> {
  const had = (await allItems(s.core.url, s.cookie, 100, id)).length;
  await send(s.core.url, s.cookie, randomUUID(), text, id);
  const items = await until(async () => {
    const all = await allItems(s.core.url, s.cookie, 100, id);
    const last = all.at(-1);
    const busy = (await s.workspace()).conversations.find(
      (item) => item.id === id,
    )?.busy;
    return all.length > had + 1 &&
      last?.kind === "assistant" &&
      last.stopReason === "stop" &&
      busy !== true
      ? all.slice(had)
      : undefined;
  }, 5_000);
  return items.flatMap((item) =>
    item.kind === "toolResult" ? [item.output.text] : [],
  );
}

/** One of Workstation's tools, called by the model of either program. */
const call = (program: Program, tool: string, args: object) =>
  `${program === "pi" ? "call the tool" : "RUN"} ${tool} ${JSON.stringify(args)}`;

test("the same files give the same skills, agents, servers and tools on both programs", async () => {
  // The servers wait for the owner's yes, as any.
  const catalog = async (): Promise<ToolCatalog["groups"]> =>
    (await s.request<ToolCatalog>("GET", "/api/tools")).body.groups;
  for (const name of ["own-log", "boats-log"]) {
    const made = await until(
      async () =>
        (await catalog())
          .flatMap(({ tools }) => tools.map((tool) => tool.made))
          .find((item) => item?.key.endsWith(`/${name}`)),
      5_000,
      name,
    );
    const { status } = await s.request("PUT", "/api/tools/allow", {
      key: made.key,
      on: true,
      hash: made.hash,
    });
    assert.equal(status, 200);
  }

  const has = async (program: Program) => {
    const found = await setup(await make(program));
    assert.equal(found.runsOn, program);
    return {
      skills: (found.skills ?? []).map(({ name, enabled }) => [name, enabled]),
      agents: (found.agents ?? []).map(({ name, enabled }) => [name, enabled]),
      tools: found.groups.flatMap((group) =>
        group.tools.map(
          ({ name, enabled, unavailable }) =>
            `${group.id} ${name} ${enabled} ${unavailable ?? ""}`,
        ),
      ),
    };
  };
  const [onPi, onClaude] = [await has("pi"), await has("claude-code")];
  assert.deepEqual(onClaude.skills, onPi.skills);
  assert.deepEqual(onClaude.agents, onPi.agents);
  for (const of of ["own", "boats"]) {
    assert.ok(onPi.skills.some(([name]) => name === `${of}-knots`));
    assert.ok(onPi.agents.some(([name]) => name === `${of}-sailor`));
    assert.ok(
      onPi.tools.some((tool) => tool.includes(`${of}_log__count true`)),
    );
  }
  // All that differs, and it says so itself in the catalog.
  const only = (await catalog()).flatMap((group) =>
    group.tools.flatMap(({ name, runsOn }) =>
      runsOn === undefined ? [] : [{ name, runsOn }],
    ),
  );
  const common = (tools: string[]) =>
    tools.filter(
      (tool) => !only.some(({ name }) => tool.split(" ")[1] === name),
    );
  assert.deepEqual(common(onClaude.tools), common(onPi.tools));
  assert.deepEqual(only.map(({ name, runsOn }) => `${runsOn} ${name}`).sort(), [
    "claude-code claude_step",
    "pi abilities",
    "pi codemode",
    "pi commands",
    "pi start_afresh",
  ]);
});

test("a server, a skill and an agent from those files do the same on both programs", async () => {
  const does = async (program: Program) => {
    const id = await make(program);
    const said: string[] = [];
    for (const of of ["own", "boats"]) {
      said.push(
        ...(await answers(
          id,
          call(program, `mcp__${of}_log__add_note`, { text: of }),
        )),
        ...(await answers(
          id,
          call(program, "agent", {
            agent: `${of}-sailor`,
            task: "reply with: aye",
          }),
        )),
      );
    }
    return said;
  };
  for (const program of PROGRAMS) {
    const said = await does(program);
    assert.equal(said.length, 4, said.join("\n\n"));
    assert.match(said[0] ?? "", /Kept: own/);
    assert.match(said[1] ?? "", /aye/);
    assert.match(said[2] ?? "", /Kept: boats/);
    assert.match(said[3] ?? "", /aye/);
  }
});

test("what only one program has is said before a conversation changes to the other, and its agent is told after", async () => {
  const onlyHere = async (id: number, other: string) =>
    (
      await s.request<{ names: string[] }>(
        "GET",
        `/api/conversations/${id}/only-here?provider=${other}`,
      )
    ).body.names;
  const told = async (id: number) =>
    (
      await s.request<FinalPrompt>("GET", `/api/conversations/${id}/prompt`)
    ).body.sections.find(({ key }) => key === "used_elsewhere")?.text;
  const id = await make("claude-code");
  await answers(id, "Hello.");
  assert.deepEqual(await onlyHere(id, "workstation"), []);
  await answers(id, 'NAT mcp__claude_ai_Gmail__search {"command":"true"}');
  assert.deepEqual(await onlyHere(id, "workstation"), ["Gmail"]);
  // Another model of the same program loses nothing.
  assert.deepEqual(await onlyHere(id, "claude-code"), []);
  await use(id, "pi");
  assert.deepEqual(await onlyHere(id, "claude-code"), []);
  await answers(id, "Go on.");
  assert.match((await told(id)) ?? "", /Only on Claude Code.*: Gmail\./);
  // Back where it is, nothing is missing any more.
  await use(id, "claude-code");
  await answers(id, "Go on.");
  assert.equal(await told(id), undefined);
});
