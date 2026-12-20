// `ask_human`: the agent asks, the call parks on a signal, the owner answers from the web app, and the question
// survives a restart of Core.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import type {
  AskAnswer,
  ConversationInfo,
  Item,
  Workspace,
} from "@workstation/protocol";
import { type RunningCore, startCore } from "../core.ts";
import { silentLogger } from "../logging/logger.ts";
import { allItems, EventStream, signIn, until } from "../testing/helpers.ts";

describe("ask_human", () => {
  let home: string;
  let core: RunningCore;
  let cookie: string;

  const start = async () => {
    core = await startCore({
      scripted: true,
      home,
      port: 0,
      stubTokensPerSecond: 0,
      stubToolLineDelayMs: 0,
      log: silentLogger,
    });
    cookie = await signIn(core.url, core.home.token);
  };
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
  const newConversation = async (): Promise<number> =>
    (await request<ConversationInfo>("POST", "/api/conversations", {})).body.id;
  const sendTo = (id: number, text: string) =>
    request("POST", `/api/conversations/${id}/messages`, {
      clientId: randomUUID(),
      text,
    });
  const answer = (id: number, callId: string, reply: AskAnswer) =>
    request<{ error?: string }>("POST", `/api/conversations/${id}/answer`, {
      callId,
      answer: reply,
    });
  const waitingAsk = async (stream: EventStream) => {
    const event = await stream.next(
      "live",
      (e) => (e.live.asks?.length ?? 0) > 0,
      30_000,
    );
    const ask = event.live.asks?.[0];
    assert.ok(ask !== undefined);
    return ask;
  };
  const result = (id: number) =>
    until(
      async () => {
        const all = await allItems(core.url, cookie, 100, id);
        const found = all.find(
          (item): item is Extract<Item, { kind: "toolResult" }> =>
            item.kind === "toolResult" && item.name === "ask_human",
        );
        return found?.output.text;
      },
      30_000,
      "the answer as a tool result",
    );

  before(async () => {
    home = await mkdtemp(join(tmpdir(), "workstation-ask-test-"));
    await start();
  });

  after(async () => {
    await core.close();
    await rm(home, { recursive: true, force: true });
  });

  test("the owner picks an option, and the agent reads it", async () => {
    const id = await newConversation();
    const stream = await EventStream.open(core.url, cookie, id);
    try {
      await sendTo(id, "ask me single");
      const ask = await waitingAsk(stream);
      assert.equal(ask.question.kind, "single");
      assert.deepEqual(
        ask.question.options?.map((option) => option.id),
        ["blue", "green", "grey"],
      );
      assert.equal(ask.question.options?.[0]?.reason, "Matches the links.");
      // The lists show it waiting on the owner, with when its work started.
      const listed = await until(async () => {
        const workspace = (await request<Workspace>("GET", "/api/workspace"))
          .body;
        const found = workspace.conversations.find((item) => item.id === id);
        return found?.waiting === true ? found : undefined;
      });
      assert.equal(listed.busy, true);
      assert.equal(typeof listed.busySince, "number");
      // An answer that does not fit the question is refused, and the question keeps waiting.
      const wrong = await answer(id, ask.callId, {
        outcome: "answered",
        value: ["blue", "green"],
      });
      assert.equal(wrong.status, 400);
      const ok = await answer(id, ask.callId, {
        outcome: "answered",
        value: "green",
      });
      assert.equal(ok.status, 200);
      assert.match(await result(id), /answered: Green \(green\)/);
      await stream.next("live", (e) => !e.live.busy, 30_000);
      // Once it is idle, it no longer waits.
      await until(async () => {
        const workspace = (await request<Workspace>("GET", "/api/workspace"))
          .body;
        const found = workspace.conversations.find((item) => item.id === id);
        return found?.busy === false &&
          found.waiting === undefined &&
          found.busySince === undefined
          ? found
          : undefined;
      });
      const again = await answer(id, ask.callId, {
        outcome: "answered",
        value: "blue",
      });
      assert.equal(again.status, 404);
    } finally {
      await stream.close();
    }
  });

  test("several options, or an answer of the owner's own", async () => {
    const id = await newConversation();
    const stream = await EventStream.open(core.url, cookie, id);
    try {
      await sendTo(id, "ask me multi");
      const ask = await waitingAsk(stream);
      const ok = await answer(id, ask.callId, {
        outcome: "answered",
        value: ["blue", "teal"],
        note: "teal is fine too",
      });
      assert.equal(ok.status, 200);
      const text = await result(id);
      assert.match(text, /Blue \(blue\), "teal" \(their own answer\)/);
      assert.match(text, /Their note: teal is fine too/);
    } finally {
      await stream.close();
    }
  });

  test("a question asked from a code mode script is shown, waits, and its answer goes back to the script", async () => {
    const id = await newConversation();
    await request("PUT", `/api/conversations/${id}/tools`, {
      tools: { codemode: true },
    });
    const stream = await EventStream.open(core.url, cookie, id);
    try {
      await sendTo(id, "script ask me text");
      const ask = await waitingAsk(stream);
      assert.equal(ask.question.kind, "text");
      assert.equal(ask.question.title, "Your input");
      const ok = await answer(id, ask.callId, {
        outcome: "answered",
        value: "Make it purple",
      });
      assert.equal(ok.status, 200);
      const script = await until(
        async () => {
          const all = await allItems(core.url, cookie, 100, id);
          return all.find(
            (item): item is Extract<Item, { kind: "toolResult" }> =>
              item.kind === "toolResult" && item.name === "codemode",
          )?.output.text;
        },
        30_000,
        "the script's result",
      );
      assert.match(script, /answered: Make it purple/);
    } finally {
      await stream.close();
    }
  });

  test("a script waiting on a question can be stopped, and the question goes away", async () => {
    const id = await newConversation();
    await request("PUT", `/api/conversations/${id}/tools`, {
      tools: { codemode: true },
    });
    const stream = await EventStream.open(core.url, cookie, id);
    try {
      await sendTo(id, "script ask me text");
      const ask = await waitingAsk(stream);
      assert.equal(
        (await request("POST", `/api/conversations/${id}/stop`)).status,
        200,
      );
      await stream.next(
        "live",
        (e) => !e.live.busy && (e.live.asks?.length ?? 0) === 0,
        30_000,
      );
      const late = await answer(id, ask.callId, {
        outcome: "answered",
        value: "too late",
      });
      assert.equal(late.status, 404);
    } finally {
      await stream.close();
    }
  });

  test("declining or asking to discuss ends the call with the owner's note", async () => {
    const id = await newConversation();
    const stream = await EventStream.open(core.url, cookie, id);
    try {
      await sendTo(id, "ask me confirm");
      const ask = await waitingAsk(stream);
      assert.equal(ask.question.kind, "confirm");
      const reply = await answer(id, ask.callId, {
        outcome: "discuss",
        note: "Why do you need this?",
      });
      assert.equal(reply.status, 200);
      const text = await result(id);
      assert.match(text, /wrote in the chat instead/);
      assert.match(text, /Why do you need this\?/);
    } finally {
      await stream.close();
    }
  });

  test("a message typed while a question waits sets the question aside and is read next", async () => {
    const id = await newConversation();
    const stream = await EventStream.open(core.url, cookie, id);
    try {
      await sendTo(id, "ask me text");
      await waitingAsk(stream);
      await sendTo(id, "Let us talk about it first.");
      assert.match(await result(id), /wrote in the chat instead/);
      await until(
        async () => {
          const all = await allItems(core.url, cookie, 100, id);
          return all.some(
            (item) =>
              item.kind === "user" &&
              JSON.stringify(item).includes("Let us talk about it first."),
          )
            ? true
            : undefined;
        },
        30_000,
        "the owner's message in the transcript",
      );
    } finally {
      await stream.close();
    }
  });

  test("a parked question still waits but is marked parked, until it is answered", async () => {
    const id = await newConversation();
    const stream = await EventStream.open(core.url, cookie, id);
    try {
      const idle = await request("PATCH", `/api/conversations/${id}`, {
        parked: true,
      });
      assert.equal(idle.status, 409);
      await sendTo(id, "ask me text");
      const ask = await waitingAsk(stream);
      // Core learns that the run waits a moment after the question shows.
      const parked = await until(
        async () => {
          const tried = await request<ConversationInfo>(
            "PATCH",
            `/api/conversations/${id}`,
            { parked: true },
          );
          return tried.status === 200 ? tried : undefined;
        },
        30_000,
        "the question to be parked",
      );
      assert.equal(parked.status, 200);
      assert.equal(parked.body.parked, true);
      assert.equal(parked.body.waiting, true);
      const reply = await answer(id, ask.callId, {
        outcome: "answered",
        value: "Here it is.",
      });
      assert.equal(reply.status, 200);
      const after = await request<ConversationInfo>(
        "PATCH",
        `/api/conversations/${id}`,
        { pinned: false },
      );
      assert.notEqual(after.body.parked, true);
    } finally {
      await stream.close();
    }
  });

  test("a waiting question survives a restart of Core", async () => {
    const id = await newConversation();
    let stream = await EventStream.open(core.url, cookie, id);
    await sendTo(id, "ask me text");
    const fresh = await stream
      .next(
        "live",
        (e) =>
          e.live.asks?.some((item) => item.question.kind === "text") ?? false,
        30_000,
      )
      .finally(() => stream.close());
    const callId = fresh.live.asks?.find(
      (item) => item.question.kind === "text",
    )?.callId;
    assert.ok(callId !== undefined);
    await core.close();
    await start();
    stream = await EventStream.open(core.url, cookie, id);
    try {
      const snapshot = await stream.next("snapshot");
      const after = snapshot.live.asks?.[0];
      assert.ok(after !== undefined);
      assert.equal(after.callId, callId);
      const ok = await answer(id, callId, {
        outcome: "answered",
        value: "Make it blue",
      });
      assert.equal(ok.status, 200);
      assert.match(await result(id), /answered: Make it blue/);
    } finally {
      await stream.close();
    }
  });

  const askResults = async (id: number) =>
    (await allItems(core.url, cookie, 100, id)).filter(
      (item): item is Extract<Item, { kind: "toolResult" }> =>
        item.kind === "toolResult" && item.name === "ask_human",
    );
  const idle = (id: number) =>
    until(async () => {
      const list = await request<{ conversations: ConversationInfo[] }>(
        "GET",
        "/api/workspace",
      );
      return list.body.conversations.find((item) => item.id === id)?.busy ===
        false
        ? true
        : undefined;
    });

  test("Plan mode: the agent is told to plan, and approving the plan moves the conversation to Execute", async () => {
    const id = await newConversation();
    const mode = async () =>
      (
        await request<{ conversations: ConversationInfo[] }>(
          "GET",
          "/api/workspace",
        )
      ).body.conversations.find((item) => item.id === id)?.mode;
    await request("PATCH", `/api/conversations/${id}`, { mode: "plan" });
    assert.equal(await mode(), "plan");
    const setup = await request("GET", `/api/conversations/${id}/setup`);
    assert.match(JSON.stringify(setup.body), /in Plan mode/);
    const stream = await EventStream.open(core.url, cookie, id);
    try {
      await sendTo(id, "ask me confirm");
      const ask = await waitingAsk(stream);
      await answer(id, ask.callId, { outcome: "answered", value: true });
      await until(async () =>
        (await mode()) === undefined ? true : undefined,
      );
      // Core starts the work with a note of its own once the turn ends.
      await until(
        async () =>
          (await allItems(core.url, cookie, 100, id)).some(
            (item) =>
              item.kind === "user" &&
              /approved your plan/.test(item.text.text) &&
              item.from?.trust === "system",
          )
            ? true
            : undefined,
        30_000,
        "the approval note",
      );
      const after = await request("GET", `/api/conversations/${id}/setup`);
      assert.doesNotMatch(JSON.stringify(after.body), /in Plan mode/);
    } finally {
      await stream.close();
    }
    await idle(id);
  });

  test("Ask to edit mode is told only to an agent that can change files", async () => {
    const id = await newConversation();
    await request("PATCH", `/api/conversations/${id}`, { mode: "ask" });
    const plain = await request("GET", `/api/conversations/${id}/setup`);
    assert.match(JSON.stringify(plain.body), /in Ask to edit mode/);
    // The coordinator has no file or shell tools, so the mode has nothing to say to it.
    const { coordinator } = (
      await request<{ coordinator: number }>("GET", "/api/workspace")
    ).body;
    await request("PATCH", `/api/conversations/${coordinator}`, {
      mode: "ask",
    });
    const above = await request(
      "GET",
      `/api/conversations/${coordinator}/setup`,
    );
    assert.equal(above.status, 200);
    assert.doesNotMatch(JSON.stringify(above.body), /in Ask to edit mode/);
    await request("PATCH", `/api/conversations/${coordinator}`, {
      mode: "execute",
    });
  });

  test("a side chat copies the conversation, is told it changes nothing, and leaves the original alone", async () => {
    const id = await newConversation();
    const empty = await request<{ error?: string }>(
      "POST",
      `/api/conversations/${id}/fork`,
      { side: true },
    );
    assert.equal(empty.status, 409);
    await sendTo(id, "hello there");
    await idle(id);
    const made = await request<ConversationInfo>(
      "POST",
      `/api/conversations/${id}/fork`,
      { side: true },
    );
    assert.equal(made.status, 201);
    assert.equal(made.body.sideOf, id);
    assert.match(made.body.title, /^Side: /);
    const copied = await allItems(core.url, cookie, 100, made.body.id);
    assert.ok(
      copied.some(
        (item) => item.kind === "user" && item.text.text === "hello there",
      ),
    );
    const setup = await request(
      "GET",
      `/api/conversations/${made.body.id}/setup`,
    );
    assert.match(JSON.stringify(setup.body), /This is a side chat/);
    const original = await request("GET", `/api/conversations/${id}/setup`);
    assert.doesNotMatch(JSON.stringify(original.body), /side chat/);
  });

  test("a yes reads as a clear go-ahead, and the same question asked again is answered from it", async () => {
    const id = await newConversation();
    const stream = await EventStream.open(core.url, cookie, id);
    try {
      await sendTo(id, "ask me twice");
      const ask = await waitingAsk(stream);
      const ok = await answer(id, ask.callId, {
        outcome: "answered",
        value: true,
      });
      assert.equal(ok.status, 200);
      const both = await until(async () => {
        const found = await askResults(id);
        return found.length >= 2 ? found : undefined;
      });
      assert.match(
        both[0]?.output.text ?? "",
        /^The person answered: Yes\.\nGo ahead now\. Do not ask this again\./,
      );
      // The repeat never reached the person: it was answered from the first.
      assert.match(
        both[1]?.output.text ?? "",
        /^You already asked this, and the answer stands\. The person answered: Yes\./,
      );
      await idle(id);
      const last = await stream.next("live", (e) => !e.live.busy, 30_000);
      assert.equal(last.live.asks?.length ?? 0, 0);
    } finally {
      await stream.close();
    }
  });

  test("a different question, or the same one after a new message, is asked again", async () => {
    const id = await newConversation();
    const stream = await EventStream.open(core.url, cookie, id);
    try {
      await sendTo(id, "ask me confirm");
      const first = await waitingAsk(stream);
      await answer(id, first.callId, { outcome: "answered", value: false });
      assert.match(
        (await result(id)) ?? "",
        /^The person answered: No\.\nDo not do it, and do not ask this again\./,
      );
      await idle(id);
      // After a new message from the person, the same question parks again.
      await sendTo(id, "ask me confirm");
      const second = await stream.next(
        "live",
        (e) => e.live.asks?.some((a) => a.callId !== first.callId) ?? false,
        30_000,
      );
      const again = second.live.asks?.find((a) => a.callId !== first.callId);
      assert.ok(again !== undefined);
      // And a different question parks too.
      await answer(id, again.callId, { outcome: "answered", value: true });
      await idle(id);
      await sendTo(id, "ask me text");
      const text = await stream.next(
        "live",
        (e) => e.live.asks?.some((a) => a.question.kind === "text") ?? false,
        30_000,
      );
      const waiting = text.live.asks?.find((a) => a.question.kind === "text");
      assert.ok(waiting !== undefined);
      await answer(id, waiting.callId, { outcome: "declined" });
    } finally {
      await stream.close();
    }
  });

  test("after a rate-limited request is retried, the answered question is not asked again", async () => {
    const id = await newConversation();
    const stream = await EventStream.open(core.url, cookie, id);
    try {
      await sendTo(id, "ask me then fail");
      const ask = await waitingAsk(stream);
      await answer(id, ask.callId, { outcome: "answered", value: true });
      await idle(id);
      const items = await allItems(core.url, cookie, 100, id);
      const results = items.filter(
        (item) => item.kind === "toolResult" && item.name === "ask_human",
      );
      assert.equal(results.length, 1);
      const answerItem = items
        .filter((item) => item.kind === "assistant")
        .at(-1);
      assert.match(
        JSON.stringify(answerItem),
        /The ask_human tool returned: The person answered: Yes/,
      );
    } finally {
      await stream.close();
    }
  });
});
