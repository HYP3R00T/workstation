// What a conversation that became an agent may use of the services Claude Code is connected to: what its file says, and
// nothing more. Through a real Core, with the stand-in for the program.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  ActiveAgent,
  Preferences,
  Workspace,
} from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import { type RunningCore, startCore } from "../../../core.ts";
import {
  allItems,
  client,
  send,
  signIn,
  until,
} from "../../../testing/helpers.ts";
import { namedPlainly } from "./services.ts";

const folder = mkdtempSync(join(tmpdir(), "ws-services-"));
const account = join(folder, "account");
let core: RunningCore;
let cookie: string;
const request = client(() => ({ url: core.url, cookie }));

const AGENTS = {
  closed: "tools: read",
  narrow: "tools: read, mcp__mail__search",
  barred: "disallowedTools: mcp__mail__send",
  open: "",
  helping: "disallowedTools: mcp__mail__send",
  boss: "tools: agent, mcp__mail__search",
};

beforeAll(async () => {
  mkdirSync(account);
  const server = (name: string) => ({
    type: "http",
    url: `https://${name}.example/mcp`,
  });
  writeFileSync(
    join(account, ".claude.json"),
    JSON.stringify({
      mcpServers: { mail: server("mail"), chat: server("chat") },
    }),
  );
  const files = join(folder, "home", ".agents", "agents");
  mkdirSync(files, { recursive: true });
  for (const [name, more] of Object.entries(AGENTS))
    writeFileSync(
      join(files, `${name}.md`),
      `---\nname: ${name}\ndescription: Watches the mail.\n${more}\n---\n\nYou watch the mail.\n`,
    );
  core = await startCore({
    home: join(folder, "machine"),
    userHome: join(folder, "home"),
    port: 0,
    scripted: true,
    picker: null,
    opener: null,
    logToConsole: false,
    claudeEnv: { CLAUDE_CONFIG_DIR: account },
  });
  cookie = await signIn(core.url, core.home.token);
  const { revision } = (await request<Preferences>("GET", "/api/preferences"))
    .body;
  await request("PATCH", "/api/preferences", {
    revision,
    set: {
      "models.defaultModel": "claude-code/claude-sonnet-5-6",
      "claudeCode.command": join(
        import.meta.dirname,
        "../../../testing/fake-claude.ts",
      ),
    },
  });
});
afterAll(async () => {
  await core.close();
  rmSync(folder, { recursive: true, force: true });
});

/** Has an agent call these tools, and gives which it was not let to, and what Claude Code was started with. */
async function calls(agent: string, tools: readonly string[]) {
  const { id } = (
    await request<{ id: number }>("POST", "/api/conversations", {})
  ).body;
  const text = [`#${agent}`, ...tools.map((name) => `NAT ${name} {}`)];
  await send(core.url, cookie, randomUUID(), text.join("\n"), id);
  const items = await until(async () => {
    const all = await allItems(core.url, cookie, 100, id);
    const last = all.at(-1);
    const busy = (
      await request<Workspace>("GET", "/api/workspace")
    ).body.conversations.find((item) => item.id === id)?.busy;
    return last?.kind === "assistant" &&
      last.stopReason === "stop" &&
      busy !== true
      ? all
      : undefined;
  });
  // The answers come in the order the calls ended.
  const asked = items.flatMap((item) =>
    item.kind === "assistant"
      ? item.blocks.flatMap((block) =>
          block.type === "toolCall" ? [block] : [],
        )
      : [],
  );
  const said = tools.map((name) => {
    const call = asked.find((block) => block.arguments.text.includes(name));
    const answer = items.find(
      (item) => item.kind === "toolResult" && item.callId === call?.callId,
    );
    if (answer?.kind !== "toolResult") return undefined;
    const why = (answer.diagnostics ?? []).map(({ message }) => message);
    return [answer.output.text, ...why].join("\n");
  });
  const args = JSON.parse(
    readFileSync(join(account, "starts"), "utf8").trim().split("\n").at(-1) ??
      "",
  ) as string[];
  const { body } = await request<{ agent: ActiveAgent }>(
    "GET",
    `/api/conversations/${id}/agent`,
  );
  return { said, args, problems: body.agent.toolProblems };
}

