#!/usr/bin/env node
// Stands in for the installed Claude Code in tests: the same command line, the same lines in and out, the same questions
// to Workstation's hooks and MCP server, and a transcript it goes on from. No model answers. A message says what it does:
// `NAT Bash {"command":"ls"}` takes a step of Claude Code's own, `RUN ask_human {…}` calls one of Workstation's tools,
// each on a line of its own, and anything else is repeated. `FAILS 2` has the next two answers fail as a busy service does. `NAT Agent {"prompt":"NAT Write {…}"}` has a helper take one, and with a
// `subagent_type` the agent of that name does, with only its own tools.
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";

type Input = Record<string, unknown>;
type Result = { content: unknown; is_error: boolean };

const args = process.argv.slice(2);
const flag = (name: string) => {
  const at = args.indexOf(name);
  return at < 0 ? undefined : args[at + 1];
};
const print = (line: unknown) =>
  process.stdout.write(`${JSON.stringify(line)}\n`);
const home = process.env.CLAUDE_CONFIG_DIR ?? "";

if (args[0] === "--version") {
  console.log("9.9.9 (Claude Code)");
  process.exit(0);
}
// An account added in Workstation is signed in to when a test writes who it is.
const who = join(home, "who");
const added = home.includes("claude-accounts");
/** The owner's own is signed in until this is there. */
const out = join(home, "signed-out");
if (args[0] === "auth" && args[1] === "logout") {
  if (added) rmSync(who, { force: true });
  else writeFileSync(out, "");
  process.exit(0);
}
if (args[0] === "auth" && (added ? !existsSync(who) : existsSync(out))) {
  print({ loggedIn: false, authMethod: "none", configDirectory: home });
  process.exit(1);
}
if (args[0] === "auth") {
  print({
    loggedIn: true,
    authMethod: "claude.ai",
    email: added ? readFileSync(who, "utf8") : "someone@example.com",
    subscriptionType: "max",
    configDirectory: home,
  });
  process.exit(0);
}
if (args[0] === "plugin") {
  const added = join(home, "plugins-added");
  if (args[1] === "install") {
    appendFileSync(added, `${args[2]}\n`);
    process.exit(0);
  }
  const ids = existsSync(added)
    ? readFileSync(added, "utf8").trim().split("\n")
    : [];
  print([
    { id: "notes@shop", enabled: true, installPath: home },
    ...ids.map((id) => ({ id, enabled: true, installPath: home })),
    { id: "core@builtin" },
  ]);
  process.exit(0);
}
type Servers = Record<string, Input>;
type Config = {
  mcpServers?: Servers;
  projects?: Record<string, { mcpServers?: Servers }>;
};
const configFile = join(home, ".claude.json");
if (args[0] === "mcp") {
  const config: Config = existsSync(configFile)
    ? (JSON.parse(readFileSync(configFile, "utf8")) as Config)
    : {};
  const local = flag("--scope") === "local";
  const all = local
    ? (config.projects?.[process.cwd()]?.mcpServers ?? {})
    : (config.mcpServers ?? {});
  if (args[1] === "add-json") {
    const name = args.at(-2) ?? "";
    const given = readFileSync(0, "utf8");
    if (given.includes("refuse-me")) {
      console.error(`Cannot add ${given}`);
      process.exit(1);
    }
    all[name] = JSON.parse(given) as Input;
    appendFileSync(
      join(home, "secrets-given"),
      `${name} ${process.env.MCP_CLIENT_SECRET ?? ""}\n`,
    );
  }
  if (args[1] === "remove") delete all[args.at(-1) ?? ""];
  if (local)
    config.projects = {
      ...config.projects,
      [process.cwd()]: { mcpServers: all },
    };
  else config.mcpServers = all;
  writeFileSync(configFile, JSON.stringify(config));
  process.exit(0);
}

const once = args.includes("--no-session-persistence");
const resumed = flag("--resume");
if (resumed !== undefined && !existsSync(resumed)) {
  print({
    type: "result",
    is_error: true,
    result: "No conversation found with that session ID",
  });
  process.exit(1);
}
// The servers it was given, for the control messages: one whose address says so wants a sign-in, until a page is opened.
const given: Servers = {};
for (
  let at = args.indexOf("--mcp-config") + 1;
  at > 0 && args[at] !== undefined && !args[at]?.startsWith("--");
  at++
)
  Object.assign(
    given,
    (JSON.parse(readFileSync(args[at] ?? "", "utf8")) as Config).mcpServers,
  );
