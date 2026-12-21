// Delegating to installed agents: each adapter's parser on lines recorded from the real CLIs on 2026-12-11, then the
// whole path through Core with a fake `codex` script: the stub model calls `delegate`, the fake agent's answer comes
// back in the tool result, the run is listed, and Stop kills the agent with a command it left running.
import assert from "node:assert/strict";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import type {
  ConversationInfo,
  DelegateCallRun,
  DelegateEvent,
  DelegateList,
  Item,
  Project,
  Section,
  Workspace,
} from "@workstation/protocol";
import { type RunningCore, startCore } from "../../core.ts";
import { silentLogger } from "../../logging/logger.ts";
import { allItems, signIn, until } from "../../testing/helpers.ts";
import { antigravity } from "./adapters/antigravity.ts";
import { claudeCode } from "./adapters/claude-code.ts";
import { codex } from "./adapters/codex.ts";
import { runDelegate } from "./run.ts";
import { accountFor, shellQuote, terminalCommand } from "./terminal.ts";

const parseAll = (
  parser: (line: string) => DelegateEvent[],
  lines: string[],
): DelegateEvent[] => lines.flatMap(parser);

describe("delegate adapters", () => {
  test("Antigravity: session, streamed text, a tool, the result", () => {
    const events = parseAll(antigravity.parser(), [
      '{"event":"init","conversation_id":"c1","init":{"cwd":"/x"}}',
      '{"event":"step_update","step_update":{"step_index":2,"state":"ACTIVE","step_type":"tool","tool_name":"read_file","tool_info":{"name":"read_file","parameters":{"Path":"/x/note.txt"}}}}',
      '{"event":"step_update","step_update":{"step_index":2,"state":"DONE","step_type":"tool","tool_name":"read_file","tool_info":{"name":"read_file","parameters":{"Path":"/x/note.txt"},"output":"1 lines"}}}',
      '{"event":"step_update","step_update":{"step_index":3,"state":"ACTIVE","step_type":"agent_response","text_delta":"al"}}',
      '{"event":"step_update","step_update":{"step_index":3,"state":"ACTIVE","step_type":"agent_response","text_delta":"pha"}}',
      '{"event":"result","result":{"conversation_id":"c1","status":"SUCCESS","response":"alpha\\n","usage":{"input_tokens":10,"output_tokens":2}}}',
    ]);
    assert.deepEqual(events[0], { type: "session", sessionId: "c1" });
    assert.deepEqual(events[1], {
      type: "tool",
      phase: "start",
      name: "read_file",
      detail: "/x/note.txt",
    });
    assert.equal(events.filter((event) => event.type === "tool").length, 2);
    assert.deepEqual(events.at(-1), {
      type: "result",
      ok: true,
      text: "alpha\n",
      usage: { inputTokens: 10, outputTokens: 2 },
    });
    assert.deepEqual(
      antigravity
        .args({ task: "t", mode: "edit", cwd: "/x", resume: "c1" })
        .slice(-4),
      ["--mode", "accept-edits", "--conversation", "c1"],
    );
  });

  test("Codex: a banner line is skipped; the last message is the answer", () => {
    const events = parseAll(codex.parser(), [
      "WARNING: This thread is configured to ask a human for approval.",
      '{"type":"thread.started","thread_id":"t1"}',
      '{"type":"turn.started"}',
      '{"type":"item.started","item":{"id":"i0","type":"command_execution","command":"ls","status":"in_progress"}}',
      '{"type":"item.completed","item":{"id":"i0","type":"command_execution","command":"ls","exit_code":0}}',
      '{"type":"item.completed","item":{"id":"i1","type":"agent_message","text":"hi"}}',
      '{"type":"turn.completed","usage":{"input_tokens":16054,"output_tokens":5}}',
    ]);
    assert.deepEqual(events[0], { type: "session", sessionId: "t1" });
    assert.deepEqual(events.at(-1), {
      type: "result",
      ok: true,
      text: "hi",
      usage: { inputTokens: 16054, outputTokens: 5 },
    });
    assert.ok(
      codex
        .args({ task: "t", mode: "read-only", cwd: "/x" })
        .includes("read-only"),
    );
  });

  test("Claude Code: is_error decides, and denials are reported", () => {
    const events = parseAll(claudeCode.parser(), [
      '{"type":"system","subtype":"init","session_id":"s1"}',
      '{"type":"assistant","session_id":"s1","message":{"content":[{"type":"tool_use","name":"Bash","input":{"command":"rm -rf x"}}]}}',
      '{"type":"user","session_id":"s1","message":{"content":[{"type":"tool_result","is_error":true}]}}',
      '{"type":"assistant","session_id":"s1","message":{"content":[{"type":"text","text":"I could not."}]}}',
      '{"type":"result","subtype":"success","is_error":false,"result":"I could not.","session_id":"s1","total_cost_usd":0.07,"usage":{"input_tokens":2,"output_tokens":90},"permission_denials":[{}]}',
    ]);
    assert.equal(events.filter((event) => event.type === "session").length, 1);
    const result = events.at(-1);
    assert.equal(result?.type, "result");
    if (result?.type === "result") {
      assert.equal(result.ok, true);
      assert.match(result.text, /1 request was denied/);
      assert.equal(result.usage?.costUsd, 0.07);
    }
  });
});