const SEARCH = "mcp__mail__search";
const SEND = "mcp__mail__send";
const CHAT = "mcp__chat__post";

const helps = (tool: string, agent = "helping") =>
  `RUN agent ${JSON.stringify({ agent, task: `NAT ${tool} {}` })}`;

const CONFIG = () => join(account, ".claude.json");

/** Which of the three an agent was let to call, and what Claude Code was told to keep from it. */
async function reach(agent: string) {
  const { said, args, problems } = await calls(agent, [SEARCH, SEND, CHAT]);
  for (const answer of said) assert.notEqual(answer, undefined);
  const at = args.indexOf("--disallowedTools");
  return {
    // The stand-in fails at a tool it was let to call, as it has no such service.
    let: [SEARCH, SEND, CHAT].filter((_, n) => said[n]?.startsWith("Exit")),
    said,
    offered: args.includes(CONFIG()),
    away: at < 0 ? [] : (args[at + 1] ?? "").split(","),
    problems,
  };
}

test("an agent whose file lists its tools gets no service that is not among them", async () => {
  const closed = await reach("closed");
  assert.deepEqual([closed.let, closed.offered], [[], false]);
});

test("a file can name one tool of a service, and the agent gets only that", async () => {
  const narrow = await reach("narrow");
  assert.deepEqual(narrow.let, [SEARCH]);
  assert.match(narrow.said[1] ?? "", /agent file does not let you use/);
  assert.deepEqual(narrow.away, ["mcp__chat"]);
  assert.deepEqual(narrow.problems, []);
});

test("a tool of a service that a file rules out is refused", async () => {
  const barred = await reach("barred");
  assert.deepEqual(barred.let, [SEARCH, CHAT]);
  assert.deepEqual(barred.away, [SEND]);
});

test("an agent whose file says nothing of tools has every service that is on", async () => {
  assert.deepEqual((await reach("open")).let, [SEARCH, SEND, CHAT]);
});

test("a helper is held to its file for services as the agent of a conversation is", async () => {
  const { id } = (
    await request<{ id: number }>("POST", "/api/conversations", {})
  ).body;
  await send(
    core.url,
    cookie,
    randomUUID(),
    [helps(SEND), helps(SEARCH)].join("\n"),
    id,
  );
  const said = await until(async () => {
    const answers = (await allItems(core.url, cookie, 100, id)).flatMap(
      (item) => (item.kind === "toolResult" ? [item.output.text] : []),
    );
    return answers.length === 2 ? answers : undefined;
  });
  const refused = said.filter((text) => /agent file does not let/.test(text));
  assert.equal(refused.length, 1);
  assert.match(refused[0] ?? "", /mcp__mail__send/);
});

test("a helper gets no service that the agent which starts it does not have", async () => {
  const { id } = (
    await request<{ id: number }>("POST", "/api/conversations", {})
  ).body;
  await send(
    core.url,
    cookie,
    randomUUID(),
    ["#boss", ...[SEARCH, SEND, CHAT].map((tool) => helps(tool, "open"))].join(
      "\n",
    ),
    id,
  );
  const said = await until(async () => {
    const answers = (await allItems(core.url, cookie, 100, id)).flatMap(
      (item) => (item.kind === "toolResult" ? [item.output.text] : []),
    );
    return answers.length === 3 ? answers : undefined;
  });
  const refused = said.filter((text) => /agent file does not let/.test(text));
  assert.equal(refused.length, 2, said.join("\n\n"));
  assert.ok(!refused.some((text) => text.includes(SEARCH)));
});

test("a person reads which tools of a service they are asked about", () => {
  assert.equal(
    namedPlainly("mcp__claude_ai_Google_Drive__search_files"),
    "Google Drive (search_files)",
  );
  assert.equal(namedPlainly("mcp__mail"), "mail (all of it)");
});