const signedIn = (name: string) => join(home, `signed-in-${name}`);
// The account's connectors come after the first answers, as with the real one.
const ofAccount = join(home, "account-connector");
let looks = 0;
/** Moves a running command behind the turn, by the id of its step. */
const movable = new Map<string, () => void>();
/** Its agents that run on their own, by id: how each is ended. */
const agentsBehind = new Map<string, () => void>();
const control = ({
  subtype,
  serverName,
  tool_use_id,
  task_id,
}: Input): Input => {
  if (subtype === "stop_task") {
    agentsBehind.get(String(task_id))?.();
    return {};
  }
  if (subtype === "background_tasks") {
    movable.get(String(tool_use_id))?.();
    return {};
  }
  if (subtype === "mcp_authenticate") {
    if (String(serverName).startsWith("claude.ai "))
      return { authUrl: "https://claude.ai/start", callbackExpected: false };
    // A test cannot open the page, so asking is enough.
    writeFileSync(signedIn(String(serverName)), "");
    return { authUrl: `https://sign-in.example/${serverName}?state=1` };
  }
  if (subtype === "get_usage")
    return {
      rate_limits: existsSync(join(home, "no-usage"))
        ? null
        : {
            five_hour: { utilization: 12, resets_at: null },
            seven_day: { utilization: 34, resets_at: "2099-01-01T00:00:00Z" },
          },
    };
  looks += 1;
  return {
    mcpServers: [
      ...Object.entries(given).map(([name, config]) => ({
        name,
        config,
        ...(String(config.url).includes("sign-in") &&
        !existsSync(signedIn(name))
          ? { status: "needs-auth" }
          : { status: "connected", tools: [{ name: "look" }] }),
      })),
      ...(existsSync(ofAccount) && looks > 2
        ? [{ name: "claude.ai Gmail", status: readFileSync(ofAccount, "utf8") }]
        : []),
    ],
  };
};

const session = randomUUID();
const transcript = resumed ?? join(home, "sessions", `${session}.jsonl`);
const settings = once
  ? undefined
  : (JSON.parse(readFileSync(flag("--settings") ?? "", "utf8")) as {
      hooks: Record<string, { hooks: { url: string }[] }[]>;
    });
const server = once
  ? undefined
  : (
      JSON.parse(readFileSync(flag("--mcp-config") ?? "", "utf8")) as {
        mcpServers: { ws: { url: string } };
      }
    ).mcpServers.ws.url;
if (!once) {
  mkdirSync(join(home, "sessions"), { recursive: true });
  if (resumed === undefined) writeFileSync(transcript, "");
  // What it was started with, for a test to look at.
  appendFileSync(join(home, "starts"), `${JSON.stringify(args)}\n`);
} else appendFileSync(join(home, "asked"), `${JSON.stringify(args)}\n`);

const post = async (url: string, body: unknown) =>
  (await (
    await fetch(url, { method: "POST", body: JSON.stringify(body) })
  ).json()) as {
    decision?: string;
    hookSpecificOutput?: {
      permissionDecision?: string;
      permissionDecisionReason?: string;
      updatedInput?: Input;
      updatedToolOutput?: { stdout?: string };
      additionalContext?: string;
    };
    result?: {
      content: unknown;
      isError: boolean;
      tools?: { name: string }[];
    };
  };
const asked = async (event: string, more: Input = {}) => {
  const url = settings?.hooks[event]?.[0]?.hooks[0]?.url;
  if (url === undefined) return {};
  return post(url, {
    hook_event_name: event,
    transcript_path: transcript,
    ...more,
  });
};
const ask = async (event: string, more: Input = {}) =>
  (await asked(event, more)).hookSpecificOutput ?? {};
const keep = (type: string, content: unknown, stop?: string) => {
  if (!once)
    appendFileSync(
      transcript,
      `${JSON.stringify({ type, message: { content, stop_reason: stop } })}\n`,
    );
};