/** A fake `codex`: prints Codex's events; "hang" leaves a background command running and never ends. */
const FAKE_CODEX = `#!/usr/bin/env node
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const args = process.argv.slice(2);
const task = args.at(-1);
fs.writeFileSync(process.env.FAKE_LOG, JSON.stringify(args));
const say = (event) => console.log(JSON.stringify(event));
say({ type: "thread.started", thread_id: "fake-thread" });
if (task.includes("hang")) {
  const child = spawn("sleep", ["300"], { stdio: "ignore" });
  fs.writeFileSync(process.env.FAKE_LOG + ".pid", String(child.pid));
  say({ type: "item.started", item: { type: "command_execution", command: "sleep 300" } });
  setInterval(() => {}, 1000);
} else if (task.includes("crash")) {
  console.error("boom: not signed in");
  process.exit(1);
} else {
  say({ type: "item.completed", item: { type: "agent_message", text: "fake answer to " + task } });
  say({ type: "turn.completed", usage: { input_tokens: 7, output_tokens: 3 } });
}
`;

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe("delegate through Core", () => {
  let home: string;
  let folder: string;
  let core: RunningCore;
  let cookie: string;
  let conversation: ConversationInfo;
  const log = () => join(home, "fake.log");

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
  const results = async (): Promise<Extract<Item, { kind: "toolResult" }>[]> =>
    (await allItems(core.url, cookie, 50, conversation.id)).filter(
      (item): item is Extract<Item, { kind: "toolResult" }> =>
        item.kind === "toolResult" && item.name === "agent",
    );
  const send = (text: string) =>
    request("POST", `/api/conversations/${conversation.id}/messages`, {
      clientId: crypto.randomUUID(),
      text,
    });

  before(async () => {
    home = await mkdtemp(join(tmpdir(), "workstation-delegate-test-"));
    folder = join(home, "site");
    const bin = join(home, "bin");
    await mkdir(folder);
    await mkdir(bin);
    await writeFile(join(bin, "codex"), FAKE_CODEX);
    await chmod(join(bin, "codex"), 0o755);
    process.env.WORKSTATION_DELEGATE_PATH = bin;
    process.env.FAKE_LOG = log();
    core = await startCore({
      scripted: true,
      home: join(home, "data"),
      port: 0,
      stubTokensPerSecond: 0,
      stubToolLineDelayMs: 0,
      log: silentLogger,
    });
    cookie = await signIn(core.url, core.home.token);
    // These tests use the coding agents, which are off until the owner allows external agents.
    const prefs = await request<{ revision: string }>(
      "GET",
      "/api/preferences",
    );
    await request("PATCH", "/api/preferences", {
      revision: prefs.body.revision,
      set: { "agents.external": true },
    });
    const project = (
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
        title: "Delegate",
      })
    ).body;
  });

  after(async () => {
    delete process.env.WORKSTATION_DELEGATE_PATH;
    delete process.env.FAKE_LOG;
    await core.close();
    await rm(home, { recursive: true, force: true });
  });

  test("off by default; switched on, the agent's answer comes back and the run is listed", async () => {
    const off = await send("run with codex: say hi");
    assert.equal(off.status, 200);
    const refused = await until(
      async () => (await results())[0],
      20_000,
      "a result",
    );
    assert.equal(refused.isError, true);

    await request("PUT", `/api/conversations/${conversation.id}/tools`, {
      tools: { agent: true },
    });
    await send("run with codex: say hi");
    const answered = await until(
      async () => (await results()).find((item) => !item.isError),
      20_000,
      "the agent's answer",
    );
    const text = JSON.stringify(answered.output);
    assert.match(text, /fake answer to say hi/);
    assert.match(text, /session fake-thread/);
    const args = JSON.parse(await readFile(log(), "utf8")) as string[];
    assert.ok(args.includes("read-only"));
    assert.ok(args.includes(folder));

    const list = (
      await request<DelegateList>(
        "GET",
        `/api/conversations/${conversation.id}/delegates`,
      )
    ).body;
    const codexInfo = list.agents.find((agent) => agent.id === "codex");
    assert.equal(codexInfo?.found, true);
    assert.equal(list.runs[0]?.status, "done");
    assert.equal(list.runs[0]?.sessionId, "fake-thread");
    // The session is kept in the work ledger, so it can be continued after this call and after a restart.
    const ledger = (await request<Workspace>("GET", "/api/workspace")).body
      .work;
    const row = ledger?.find((item) => item.session?.id === "fake-thread");
    assert.equal(row?.state, "done");
    assert.equal(row?.session?.agent, "codex");
    assert.equal(row?.conversationId, conversation.id);
    assert.match(row?.result ?? "", /fake answer to say hi/);
    // The command that opens the session in a terminal: in the result, on the run, and found by the call's ID.
    const command = `cd ${folder} && ${join(home, "bin", "codex")} resume fake-thread`;
    assert.equal(list.runs[0]?.terminalCommand, command);
    assert.match(text, /To open this session in a terminal/);
    assert.ok(text.includes(command));
    const byCall = (
      await request<DelegateCallRun>(
        "GET",
        `/api/delegates/calls/${encodeURIComponent(answered.callId)}`,
      )
    ).body;
    assert.equal(byCall.run?.id, list.runs[0]?.id);
    const unknown = await request("POST", "/api/delegates/nope/terminal");
    assert.equal(unknown.status, 404);
  });

  test("Stop kills the agent and the command it left running", async () => {
    await send("run with codex: hang please");
    const run = await until(
      async () =>
        (
          await request<DelegateList>(
            "GET",
            `/api/conversations/${conversation.id}/delegates`,
          )
        ).body.runs.find(
          (item) => item.status === "running" && item.task.includes("hang"),
        ),
      20_000,
      "a running delegate",
    );
    const pid = Number(
      await until(
        async () => readFile(`${log()}.pid`, "utf8").catch(() => undefined),
        10_000,
        "the pid",
      ),
    );
    assert.ok(alive(pid));
    // A session is not opened while its run goes on (Core never opens a terminal in these tests).
    const early = await request("POST", `/api/delegates/${run.id}/terminal`);
    assert.equal(early.status, 409);
    await request("POST", `/api/tasks/${run.taskId}/stop`);
    await until(
      async () => !alive(pid) || undefined,
      10_000,
      "the command to end",
    );
    const ended = await until(
      async () =>
        (
          await request<DelegateList>(
            "GET",
            `/api/conversations/${conversation.id}/delegates`,
          )
        ).body.runs.find(
          (item) => item.id === run.id && item.status !== "running",
        ),
      10_000,
      "the run to end",
    );
    assert.equal(ended.status, "stopped");
  });
});

