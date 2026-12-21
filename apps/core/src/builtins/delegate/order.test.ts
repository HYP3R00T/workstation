// The delegation order: `delegate` with agent "auto" walks the installed coding agents in the owner's order, marks one
// that is out of tokens and moves on, and a project coordinator is told the order.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import type {
  ConversationInfo,
  DelegationState,
  Item,
  Project,
  Workspace,
} from "@workstation/protocol";
import { type RunningCore, startCore } from "../../core.ts";
import { silentLogger } from "../../logging/logger.ts";
import {
  allItems,
  assistantText,
  signIn,
  until,
} from "../../testing/helpers.ts";
import { outOfTokens } from "./order.ts";

const FAKE_CLAUDE = `#!/usr/bin/env node
console.error("You have hit your usage limit. It resets at 5pm.");
process.exit(1);
`;
const FAKE_CODEX = `#!/usr/bin/env node
const args = process.argv.slice(2);
const task = args.at(-1);
const say = (event) => console.log(JSON.stringify(event));
say({ type: "thread.started", thread_id: "fake-thread" });
say({ type: "item.completed", item: { type: "agent_message", text: "fake answer to " + task } });
say({ type: "turn.completed", usage: { input_tokens: 1, output_tokens: 1 } });
`;

describe("out of tokens", () => {
  test("is told from failing at the task", () => {
    assert.equal(
      outOfTokens("You have hit your usage limit."),
      "usage limit reached",
    );
    assert.equal(outOfTokens("Error 429 Too Many Requests"), "rate limited");
    assert.equal(outOfTokens("boom: not signed in"), "not signed in");
    assert.equal(
      outOfTokens("Quota exceeded for this project"),
      "out of quota or credits",
    );
    assert.equal(outOfTokens("TypeError: x is not a function"), undefined);
  });
});

