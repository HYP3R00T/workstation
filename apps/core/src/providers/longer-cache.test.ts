// When a conversation gets Claude's one-hour cache, and that the request really asks for it, with a key and with a plan.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import type {
  ConversationInfo,
  LoginState,
  ProviderState,
} from "@workstation/protocol";
import { allItems, assistantText, until } from "../testing/helpers.ts";
import { scriptedCore } from "../testing/scripted-core.ts";
import {
  longerCacheExtension,
  pausesWithinTheHour,
  withLongerCache,
} from "./longer-cache.ts";

const MINUTE = 60_000;

/** Answers asked for at these minutes, each after a message, and the next request at `now`. */
const at = (minutes: number[], now: number) =>
  pausesWithinTheHour(
    minutes.flatMap((minute) => [
      { role: "user", timestamp: minute * MINUTE },
      { role: "assistant", timestamp: minute * MINUTE },
    ]),
    now * MINUTE,
  );

test("two pauses within the hour ask for the longer cache, and one longer than that ends it", () => {
  assert.equal(at([], 0), false);
  assert.equal(at([0, 1, 2, 3], 4), false);
  assert.equal(at([0], 20), false);
  assert.equal(at([0, 20], 40), true);
  // Quick messages in between change nothing.
  assert.equal(at([0, 20, 21, 41, 42], 43), true);
  // A night in between starts over.
  assert.equal(at([0, 20, 40], 640), false);
  assert.equal(at([0, 20, 40, 640], 660), false);
  assert.equal(at([0, 20, 40, 640, 660], 680), true);
  // Exactly five minutes and exactly an hour are too late for the five minutes and for the hour.
  assert.equal(at([0, 5], 10), true);
  assert.equal(at([0, 60], 120), false);
});

test("every mark gets the hour, one with a lifetime keeps it, and other providers are left alone", () => {
  const model = { provider: "anthropic", api: "anthropic-messages", id: "m" };
  const mark = { type: "ephemeral" };
  const body = {
    model: "m",
    system: [{ type: "text", text: "s", cache_control: mark }],
    tools: [{ name: "a" }, { name: "b", cache_control: mark }],
    messages: [
      { role: "user", content: "plain" },
      {
        role: "user",
        content: [
          { type: "text", text: "x" },
          { type: "text", text: "y", cache_control: mark },
          { type: "text", text: "z", cache_control: { ...mark, ttl: "5m" } },
        ],
      },
    ],
  };
  const before = structuredClone(body);
  const long = { type: "ephemeral", ttl: "1h" };
  assert.deepEqual(withLongerCache(model, body), {
    model: "m",
    system: [{ type: "text", text: "s", cache_control: long }],
    tools: [{ name: "a" }, { name: "b", cache_control: long }],
    messages: [
      { role: "user", content: "plain" },
      {
        role: "user",
        content: [
          { type: "text", text: "x" },
          { type: "text", text: "y", cache_control: long },
          { type: "text", text: "z", cache_control: { ...mark, ttl: "5m" } },
        ],
      },
    ],
  });
  assert.deepEqual(body, before);
  // A second account at Anthropic is the same provider.
  assert.ok(withLongerCache({ ...model, provider: "anthropic~2" }, body));
  assert.equal(
    withLongerCache({ ...model, provider: "github-copilot" }, body),
    undefined,
  );
  assert.equal(
    withLongerCache({ ...model, provider: "openai", api: "x" }, body),
    undefined,
  );
  // Sent to another subscription's model instead.
  assert.equal(withLongerCache({ ...model, id: "other" }, body), undefined);
});

test("a helper keeps the five minutes, whatever its pauses", async () => {
  const [found] = longerCacheExtension((id) => id === 1).hooks ?? [];
  const { beforeRequest, beforeProviderRequest } = (found?.handlers ??
    {}) as Record<
    "beforeRequest" | "beforeProviderRequest",
    (request: unknown, api: unknown) => unknown
  >;
  const messages = [40, 20].map((ago) => ({
    role: "assistant",
    timestamp: Date.now() - ago * MINUTE,
  }));
  const request = {
    model: { provider: "anthropic", api: "anthropic-messages", id: "m" },
    payload: { model: "m", messages: [] },
  };
  for (const [conversationId, changed] of [
    [1, true],
    [2, false],
  ] as const) {
    await beforeRequest({ messages }, { conversationId });
    const next = await beforeProviderRequest(request, { conversationId });
    assert.equal(next !== undefined, changed);
  }
});

