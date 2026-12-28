// Durable's controls beyond send and stop: steer, withdraw, continue, compact, reset, fork, edit and usage.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  ConversationInfo,
  Item,
  UsageSummary,
  Workspace,
} from "@workstation/protocol";
import { afterAll, beforeAll, describe, test } from "vitest";
import { silentLogger } from "../../base/logging/logger.ts";
import { type RunningCore, startCore } from "../../core.ts";
import {
  allItems,
  assistantText,
  client,
  EventStream,
  send,
  signIn,
  until,
} from "../../testing/helpers.ts";
import { scriptedCore } from "../../testing/scripted-core.ts";

describe("Durable's conversation controls", () => {
  let home: string;
  let core: RunningCore;
  let cookie: string;

  const request = client(() => ({ url: core.url, cookie }));
  const newConversation = async (): Promise<number> =>
    (await request<ConversationInfo>("POST", "/api/conversations", {})).body.id;
  const sendTo = (id: number, text: string, mode?: "steer" | "followUp") =>
    request<{ submissionId: number; status: string }>(
      "POST",
      `/api/conversations/${id}/messages`,
      { clientId: randomUUID(), text, ...(mode === undefined ? {} : { mode }) },
    );
  const items = (id: number) => allItems(core.url, cookie, 100, id);
  const idle = (stream: EventStream, from = 0) =>
    stream.next("live", (event) => !event.live.busy, 30_000, from);
  const answered = async (id: number, count: number) =>
    until(
      async () => {
        const all = await items(id);
        return all.filter((item) => item.kind === "assistant").length >= count
          ? all
          : undefined;
      },
      30_000,
      `${count} answers`,
    );

  beforeAll(async () => {
    home = await mkdtemp(join(tmpdir(), "workstation-controls-test-"));
    core = await startCore({
      scripted: true,
      home,
      port: 0,
      stubTokensPerSecond: 300,
      stubToolLineDelayMs: 5,
      log: silentLogger,
    });
    cookie = await signIn(core.url, core.home.token);
    // The test tools are off by default; these tests call them.
    await fetch(`${core.url}/api/tools`, {
      method: "PUT",
      headers: {
        cookie,
        origin: core.url,
        "content-type": "application/json",
      },
      body: JSON.stringify({ tools: { stub_report: true } }),
    });
  });

  afterAll(async () => {
    await core.close();
    await rm(home, { recursive: true, force: true });
  });

  test("a steer joins the work after the tool round", async () => {
    const id = await newConversation();
    const stream = await EventStream.open(core.url, cookie, id);
    try {
      await sendTo(id, "run the tool please");
      await stream.next("live", (event) =>
        event.live.tools.some((tool) => tool.status === "running"),
      );
      const steered = await sendTo(id, "short steer", "steer");
      assert.equal(steered.status, 200);
      const queued = await stream.next("live", (event) =>
        event.live.queued.some((item) => item.mode === "steer"),
      );
      assert.equal(queued.live.queued[0]?.text, "short steer");
      const all = await answered(id, 2);
      const result = all.findIndex((item) => item.kind === "toolResult");
      assert.ok(result !== -1);
      const next = all[result + 1];
      assert.equal(next?.kind, "user");
      assert.equal(next?.kind === "user" ? next.text.text : "", "short steer");
      // The model answered the steer, in the same run, instead of the tool result.
      assert.match(
        assistantText(all[result + 2]),
        /^Short answer to: short steer/,
      );
    } finally {
      await stream.close();
    }
  });

  test("a queued follow-up can be withdrawn before it is sent", async () => {
    const id = await newConversation();
    const stream = await EventStream.open(core.url, cookie, id);
    try {
      await sendTo(id, "write a long answer first");
      await stream.next("text", (event) => event.text.offset > 20);
      const follow = await sendTo(id, "short follow-up to withdraw");
      assert.equal(follow.body.status, "queued");
      await stream.next("live", (event) =>
        event.live.queued.some((item) => item.mode === "followUp"),
      );
      const withdrawn = await request(
        "DELETE",
        `/api/conversations/${id}/queued/${follow.body.submissionId}`,
      );
      assert.equal(withdrawn.status, 200);
      await stream.next("live", (event) => event.live.queued.length === 0);
      const again = await request(
        "DELETE",
        `/api/conversations/${id}/queued/${follow.body.submissionId}`,
      );
      assert.equal(again.status, 409);
      await idle(stream);
      const all = await items(id);
      assert.ok(
        !all.some(
          (item) =>
            item.kind === "user" &&
            item.text.text === "short follow-up to withdraw",
        ),
      );
    } finally {
      await stream.close();
    }
  });

  test("continue answers again after a stopped run", async () => {
    const id = await newConversation();
    const stream = await EventStream.open(core.url, cookie, id);
    try {
      await sendTo(id, "write a long answer to stop and continue");
      await stream.next("text", (event) => event.text.offset > 20);
      const busy = await request("POST", `/api/conversations/${id}/continue`);
      assert.equal(busy.status, 409);
      await request("POST", `/api/conversations/${id}/stop`);
      const stopped = await stream.next(
        "live",
        (event) => !event.live.busy && event.live.failure !== undefined,
      );
      assert.equal(stopped.live.failure?.reason, "aborted");
      // The lists say it was stopped, which is not a failure.
      const listed = await until(async () => {
        const workspace = (await request<Workspace>("GET", "/api/workspace"))
          .body;
        const found = workspace.conversations.find((item) => item.id === id);
        return found?.stopped === true ? found : undefined;
      });
      assert.equal(listed.failure, undefined);
      const from = stream.events.length;
      const resumed = await request(
        "POST",
        `/api/conversations/${id}/continue`,
      );
      assert.equal(resumed.status, 200);
      await stream.next("live", (event) => event.live.busy, 10_000, from);
      await idle(stream, from);
      const last = (await items(id)).at(-1);
      assert.equal(last?.kind, "assistant");
      assert.equal(last?.kind === "assistant" ? last.stopReason : "", "stop");
    } finally {
      await stream.close();
    }
  });

  test("compaction says when there is too little to summarize", async () => {
    const id = await newConversation();
    await sendTo(id, "short only");
    await answered(id, 1);
    const compacted = await request<{ compacted: boolean }>(
      "POST",
      `/api/conversations/${id}/compact`,
      {},
    );
    assert.equal(compacted.status, 200);
    assert.equal(compacted.body.compacted, false);
  });

  test("reset starts a new context from a handoff note", async () => {
    const id = await newConversation();
    await sendTo(id, "short before reset");
    await answered(id, 1);
    const reset = await request("POST", `/api/conversations/${id}/reset`, {
      handoff: "We were counting messages.",
    });
    assert.equal(reset.status, 200);
    const handoff = await until(async () =>
      (await items(id)).find(
        (item): item is Extract<Item, { kind: "note" }> =>
          item.kind === "note" && item.entryKind === "pi.reset",
      ),
    );
    assert.match(handoff.detail?.text ?? "", /We were counting messages\./);
    // The model sees only the handoff now: the stub answers the newest user message, the note.
    await sendTo(id, "short after reset");
    const all = await answered(id, 2);
    assert.match(
      assistantText(all.at(-1)),
      /^Short answer to: short after reset/,
    );
  });

  test("fork copies the messages up to a point, and edit sends new text in place of a message", async () => {
    const id = await newConversation();
    await sendTo(id, "short first");
    await answered(id, 1);
    await sendTo(id, "short second");
    const parent = await answered(id, 2);
    const firstAnswer = parent.find((item) => item.kind === "assistant");
    const second = parent.find(
      (item) => item.kind === "user" && item.text.text === "short second",
    );
    assert.ok(firstAnswer !== undefined && second !== undefined);

    const forked = await request<ConversationInfo>(
      "POST",
      `/api/conversations/${id}/fork`,
      { at: firstAnswer.id },
    );
    assert.equal(forked.status, 201);
    assert.match(forked.body.title, /\(fork\)$/);
    const copied = await items(forked.body.id);
    assert.deepEqual(
      copied.map((item) => item.id),
      parent.filter((item) => item.id <= firstAnswer.id).map((item) => item.id),
    );

    const refused = await request("POST", `/api/conversations/${id}/fork`, {
      at: firstAnswer.id,
      message: { clientId: randomUUID(), text: "short edit" },
    });
    assert.equal(refused.status, 400);

    const edited = await request<ConversationInfo>(
      "POST",
      `/api/conversations/${id}/fork`,
      {
        at: second.id,
        message: { clientId: randomUUID(), text: "short edited second" },
      },
    );
    assert.equal(edited.status, 201);
    const branch = await answered(edited.body.id, 2);
    const users = branch
      .filter((item) => item.kind === "user")
      .map((item) => (item.kind === "user" ? item.text.text : ""));
    assert.deepEqual(users, ["short first", "short edited second"]);
    assert.match(
      assistantText(branch.at(-1)),
      /^Short answer to: short edited second/,
    );
    // The original is untouched.
    assert.deepEqual(
      (await items(id)).map((item) => item.id),
      parent.map((item) => item.id),
    );
    const workspace = (await request<Workspace>("GET", "/api/workspace")).body;
    assert.ok(
      workspace.conversations.some(
        (item) => item.id === edited.body.id && /\(edit\)$/.test(item.title),
      ),
    );
  });

  test("Durable's tools and code mode are offered, and code mode can be switched off", async () => {
    // One whose answers come at once: this one's hold all of the instructions.
    const s = await scriptedCore();
    try {
      const catalog = (
        await s.request<{
          groups: { id: string; tools: { name: string }[] }[];
        }>("GET", "/api/tools")
      ).body;
      const names = catalog.groups.flatMap((group) =>
        group.tools.map((tool) => tool.name),
      );
      for (const name of [
        "read",
        "write",
        "edit",
        "bash",
        "abilities",
        "codemode",
      ])
        assert.ok(names.includes(name), name);
      const { id } = (
        await s.request<ConversationInfo>("POST", "/api/conversations", {})
      ).body;
      const prompt = async (text: string, count: number) => {
        await send(s.core.url, s.cookie, randomUUID(), text, id);
        const answers = await until(
          async () => {
            const all = (await allItems(s.core.url, s.cookie, 100, id)).filter(
              (item) => item.kind === "assistant",
            );
            return all.length >= count ? all : undefined;
          },
          30_000,
          `${count} answers`,
        );
        return assistantText(answers.at(-1));
      };
      assert.match(await prompt("system prompt, before", 1), /<codemode>/);
      const switched = await s.request(
        "PUT",
        `/api/conversations/${id}/tools`,
        {
          tools: { codemode: false },
        },
      );
      assert.equal(switched.status, 200);
      assert.doesNotMatch(
        await prompt("system prompt, after", 2),
        /<codemode>/,
      );
    } finally {
      await s.close();
    }
  });

  test("a conversation's own turn limit ends a run after that many tool steps", async () => {
    const id = await newConversation();
    const set = await request<ConversationInfo>(
      "PUT",
      `/api/conversations/${id}/run`,
      { maxTurns: 1, autoCompaction: false },
    );
    assert.equal(set.status, 200);
    assert.equal(set.body.maxTurns, 1);
    assert.equal(set.body.autoCompaction, false);
    const stream = await EventStream.open(core.url, cookie, id);
    try {
      await sendTo(id, "run the tool please");
      const ended = await stream.next(
        "live",
        (event) => !event.live.busy && event.live.failure !== undefined,
        30_000,
      );
      assert.equal(ended.live.failure?.reason, "turn_limit");
      // The lists say so too, once Core has read how the run ended.
      await until(async () => {
        const workspace = (await request<Workspace>("GET", "/api/workspace"))
          .body;
        return (
          workspace.conversations.find((item) => item.id === id)?.failure ===
            "turn_limit" || undefined
        );
      });
    } finally {
      await stream.close();
    }
    const cleared = await request<ConversationInfo>(
      "PUT",
      `/api/conversations/${id}/run`,
      { maxTurns: null, autoCompaction: null },
    );
    assert.equal(cleared.body.maxTurns, undefined);
    assert.equal(cleared.body.autoCompaction, undefined);
  });

  test("a conversation's own compaction thresholds, field by field, and null goes back", async () => {
    const id = await newConversation();
    const set = await request<ConversationInfo>(
      "PUT",
      `/api/conversations/${id}/run`,
      { compaction: { reserveTokens: 32768, backgroundTokens: 0 } },
    );
    assert.equal(set.status, 200);
    assert.deepEqual(set.body.compaction, {
      reserveTokens: 32768,
      backgroundTokens: 0,
    });
    // It still answers with them in its agent state.
    await sendTo(id, "short after thresholds");
    await answered(id, 1);
    const one = await request<ConversationInfo>(
      "PUT",
      `/api/conversations/${id}/run`,
      { compaction: { reserveTokens: null } },
    );
    assert.deepEqual(one.body.compaction, { backgroundTokens: 0 });
    const tooSmall = await request("PUT", `/api/conversations/${id}/run`, {
      compaction: { reserveTokens: 10 },
    });
    assert.equal(tooSmall.status, 400);
    const cleared = await request<ConversationInfo>(
      "PUT",
      `/api/conversations/${id}/run`,
      { compaction: { backgroundTokens: null } },
    );
    assert.equal(cleared.body.compaction, undefined);
  });

  test("usage is kept per conversation and for the whole store", async () => {
    const id = await newConversation();
    const stream = await EventStream.open(core.url, cookie, id);
    try {
      await sendTo(id, "short usage");
      const spent = await stream.next(
        "live",
        (event) => (event.live.usage?.total.totalTokens ?? 0) > 0,
      );
      assert.ok(
        Object.keys(spent.live.usage?.models ?? {}).includes("stub/stub-1"),
      );
      const whole = await request<UsageSummary>("GET", "/api/usage");
      assert.equal(whole.status, 200);
      assert.ok(
        whole.body.total.totalTokens >=
          (spent.live.usage?.total.totalTokens ?? 0),
      );
    } finally {
      await stream.close();
    }
  });
});