const event = (body: Input) => print({ type: "stream_event", event: body });
function say(blocks: Input[], stop: string): void {
  event({
    type: "message_start",
    message: { usage: { input_tokens: 10, output_tokens: 1 } },
  });
  blocks.forEach((block, index) => {
    const isText = block.type === "text";
    event({
      type: "content_block_start",
      index,
      content_block: isText ? { ...block, text: "" } : { ...block, input: {} },
    });
    event({
      type: "content_block_delta",
      index,
      delta: isText
        ? { type: "text_delta", text: block.text }
        : {
            type: "input_json_delta",
            partial_json: JSON.stringify(block.input),
          },
    });
    event({ type: "content_block_stop", index });
  });
  event({
    type: "message_delta",
    delta: { stop_reason: stop },
    usage: { output_tokens: 5 },
  });
  event({ type: "message_stop" });
  keep("assistant", blocks, stop);
}

function does(id: string, name: string, input: Input): Promise<Result> {
  if (name === "Write") {
    writeFileSync(String(input.file_path), String(input.content));
    return Promise.resolve({ content: "File written.", is_error: false });
  }
  return new Promise((resolve) => {
    const task = `task-${id}`;
    let behind = false;
    const tell = (subtype: string, more: Input = {}) =>
      print({
        type: "system",
        subtype,
        task_id: task,
        tool_use_id: id,
        ...more,
      });
    // Named a little later, as the real one does.
    const named = setTimeout(() => {
      movable.set(id, () => {
        behind = true;
        movable.delete(id);
        tell("task_updated", { patch: { is_backgrounded: true } });
        resolve({
          content: `Command was manually backgrounded by user with ID: ${task}.`,
          is_error: false,
        });
      });
      tell("task_started", { is_backgrounded: false });
    }, 100);
    execFile("bash", ["-c", String(input.command)], (error, out, errors) => {
      clearTimeout(named);
      movable.delete(id);
      const printed = `${out}${errors}`.trimEnd();
      if (behind) {
        tell("task_notification");
        const file = join(home, `${task}.output`);
        writeFileSync(file, printed);
        turn = turn.then(() => ownTurn(task, file));
        return;
      }
      resolve(
        error === null
          ? { content: printed, is_error: false }
          : { content: `Exit code ${error.code}\n${printed}`, is_error: true },
      );
    });
  });
}

/** A turn it begins by itself when something behind the turn ended, unless a hook keeps it from it. */
async function ownTurn(task: string, file: string): Promise<void> {
  const prompt = `<task-notification>\n<task-id>${task}</task-id>\n<output-file>${file}</output-file>\n<status>completed</status>\n<summary>Background command completed (exit code 0)</summary>\n</task-notification>`;
  await hears(prompt, task);
}

async function hears(prompt: string, task: string): Promise<void> {
  const { decision } = await asked("UserPromptSubmit", { prompt });
  if (decision === "block") {
    print({ type: "result", is_error: false, num_turns: 0, result: "" });
    // It never took it in, so it asks after it when the session goes on.
    writeFileSync(`${transcript}.unfinished`, task);
  } else await answer(prompt);
}

/** An agent that works beside the turn, and whose report begins one. */
function onItsOwn(
  agent: string,
  id: string,
  title: string,
  work: () => Promise<Result>,
): void {
  const tell = (subtype: string, more: Input = {}) =>
    print({
      type: "system",
      subtype,
      task_id: agent,
      tool_use_id: id,
      ...more,
    });
  tell("task_started", {
    is_backgrounded: true,
    description: title,
    task_type: "local_agent",
  });
  const ends = (summary: string, result = "") => {
    if (!agentsBehind.delete(agent)) return;
    tell("task_notification");
    turn = turn.then(() =>
      hears(
        `<task-notification>\n<task-id>${agent}</task-id>\n<tool-use-id>${id}</tool-use-id>\n<summary>Agent "${title}" ${summary}</summary>\n${result}</task-notification>`,
        agent,
      ),
    );
  };
  agentsBehind.set(agent, () => ends("was stopped by user"));
  void work().then(({ content }) =>
    ends("finished", `<result>${words(content)}</result>\n`),
  );
}

const own = new Set((flag("--tools") ?? "").split(","));
const agents = once
  ? {}
  : (JSON.parse(readFileSync(flag("--agents") ?? "", "utf8")) as Record<
      string,
      { tools?: string[] }
    >);

