import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import type {
  ConversationInfo,
  ConversationSetup,
} from "@workstation/protocol";
import { type RunningCore, startCore } from "../core.ts";
import { silentLogger } from "../logging/logger.ts";
import { allItems, signIn, until } from "../testing/helpers.ts";
import { isShowcase, showcaseSteps, showcaseTurns } from "./showcase.ts";

describe("the UI showcase steps", () => {
  test("every element is there, once, in order", () => {
    const ids = showcaseSteps(new Set(["write", "subagent"])).map(
      (step) => step.id,
    );
    assert.deepEqual(ids, [
      "thinking",
      "tool-success",
      "tool-failed",
      "rich-text",
      "ask-text",
      "ask-single",
      "ask-multi",
      "ask-confirm",
      "file-html",
      "file-image",
      "subagent",
      "long",
      "summary",
    ]);
  });

  test("a step whose tool is off says so and calls nothing", () => {
    const steps = showcaseSteps(new Set());
    const skipped = steps.filter(
      (step) => step.id === "file-html" || step.id === "subagent",
    );
    assert.equal(skipped.length, 2);
    for (const step of skipped) assert.equal(step.call, undefined);
    assert.match(skipped[0]?.text ?? "", /skipped/);
    assert.equal(
      steps.some((step) => step.id === "file-image"),
      false,
    );
  });

  test("only the last step ends the run, and each asks for one question kind", () => {
    const steps = showcaseSteps(new Set(["write", "subagent"]));
    assert.equal(steps.at(-1)?.call, undefined);
    const kinds = steps
      .filter((step) => step.call?.name === "ask_human")
      .map((step) => step.call?.arguments.kind);
    assert.deepEqual(kinds, ["text", "single", "multi", "confirm"]);
  });

  test("steps that call nothing share a turn with the next one that does", () => {
    const turns = showcaseTurns(new Set(["write", "subagent"]));
    // Every turn but the last ends in a tool call, so the run goes on to the next.
    for (const turn of turns.slice(0, -1)) assert.ok(turn.call !== undefined);
    assert.equal(turns.at(-1)?.call, undefined);
    assert.deepEqual(turns.at(-1)?.ids, ["long", "summary"]);
    assert.deepEqual(turns[0]?.ids, ["thinking", "tool-success"]);
  });

  test("the skill's name in a message asks for it", () => {
    assert.equal(isShowcase("$ui-showcase"), true);
    assert.equal(isShowcase("show me the UI showcase"), true);
    assert.equal(isShowcase("a showcase of work"), false);
  });
});

describe("calling $ui-showcase", () => {
  let home: string;
  let core: RunningCore;
  let cookie: string;
  let conversation: ConversationInfo;

  const request = async <T>(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<T> => {
    const response = await fetch(`${core.url}${path}`, {
      method,
      headers: {
        cookie,
        origin: core.url,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return (await response.json()) as T;
  };

  before(async () => {
    home = await mkdtemp(join(tmpdir(), "workstation-showcase-test-"));
    core = await startCore({
      scripted: true,
      home: join(home, "data"),
      port: 0,
      stubTokensPerSecond: 0,
      stubToolLineDelayMs: 0,
      log: silentLogger,
    });
    cookie = await signIn(core.url, core.home.token);
    conversation = await request<ConversationInfo>(
      "POST",
      "/api/conversations",
      {
        title: "Showcase",
      },
    );
  });

  after(async () => {
    await core.close();
    await rm(home, { recursive: true, force: true });
  });

  test("switches the test tools on and walks to the first question", async () => {
    const before = await request<ConversationSetup>(
      "GET",
      `/api/conversations/${conversation.id}/setup`,
    );
    const test = (setup: ConversationSetup) =>
      setup.groups
        .find((group) => group.id === "stub")
        ?.tools.every((tool) => tool.enabled);
    assert.equal(test(before), false);
    await request("POST", `/api/conversations/${conversation.id}/messages`, {
      clientId: randomUUID(),
      text: "$ui-showcase",
    });
    const items = await until(
      async () => {
        const all = await allItems(core.url, cookie, 50, conversation.id);
        const text = JSON.stringify(all);
        return text.includes("Questions for you") ? all : undefined;
      },
      20_000,
      "the first question",
    );
    const text = JSON.stringify(items);
    assert.match(text, /Thinking and headings/);
    assert.match(text, /stub_report/);
    assert.match(text, /The showcase fails on purpose/);
    assert.match(text, /"type":"thinking"/);
    const after = await request<ConversationSetup>(
      "GET",
      `/api/conversations/${conversation.id}/setup`,
    );
    assert.equal(test(after), true);
  });
});
