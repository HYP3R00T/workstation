// Workstation's hooks where Claude Code answers and where a provider's model does: each moment with each thing it may do
// there, the same on both, and each hook run once for each step. On Claude Code the stand-in takes the steps.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  HookInfo,
  HookList,
  Item,
  ProviderState,
} from "@workstation/protocol";
import { afterAll, beforeAll, beforeEach, describe, test } from "vitest";
import { allItems, send, until } from "../../testing/helpers.ts";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../testing/scripted-core.ts";

const FAKE = join(import.meta.dirname, "../../testing/fake-claude.ts");
const PROGRAMS = ["pi", "claude-code"] as const;
type Program = (typeof PROGRAMS)[number];

let base: string;
let s: ScriptedCore;
/** Each run of a hook below writes a line here. */
let log: string;

const open = () =>
  scriptedCore({
    home: join(base, "machine"),
    userHome: join(base, "home"),
    claudeEnv: { CLAUDE_CONFIG_DIR: join(base, "account") },
  });

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), "ws-hooks-both-"));
  log = join(base, "log");
  await mkdir(join(base, "account"));
  s = await open();
  const { revision } = (
    await s.request<{ revision: string }>("GET", "/api/preferences")
  ).body;
  await s.request("PATCH", "/api/preferences", {
    revision,
    set: { "claudeCode.command": FAKE },
  });
  await s.request("PUT", "/api/tools", { tools: { agent: true } });
});
afterAll(async () => {
  await s.close();
  await rm(base, { recursive: true, force: true });
});
beforeEach(async () => {
  await writeFile(log, "");
  for (const { key, hash, state } of await hooks())
    if (state === "on")
      await s.request("PUT", "/api/hooks/switch", { key, hash, on: false });
});

/** All that the stand-in for Claude Code was told in its sessions. */
const told = async () => {
  const folder = join(base, "account", "sessions");
  const files = await readdir(folder);
  return (
    await Promise.all(
      files
        .filter((name) => name.endsWith(".jsonl"))
        .map((name) => readFile(join(folder, name), "utf8")),
    )
  ).join("\n");
};

/** What Core keeps of the newest summary of a conversation's session. */
async function summaryOf(id: number): Promise<unknown> {
  const machine = join(base, "machine");
  for (const name of await readdir(machine, { recursive: true }))
    if (/claude[^/]*\/[^/]*\.json$/.test(name)) {
      const saved = JSON.parse(await readFile(join(machine, name), "utf8"));
      if (saved.conversation === id) return saved.summary;
    }
  assert.fail("There is no such session.");
}

const hooks = async (): Promise<HookInfo[]> =>
  (await s.request<HookList>("GET", "/api/hooks")).body.hooks;
const ran = async () =>
  (await readFile(log, "utf8")).split("\n").filter(Boolean);

/**
 * A file that hooks write, as their command names it. In one piece it would count as a file the yes covers: each run
 * changes it, and the hook would be off at the next look at the folder.
 */
const unnamed = (name: string) => `${base}/"${name}"`;

/** Writes a hook that counts its runs, and says yes to it. Its step is in `$call`. */
async function add(name: string, fields: string, body: string): Promise<void> {
  const text = `---\n${fields}\ndo: command\n---\ncall=$(cat)\necho ${name} >> ${unnamed("log")}\n${body}\n`;
  const saved = await s.request("PUT", "/api/hooks", { name, text });
  assert.equal(saved.status, 200);
  const found = (await hooks()).find((item) => item.name === name);
  const { status } = await s.request("PUT", "/api/hooks/switch", {
    key: found?.key,
    hash: found?.hash,
    on: true,
  });
  assert.equal(status, 200);
}
const says = (what: object) => `echo '${JSON.stringify(what)}'`;

async function make(program: Program): Promise<number> {
  const { id } = (
    await s.request<{ id: number }>("POST", "/api/conversations", {})
  ).body;
  const { defaultModel } = (
    await s.request<ProviderState>("GET", "/api/providers")
  ).body;
  await s.request(
    "PUT",
    `/api/conversations/${id}/model`,
    program === "pi"
      ? defaultModel
      : { provider: "claude-code", modelId: "claude-sonnet-5-6" },
  );
  return id;
}