/** A helper's own session, as Claude Code saves it: what it was asked, and one answer in two lines, with its cost. */
function spends(
  id: string,
  agent: string,
  description: string,
  prompt: string,
): void {
  const folder = join(transcript.replace(/\.jsonl$/, ""), "subagents");
  mkdirSync(folder, { recursive: true });
  const line = (type: string, message: Input) =>
    `${JSON.stringify({ type, isSidechain: true, timestamp: new Date().toISOString(), message })}\n`;
  const answer = (block: Input) =>
    line("assistant", {
      id: `msg_${id}`,
      model: "claude-haiku-5-5-20260101",
      content: [block],
      stop_reason: "tool_use",
      usage: {
        input_tokens: 100,
        output_tokens: 20,
        cache_read_input_tokens: 1000,
        cache_creation_input_tokens: 200,
      },
    });
  const path = join(folder, `agent-${agent}`);
  writeFileSync(
    `${path}.meta.json`,
    JSON.stringify({ description, toolUseId: id }),
  );
  appendFileSync(
    `${path}.jsonl`,
    line("user", { content: prompt }) +
      answer({ type: "text", text: "I'll look at it first." }) +
      answer({
        ...{ type: "tool_use", id: `${id}-look`, name: "Bash" },
        input: { command: "ls", description: "Look around" },
      }),
  );
}

async function step(
  id: string,
  name: string,
  input: Input,
  agent?: string,
): Promise<Result> {
  if (!name.startsWith("mcp__") && !own.has(name))
    return { content: `No such tool available: ${name}`, is_error: true };
  const about = {
    tool_name: name,
    tool_use_id: id,
    tool_input: input,
    ...(agent === undefined ? {} : { agent_id: "helper-1", agent_type: agent }),
  };
  const may = await ask("PreToolUse", about);
  if (may.permissionDecision !== "allow")
    return { content: may.permissionDecisionReason ?? "", is_error: true };
  if (name.startsWith("mcp__ws__")) {
    const { result } = await post(server ?? "", {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: name.slice("mcp__ws__".length),
        arguments: input,
        _meta: { "claudecode/toolUseId": id },
      },
    });
    return { content: result?.content, is_error: result?.isError === true };
  }
  const [, inner = "", with_ = "{}"] =
    /^NAT (\w+) (\{.*\})$/.exec(String(input.prompt)) ?? [];
  const type = input.subagent_type as string | undefined;
  if (type !== undefined && agents[type] === undefined)
    return { content: `Agent type '${type}' not found.`, is_error: true };
  const only = type === undefined ? undefined : agents[type]?.tools;
  if (only?.includes(inner) === false)
    return {
      content: `${type} has no such tool available: ${inner}`,
      is_error: true,
    };
  const launched = async (agent: string) => {
    await ask("PostToolUse", { ...about, tool_response: {} });
    return {
      content: `Async agent launched successfully.\nagentId: ${agent}`,
      is_error: false,
    };
  };
  if (name === "SendMessage") {
    const agent = String(input.to);
    const said = String(input.message);
    onItsOwn(agent, id, "more", async () => ({
      content: `Agent heard: ${said}`,
      is_error: false,
    }));
    return launched(agent);
  }
  let came: Result;
  if (name === "Agent") {
    const agent = `a${randomUUID().replaceAll("-", "").slice(0, 16)}`;
    const title = String(input.description ?? "A task");
    spends(id, agent, title, String(input.prompt));
    const work = step(
      `${id}-1`,
      inner,
      JSON.parse(with_) as Input,
      type ?? "general-purpose",
    );
    const moved = new Promise<undefined>((resolve) => {
      movable.set(id, () => resolve(undefined));
    });
    print({
      ...{ type: "system", subtype: "task_started", is_backgrounded: false },
      ...{ task_id: agent, tool_use_id: id, description: title },
      task_type: "local_agent",
    });
    const first = await Promise.race([work, moved]);
    movable.delete(id);
    if (first === undefined) {
      onItsOwn(agent, id, title, () => work);
      return launched(agent);
    }
    print({
      ...{ type: "system", subtype: "task_notification" },
      ...{ task_id: agent, tool_use_id: id },
    });
    came = first;
  } else came = await does(id, name, may.updatedInput ?? input);
  const after = await ask(
    came.is_error ? "PostToolUseFailure" : "PostToolUse",
    {
      ...about,
      ...(came.is_error
        ? { error: came.content }
        : { tool_response: { stdout: came.content } }),
    },
  );
  return after.updatedToolOutput?.stdout === undefined
    ? came
    : { ...came, content: after.updatedToolOutput.stdout };
}