describe("compaction", () => {
  let home: string;
  let core: RunningCore;
  let cookie: string;

  beforeAll(async () => {
    home = await mkdtemp(join(tmpdir(), "workstation-compact-test-"));
    core = await startCore({
      scripted: true,
      home,
      port: 0,
      stubTokensPerSecond: 0,
      stubToolLineDelayMs: 0,
      log: silentLogger,
    });
    cookie = await signIn(core.url, core.home.token);
  });

  afterAll(async () => {
    await core.close();
    await rm(home, { recursive: true, force: true });
  });

  test("summarizes older messages into a note the model reads from", async () => {
    const headers = {
      cookie,
      origin: core.url,
      "content-type": "application/json",
    };
    const created = await fetch(`${core.url}/api/conversations`, {
      method: "POST",
      headers,
      body: "{}",
    });
    const { id } = (await created.json()) as ConversationInfo;
    // Long answers, past the 20,000 tokens Durable keeps verbatim by default.
    const count = 30;
    for (let index = 0; index < count; index++)
      await send(core.url, cookie, randomUUID(), `long answer ${index}`, id);
    await until(
      async () =>
        (await allItems(core.url, cookie, 100, id)).filter(
          (item) => item.kind === "assistant",
        ).length >= count,
      60_000,
      "every answer",
    );
    const compacted = await fetch(
      `${core.url}/api/conversations/${id}/compact`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({ instructions: "Keep the numbers" }),
      },
    );
    assert.equal(compacted.status, 200);
    assert.deepEqual(await compacted.json(), { compacted: true });
    const note = await until(
      async () =>
        (await allItems(core.url, cookie, 100, id)).find(
          (item): item is Extract<Item, { kind: "note" }> =>
            item.kind === "note" && item.entryKind === "pi.compaction",
        ),
      30_000,
      "a compaction note",
    );
    assert.ok((note.detail?.text.length ?? 0) > 0);
  });
});