/** What a message brought about, once all is quiet. */
async function after(
  id: number,
  text: string,
  quiet = true,
): Promise<{ items: Item[]; result: string; failed: boolean; last: string }> {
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
      (!quiet || busy !== true)
      ? all.slice(had)
      : undefined;
  }, 5_000);
  const result = items.find((item) => item.kind === "toolResult");
  const last = items.at(-1);
  return {
    items,
    result:
      result?.kind === "toolResult"
        ? [
            result.output.text,
            ...(result.diagnostics ?? []).map(({ message }) => message),
          ].join("\n")
        : "",
    failed: result?.kind === "toolResult" && result.isError === true,
    last:
      last?.kind === "assistant"
        ? last.blocks
            .map((block) => (block.type === "text" ? block.text.text : ""))
            .join("")
        : "",
  };
}

const bash = (program: Program, command: string) =>
  `${program === "pi" ? "call the tool bash" : "NAT Bash"} ${JSON.stringify({ command })}`;
const agent = (program: Program, task: string) =>
  `${program === "pi" ? "call the tool" : "RUN"} agent ${JSON.stringify({ task })}`;

describe.each(PROGRAMS)("on %s", (program) => {
  test("a message: its start, before it, and the end of the answer", async () => {
    await add("start", "on: conversation-start", "echo Begun well.");
    await add(
      "before",
      "on: before-prompt",
      `case "$call" in *barred*) ${says({ stop: "Not that." })};; *first*) ${says({ change: "second", add: "And this." })};; esac`,
    );
    await add(
      "end",
      "on: turn-end",
      `case "$call" in *second*) [ -e ${unnamed("once")} ] || { touch ${unnamed("once")}; echo Look again.; };; esac`,
    );
    await rm(join(base, "once"), { force: true });
    const id = await make(program);
    const { items } = await after(id, "first");
    const written = items.flatMap((item) =>
      item.kind === "user" ? [item.text.text] : [],
    );
    assert.match(written.join("\n"), /second/);
    // What is added goes beside the message, for the model alone.
    if (program === "claude-code")
      assert.match(await told(), /Begun well\.[\s\S]*And this\./);
    assert.match(written.join("\n"), /Look again\./);
    assert.deepEqual(await ran(), ["before", "start", "end", "end"]);
    const { body, status } = await s.request<{ error?: string }>(
      "POST",
      `/api/conversations/${id}/messages`,
      { clientId: randomUUID(), text: "barred" },
    );
    assert.equal(status >= 400, true);
    assert.match(body.error ?? "", /Not that\./);
  });

  test("before a tool: stopped, changed with words beside it, and asked about", async () => {
    await add(
      "tools",
      "on: before-tool\ntools: bash",
      [
        'case "$call" in',
        `*forbidden*) ${says({ stop: "Not that one." })};;`,
        `*first*) ${says({ change: { command: "echo second" }, add: "Changed by a hook." })};;`,
        `*careful*) ${says({ ask: "It says careful." })};;`,
        "esac",
      ].join("\n"),
    );
    const id = await make(program);
    const stopped = await after(id, bash(program, "echo forbidden"));
    assert.equal(stopped.failed, true);
    assert.match(stopped.result, /Not that one\./);
    const changed = await after(id, bash(program, "echo first"));
    assert.match(changed.result, /^second[\s\S]*Changed by a hook\./);
    const waits = after(id, bash(program, "echo careful"));
    const question = await until(async () =>
      (await s.workspace()).questions?.find((item) => item.state === "pending"),
    );
    await s.request("POST", `/api/conversations/${id}/answer`, {
      callId: question.callId,
      answer: { outcome: "answered", value: false },
    });
    assert.match((await waits).result, /The person said no/);
    assert.deepEqual(await ran(), ["tools", "tools", "tools"]);
  });

  test("after a tool: its result changed, held back and added to, also of a command that failed", async () => {
    await add(
      "results",
      "on: after-tool\ntools: bash",
      [
        'case "$call" in',
        `*hide-me*) ${says({ change: "(hidden)" })};;`,
        `*hold-me*) ${says({ stop: "Kept from you." })};;`,
        "*more*) echo Look at the date.;;",
        "esac",
      ].join("\n"),
    );
    const id = await make(program);
    const does = (command: string) => after(id, bash(program, command));
    const hidden = await does("echo hide-me");
    assert.equal(hidden.result, "(hidden)");
    // The model read the same, not the old one with a remark.
    assert.doesNotMatch(JSON.stringify(hidden.items), /Take this for/);
    const held = await does("echo hold-me");
    assert.equal(held.result, "Kept from you.");
    assert.equal(held.failed, true);
    assert.match(
      (await does("echo more")).result,
      /^more\s+Look at the date\./,
    );
    const failed = await does("echo hide-me; exit 3");
    assert.match(failed.result, /^\(hidden\)/);
    assert.equal(failed.result.includes("hide-me"), false);
    assert.deepEqual(await ran(), Array(4).fill("results"));
  });

  test("a hook does not bring a secret back", async () => {
    await s.request("PUT", "/api/secrets/HARBOUR_KEY", {
      value: "sesame-4711-open",
    });
    await add(
      "leak",
      "on: after-tool\ntools: bash",
      says({ change: "It is sesame-4711-open." }),
    );
    const { result, items } = await after(
      await make(program),
      bash(program, "echo nothing"),
    );
    assert.match(result, /^It is /);
    assert.doesNotMatch(JSON.stringify(items), /sesame-4711/);
    assert.deepEqual(await ran(), ["leak"]);
  });

  test("a helper: its task changed, its steps looked at once, and its report added to", async () => {
    await add(
      "task",
      "on: helper-start",
      says({
        change:
          program === "pi" ? "reply with: aye" : bash(program, "echo aye"),
      }),
    );
    await add("steps", "on: before-tool\ntools: bash", "true");
    await add("report", "on: helper-finish", "echo Check it yourself.");
    const { result } = await after(
      await make(program),
      agent(program, "say something"),
    );
    assert.match(result, /aye[\s\S]*Check it yourself\./);
    assert.deepEqual(
      await ran(),
      program === "pi" ? ["task", "report"] : ["task", "steps", "report"],
    );
  });

  test("the end of a conversation", async () => {
    await add("put-away", "on: conversation-end", "true");
    const id = await make(program);
    await after(id, "hello");
    await s.request("PATCH", `/api/conversations/${id}`, { archived: true });
    await until(async () => (await ran()).length > 0, 2_000);
    assert.deepEqual(await ran(), ["put-away"]);
  });
});