const MODEL = "claude-opus-5-6";
type Sent = {
  model: string;
  ttls: (string | undefined)[];
  plan: boolean;
  text: string;
};

/** Anthropic's address, answered here: what each request marks for the cache, and whether it came with a plan. */
function anthropic(sent: Sent[]) {
  const real = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    if (new URL(request.url).hostname !== "api.anthropic.com")
      return real(input, init);
    const body = await request.text();
    const ttls: (string | undefined)[] = [];
    const { model } = JSON.parse(body, (key, value: { ttl?: string }) => {
      if (key === "cache_control") ttls.push(value.ttl);
      return value;
    }) as { model: string };
    sent.push({
      model,
      ttls,
      plan: request.headers.get("authorization") !== null,
      text: body,
    });
    const usage = { input_tokens: 1, output_tokens: 1 };
    const events = [
      {
        type: "message_start",
        message: {
          id: randomUUID(),
          type: "message",
          role: "assistant",
          model,
          content: [],
          usage,
        },
      },
      {
        type: "content_block_start",
        index: 0,
        content_block: { type: "text", text: "" },
      },
      {
        type: "content_block_delta",
        index: 0,
        delta: { type: "text_delta", text: `answer ${sent.length}` },
      },
      { type: "content_block_stop", index: 0 },
      { type: "message_delta", delta: { stop_reason: "end_turn" }, usage },
      { type: "message_stop" },
    ];
    return new Response(
      events
        .map((item) => `event: ${item.type}\ndata: ${JSON.stringify(item)}\n\n`)
        .join(""),
      { headers: { "content-type": "text/event-stream" } },
    );
  };
  return () => {
    globalThis.fetch = real;
  };
}

for (const [name, key, plan] of [
  ["an API key", "sk-ant-api03-test", false],
  ["a Claude plan", "sk-ant-oat01-test", true],
] as const)
  test(`a conversation asks for the hour after its second pause, with ${name}`, async () => {
    const sent: Sent[] = [];
    const restore = anthropic(sent);
    const now = Date.now;
    let later = 0;
    Date.now = () => now() + later;
    const core = await scriptedCore();
    try {
      const { body: login } = await core.request<LoginState>(
        "POST",
        "/api/providers/anthropic/login",
        { method: "api_key" },
      );
      const state = async () =>
        (await core.request<ProviderState>("GET", "/api/providers")).body;
      const promptId = await until(
        async () => (await state()).login?.prompt?.id,
        5000,
        "the question for the key",
      );
      await core.request("POST", `/api/logins/${login.id}/answer`, {
        promptId,
        value: key,
      });
      await until(
        async () => (await state()).login?.status === "done" || undefined,
        5000,
        "the sign-in",
      );
      await core.request("PUT", "/api/model", {
        provider: "anthropic",
        modelId: MODEL,
      });
      const { body: chat } = await core.request<ConversationInfo>(
        "POST",
        "/api/conversations",
        { message: { clientId: randomUUID(), text: "message 0" } },
      );
      const asked: Sent[] = [];
      for (let turn = 0; turn < 4; turn += 1) {
        if (turn > 0) {
          later += (turn === 3 ? 90 : 20) * MINUTE;
          await core.request("POST", `/api/conversations/${chat.id}/messages`, {
            clientId: randomUUID(),
            text: `message ${turn}`,
          });
        }
        await until(
          async () =>
            (await allItems(core.core.url, core.cookie, 30, chat.id)).filter(
              (item) => assistantText(item).startsWith("answer "),
            ).length ===
              turn + 1 || undefined,
          15_000,
          `answer ${turn}`,
        );
        // The title is asked of the same address, with a small model.
        const own = sent.findLast(
          (item) =>
            item.model === MODEL && item.text.includes(`message ${turn}`),
        );
        assert.ok(own);
        asked.push(own);
      }
      assert.ok(asked.every((item) => item.plan === plan));
      // The first message, one pause, two pauses, and a pause of an hour and a half.
      assert.deepEqual(
        asked.map((item) => [...new Set(item.ttls)]),
        [[undefined], [undefined], ["1h"], [undefined]],
      );
      // The prompt is sent and stored again with it, not only the new message.
      assert.ok((asked[2]?.ttls.length ?? 0) > 1);
    } finally {
      Date.now = now;
      await core.close();
      restore();
    }
  });