const words = (content: unknown): string =>
  typeof content === "string"
    ? content
    : (content as { text?: string }[]).map(({ text = "" }) => text).join("\n");

/** Whether this answer fails, counted in a file as each try may be a process of its own. */
function fails(said: string): boolean {
  const file = join(home, "fails");
  const asked = /FAILS (\d+)/.exec(said)?.[1];
  const left = existsSync(file)
    ? Number(readFileSync(file, "utf8"))
    : Number(asked ?? 0);
  if (asked === undefined && !existsSync(file)) return false;
  if (left === 0) {
    rmSync(file, { force: true });
    return false;
  }
  writeFileSync(file, String(left - 1));
  return true;
}

/** Says how much of the plan is used, as Claude Code does after a model's response that changed it. */
function limits(used: number): void {
  const resetsAt = Math.ceil(Date.now() / 3_600_000) * 3600 + 3600;
  print({
    type: "rate_limit_event",
    rate_limit_info: {
      status: "allowed",
      rateLimitType: "five_hour",
      resetsAt,
      unifiedWindows: {
        five_hour: { utilization: used, resetsAt },
        seven_day: { utilization: 0.4, resetsAt },
      },
    },
  });
}

const unfinished = `${resumed}.unfinished`;
if (resumed !== undefined && existsSync(unfinished)) {
  print({
    type: "system",
    subtype: "task_notification",
    task_id: readFileSync(unfinished, "utf8"),
    reason: "unfinished_at_resume",
  });
  print({ type: "system", subtype: "init", session_id: session });
  print({ type: "result", is_error: false, num_turns: 0, result: "" });
  rmSync(unfinished);
}

async function answer(content: unknown): Promise<void> {
  const said = words(content);
  print({ type: "system", subtype: "init", session_id: session });
  await ask("UserPromptSubmit");
  keep("user", content);
  if (!once && fails(said)) {
    const result = "API Error: 529 Overloaded";
    print({ type: "result", is_error: true, result, usage: {} });
    return;
  }
  if (!once && said.includes("SPENT")) {
    const result = "You've hit your session limit · resets 3pm";
    print({ type: "result", is_error: true, result, usage: {} });
    return;
  }
  const calls = [...said.matchAll(/^(NAT|RUN) (\w+) (\{.*\})$/gm)].map(
    ([, kind, name = "", input = ""]) => ({
      type: "tool_use",
      id: `toolu_${randomUUID().slice(0, 12)}`,
      name: kind === "RUN" ? `mcp__ws__${name}` : name,
      input: JSON.parse(input) as Input,
    }),
  );
  // "SOON 0.5" in a message: that share is told before its steps, and by a small question of Core's own, such as a title.
  const soon = Number(/SOON ([\d.]+)/.exec(said)?.[1]);
  let last = once ? "A title" : `Heard: ${said}`;
  if (calls.length > 0) {
    say([{ type: "text", text: "Doing it." }, ...calls], "tool_use");
    if (soon > 0) limits(soon);
    const results = await Promise.all(
      calls.map(async ({ id, name, input }) => {
        const result = {
          type: "tool_result",
          tool_use_id: id,
          ...(await step(id, name, input)),
        };
        print({ type: "user", message: { content: [result] } });
        return result;
      }),
    );
    keep("user", results);
    const { additionalContext = "" } = await ask("PostToolBatch");
    last = `Got: ${results.map(({ content }) => words(content)).join(" | ")}${additionalContext === "" ? "" : ` and ${additionalContext}`}`;
  }
  say([{ type: "text", text: last }], "end_turn");
  // The plan's use comes with an answer, as Claude Code tells it: "PLAN 0.97" in a message sets the share.
  const used = Number(/PLAN ([\d.]+)/.exec(last)?.[1] ?? 0.21);
  if (!once) limits(used);
  else if (soon > 0) limits(soon);
  print({ type: "result", is_error: false, result: last, usage: {} });
}

let turn = Promise.resolve();
createInterface({ input: process.stdin })
  .on("line", (line) => {
    const { message, request, request_id } = JSON.parse(line) as {
      message: { content: unknown };
      request?: Input;
      request_id?: string;
    };
    if (request !== undefined) {
      const response = control(request);
      print({
        type: "control_response",
        response: { subtype: "success", request_id, response },
      });
      return;
    }
    turn = turn.then(() => answer(message.content));
  })
  .on("close", () => void turn.then(() => process.exit(0)));