describe("delegation order through Core", () => {
  let home: string;
  let core: RunningCore;
  let cookie: string;
  let conversation: ConversationInfo;
  let project: Project;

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
  const delegateResults = async () =>
    (await allItems(core.url, cookie, 100, conversation.id)).filter(
      (item): item is Extract<Item, { kind: "toolResult" }> =>
        item.kind === "toolResult" && item.name === "agent",
    );
  const send = (id: number, text: string) =>
    request("POST", `/api/conversations/${id}/messages`, {
      clientId: randomUUID(),
      text,
    });
  const nth = (count: number) =>
    until(
      async () => {
        const found = await delegateResults();
        return found.length >= count ? found[count - 1] : undefined;
      },
      30_000,
      `delegate result ${count}`,
    );

  before(async () => {
    home = await mkdtemp(join(tmpdir(), "ws-order-"));
    const bin = join(home, "bin");
    const folder = join(home, "site");
    await mkdir(bin);
    await mkdir(folder);
    await writeFile(join(bin, "claude"), FAKE_CLAUDE);
    await writeFile(join(bin, "codex"), FAKE_CODEX);
    await chmod(join(bin, "claude"), 0o755);
    await chmod(join(bin, "codex"), 0o755);
    process.env.WORKSTATION_DELEGATE_PATH = bin;
    core = await startCore({
      scripted: true,
      home: join(home, "data"),
      port: 0,
      stubTokensPerSecond: 0,
      stubToolLineDelayMs: 0,
      log: silentLogger,
      picker: null,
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
    project = (
      await request<Project>("POST", "/api/projects", {
        name: "Site",
        folders: [folder],
      })
    ).body;
    const workspace = (await request<Workspace>("GET", "/api/workspace")).body;
    const section = workspace.sections.find(
      (item) => item.projectId === project.id,
    );
    conversation = (
      await request<ConversationInfo>("POST", "/api/conversations", {
        sectionId: section?.id,
      })
    ).body;
    await request("PUT", `/api/conversations/${conversation.id}/tools`, {
      tools: { agent: true },
    });
  });
  after(async () => {
    delete process.env.WORKSTATION_DELEGATE_PATH;
    await core.close();
    await rm(home, { recursive: true, force: true });
  });

  test("the default order lists every backend, the built-in one first", async () => {
    const state = (await request<DelegationState>("GET", "/api/delegation"))
      .body;
    assert.deepEqual(
      state.order.map((item) => item.backend),
      ["workstation", "claude-code", "codex", "antigravity"],
    );
    assert.equal(
      state.backends.find((b) => b.backend === "codex")?.found,
      true,
    );
    assert.equal(
      state.backends.find((b) => b.backend === "workstation")?.found,
      true,
    );
  });

  test("auto moves past an agent that is out of tokens, then skips it", async () => {
    await send(conversation.id, "run with auto: say hi");
    const first = await nth(1);
    assert.equal(
      first.isError,
      false,
      JSON.stringify(first.diagnostics ?? first.output.text),
    );
    assert.match(
      first.output.text,
      /Claude Code: usage limit reached, moved on/,
    );
    assert.match(first.output.text, /fake answer to say hi/);
    const state = (await request<DelegationState>("GET", "/api/delegation"))
      .body;
    const claude = state.backends.find((b) => b.backend === "claude-code");
    assert.equal(claude?.reason, "usage limit reached");
    assert.ok((claude?.exhaustedUntil ?? 0) > Date.now());
    await send(conversation.id, "run with auto: once more");
    const second = await nth(2);
    assert.match(
      second.output.text,
      /Claude Code: skipped, usage limit reached/,
    );
    assert.match(second.output.text, /fake answer to once more/);
  });

  test("a new order is stored, clears the marks, and must list every backend once", async () => {
    const bad = await request("PUT", "/api/delegation", {
      order: [{ backend: "codex", enabled: true }],
    });
    assert.equal(bad.status, 400);
    const saved = await request<DelegationState>("PUT", "/api/delegation", {
      order: [
        { backend: "codex", enabled: true },
        { backend: "workstation", enabled: true },
        { backend: "claude-code", enabled: false },
        { backend: "antigravity", enabled: true },
      ],
    });
    assert.equal(saved.status, 200);
    assert.deepEqual(
      saved.body.backends.map((b) => b.exhaustedUntil),
      [undefined, undefined, undefined, undefined],
    );
    await send(conversation.id, "run with auto: third");
    const third = await nth(3);
    assert.equal(third.isError, false);
    assert.doesNotMatch(third.output.text, /Claude Code/);
    assert.match(third.output.text, /fake answer to third/);
  });

  test("a short task the owner did not hand to an agent is sent back to do here", async () => {
    await send(conversation.id, "delegate unasked: say hi");
    const fourth = await nth(4);
    assert.equal(fourth.isError, true);
    assert.match(fourth.output.text, /looks like a small task/);
  });

  test("a project coordinator is told the order", async () => {
    const opened = (
      await request<ConversationInfo>(
        "POST",
        `/api/projects/${project.id}/coordinator`,
        {},
      )
    ).body;
    await send(opened.id, "show the system prompt");
    const prompt = await until(
      async () => {
        const last = (await allItems(core.url, cookie, 100, opened.id))
          .filter((item) => item.kind === "assistant")
          .at(-1);
        const text = last === undefined ? "" : assistantText(last);
        return /Delegation order/.test(text) ? text : undefined;
      },
      30_000,
      "the prompt",
    );
    // A coordinator chooses who does the work, so its prompt has the agents list.
    assert.match(prompt, /Agents you can start by name/);
    assert.match(prompt, /1\. Codex/);
    assert.match(prompt, /2\. the built-in worker/);
    assert.doesNotMatch(prompt, /\d\. Claude Code/);
  });

  test("with external agents off, no prompt mentions them and none can be used", async () => {
    const prefs = await request<{ revision: string }>(
      "GET",
      "/api/preferences",
    );
    await request("PATCH", "/api/preferences", {
      revision: prefs.body.revision,
      set: { "agents.external": false },
    });
    const opened = (
      await request<ConversationInfo>(
        "POST",
        `/api/projects/${project.id}/coordinator`,
        {},
      )
    ).body;
    await send(opened.id, "show the system prompt again");
    const prompt = await until(
      async () => {
        const last = (await allItems(core.url, cookie, 100, opened.id))
          .filter((item) => item.kind === "assistant")
          .at(-1);
        const text = last === undefined ? "" : assistantText(last);
        return /Hand every task to the built-in worker/.test(text)
          ? text
          : undefined;
      },
      30_000,
      "the prompt",
    );
    assert.doesNotMatch(prompt, /Claude Code|Codex|Antigravity|coding agent/);
    await send(conversation.id, "run with codex: refused now");
    const refused = await nth(5);
    assert.equal(refused.isError, true);
    assert.match(refused.output.text, /switched off/);
  });
});