describe("terminal commands", () => {
  test("quotes only what needs it, and pins the account", () => {
    assert.equal(shellQuote("/a/b-c_d.e"), "/a/b-c_d.e");
    assert.equal(shellQuote("/my folder/it's"), `'/my folder/it'"'"'s'`);
    assert.equal(
      terminalCommand({
        adapter: claudeCode,
        program: "/opt/x/claude",
        cwd: "/my folder",
        sessionId: "s1",
        account: { CLAUDE_CONFIG_DIR: "/home/me/.claude work" },
      }),
      `cd '/my folder' && CLAUDE_CONFIG_DIR='/home/me/.claude work' /opt/x/claude --resume s1`,
    );
    assert.match(
      terminalCommand({
        adapter: antigravity,
        program: "/opt/x/agy",
        cwd: "/w",
        sessionId: "c1",
        account: {},
      }),
      /--conversation c1$/,
    );
  });

  test("an account variable Core has is pinned; none, nothing", () => {
    const saved = process.env.CODEX_HOME;
    try {
      process.env.CODEX_HOME = "/accounts/work";
      assert.deepEqual(accountFor(codex, "/usr/bin/codex"), {
        CODEX_HOME: "/accounts/work",
      });
      delete process.env.CODEX_HOME;
      assert.deepEqual(accountFor(codex, "/usr/bin/codex"), {});
      assert.deepEqual(accountFor(antigravity, "/usr/bin/agy"), {});
    } finally {
      if (saved === undefined) delete process.env.CODEX_HOME;
      else process.env.CODEX_HOME = saved;
    }
  });
});

describe("runDelegate", () => {
  test("an agent that exits with no final event fails with its error output", async () => {
    const dir = await mkdtemp(join(tmpdir(), "workstation-delegate-run-"));
    try {
      const outcome = await runDelegate({
        program: process.execPath,
        args: ["-e", 'console.error("boom: not signed in"); process.exit(1)'],
        cwd: dir,
        env: process.env,
        parse: codex.parser(),
        onEvent: () => undefined,
      });
      assert.equal(outcome.ok, false);
      assert.equal(outcome.exitCode, 1);
      assert.match(outcome.stderr, /not signed in/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