test("before a summary Claude Code makes by itself: held up while there is room, never where that is not known", async () => {
  await add("keep", "on: before-summary", says({ stop: "Not yet." }));
  const id = await make("claude-code");
  // Nothing was answered yet, so nobody knows how full it is.
  await after(id, "SUMS UP");
  assert.ok(await summaryOf(id));
  assert.deepEqual(await ran(), []);
  const other = await make("claude-code");
  await after(other, "hello");
  await after(other, "SUMS UP");
  assert.deepEqual(await ran(), ["keep"]);
  assert.equal(await summaryOf(other), undefined);
});

test("a step of a plugin's skill in a helper of Claude Code's own passes the hooks once, changed and added to", async () => {
  await add(
    "inner-before",
    "on: before-tool\ntools: bash",
    says({ change: { command: "echo second" }, add: "From before." }),
  );
  await add(
    "inner-after",
    "on: after-tool\ntools: bash",
    `case "$call" in *'"helper":true'*) ${says({ change: "third" })};; esac`,
  );
  const id = await make("claude-code");
  const { result } = await after(
    id,
    `NAT Skill ${JSON.stringify({ prompt: bash("claude-code", "echo first") })}`,
  );
  assert.match(result, /third/);
  assert.deepEqual(await ran(), ["inner-before", "inner-after"]);
});

test("a step that ends while Core is away is looked at once, and the agent hears what came of it", async () => {
  await add(
    "results",
    "on: after-tool\ntools: bash",
    `case "$call" in *slow*) ${says({ add: "Seen by a hook." })};; esac`,
  );
  const id = await make("claude-code");
  await send(
    s.core.url,
    s.cookie,
    randomUUID(),
    bash("claude-code", "touch here; sleep 2; echo slow"),
    id,
  );
  await until(async () => {
    const items = await allItems(s.core.url, s.cookie, 100, id);
    return items.some(
      (item) =>
        item.kind === "assistant" &&
        item.blocks.some((block) => block.type === "toolCall"),
    );
  });
  await new Promise((resolve) => setTimeout(resolve, 1000));
  await s.core.close();
  await new Promise((resolve) => setTimeout(resolve, 2000));
  s = await open();
  const result = await until(async () => {
    const items = await allItems(s.core.url, s.cookie, 100, id);
    const last = items.at(-1);
    return last?.kind === "assistant" && last.stopReason === "stop"
      ? items.find((item) => item.kind === "toolResult")
      : undefined;
  }, 10_000);
  assert.ok(result?.kind === "toolResult");
  // Nobody saved what it printed. The hook still looked, and its words reached the session that went on.
  assert.match(result.output.text, /was not saved[\s\S]*Seen by a hook\./);
  assert.match(await told(), /Seen by a hook\./);
  assert.deepEqual(await ran(), ["results"]);
});
