// What the owner adds to the providers: models at an own address, a second account, and models a provider lists that
// Pi's catalog does not have.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  ConversationInfo,
  LoginState,
  ModelInfo,
  ProviderState,
} from "@workstation/protocol";
import { test } from "vitest";
import { silentLogger } from "../../base/logging/logger.ts";
import { startCore } from "../../core.ts";
import {
  createFakeProvider,
  FAKE_MODEL,
  FAKE_PROVIDER,
} from "../../testing/fake-provider.ts";
import {
  allItems,
  assistantText,
  client,
  signIn,
  until,
} from "../../testing/helpers.ts";
import { scriptedCore } from "../../testing/scripted-core.ts";
import { type AnyModel, createProvider, fauxProvider } from "../engine/ai.ts";
import { accountOf } from "./accounts.ts";
import { newModels, readList } from "./listed-models.ts";

/** A model server as LM Studio, llama.cpp or Ollama is one: a list, and answers in OpenAI's shape. */
async function modelServer() {
  const list = [{ id: "tiny-1", max_model_len: 65_536 }, { id: "tiny-2" }];
  const keys: (string | undefined)[] = [];
  const asked: { model?: string }[] = [];
  const server = createServer((request, response) => {
    keys.push(request.headers.authorization);
    if (request.url === "/v1/models") {
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify({ object: "list", data: list }));
      return;
    }
    if (request.url !== "/v1/chat/completions") {
      response.writeHead(404).end();
      return;
    }
    let body = "";
    request.on("data", (part) => {
      body += String(part);
    });
    request.on("end", () => {
      const { model } = JSON.parse(body) as { model: string };
      asked.push({ model });
      response.setHeader("content-type", "text/event-stream");
      const chunk = (delta: unknown, finish: string | null) =>
        `data: ${JSON.stringify({ id: "1", object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
      response.end(
        `${chunk({ role: "assistant", content: `${model} here` }, null)}${chunk({}, "stop")}data: [DONE]\n\n`,
      );
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return {
    address: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    list,
    keys,
    asked,
    close: () => new Promise((done) => server.close(done)),
  };
}

test("models at an own address: added, asked, described, kept over a restart and removed", async () => {
  const home = await mkdtemp(join(tmpdir(), "workstation-own-"));
  const models = await modelServer();
  const start = () =>
    startCore({
      scripted: true,
      home,
      port: 0,
      extraProviders: [createFakeProvider()],
      log: silentLogger,
    });
  let core = await start();
  let cookie = await signIn(core.url, core.home.token);
  const call = client(() => ({ url: core.url, cookie }));
  const state = async () =>
    (await call<ProviderState>("GET", "/api/providers")).body;
  const listed = async (id: string) =>
    (await call<{ models: ModelInfo[] }>("GET", `/api/providers/${id}/models`))
      .body.models;
  try {
    for (const address of ["ftp://x", "http://me:secret@127.0.0.1", "nowhere"])
      assert.equal(
        (await call("POST", "/api/providers", { name: "No", address })).status,
        400,
      );
    assert.equal(
      (
        await call("POST", "/api/providers", {
          name: "No",
          address: "http://127.0.0.1:9",
        })
      ).status,
      502,
    );
    const { id } = (
      await call<{ id: string }>("POST", "/api/providers", {
        name: "My computer",
        address: models.address,
        key: "own-key-123",
      })
    ).body;
    assert.equal(id, "my-computer");
    const own = (await state()).providers.find((item) => item.id === id);
    assert.equal(own?.connected, "api_key");
    assert.equal(own?.address, `${models.address}/v1`);
    assert.deepEqual(
      (await listed(id)).map((item) => [item.id, item.contextWindow]),
      [
        ["tiny-1", 65_536],
        ["tiny-2", 32_768],
      ],
    );
    // The key is in the credential store alone.
    assert.doesNotMatch(JSON.stringify(await state()), /own-key/);
    assert.doesNotMatch(
      await readFile(core.home.ownProviders, "utf8"),
      /own-key/,
    );

    await call("PUT", "/api/model", { provider: id, modelId: "tiny-1" });
    const { body: chat } = await call<ConversationInfo>(
      "POST",
      "/api/conversations",
      { message: { clientId: randomUUID(), text: "hello" } },
    );
    await until(
      async () =>
        (await allItems(core.url, cookie, 10, chat.id)).find(
          (item) => assistantText(item) === "tiny-1 here",
        ),
      15_000,
      "the server's answer",
    );
    assert.ok(models.keys.every((key) => key === "Bearer own-key-123"));

    // What a model can do is the owner's to say, and a new list does not undo it.
    await call("PUT", `/api/providers/${id}/models`, {
      id: "tiny-2",
      images: true,
      reasoning: true,
      contextWindow: 8000,
    });
    await call("PUT", `/api/providers/${id}/models`, { id: "unlisted" });
    models.list.push({ id: "tiny-3" });
    const { body: read } = await call<{ added: number }>(
      "POST",
      `/api/providers/${id}/refresh`,
    );
    assert.equal(read.added, 1);

    await core.close();
    core = await start();
    cookie = await signIn(core.url, core.home.token);
    const after = await listed(id);
    assert.deepEqual(
      after.map((item) => item.id),
      ["tiny-1", "tiny-2", "tiny-3", "unlisted"],
    );
    assert.deepEqual(
      [after[1]?.images, after[1]?.reasoning, after[1]?.contextWindow],
      [true, true, 8000],
    );
    assert.equal((await state()).model.provider, id);

    await call("PUT", `/api/providers/${id}/models`, {
      id: "unlisted",
      removed: true,
    });
    assert.equal((await listed(id)).length, 3);
    assert.equal((await call("DELETE", `/api/providers/${id}`)).status, 200);
    const left = await state();
    assert.ok(!left.providers.some((item) => item.id === id));
    assert.notEqual(left.model.provider, id);
    assert.doesNotMatch(
      await readFile(core.home.credentials, "utf8"),
      /own-key/,
    );
    assert.equal((await call("DELETE", "/api/providers/openai")).status, 404);
  } finally {
    await core.close();
    await models.close();
    await rm(home, { recursive: true, force: true });
  }
});

test("a second account has its own sign-in, and its answers are its own", async () => {
  const home = await mkdtemp(join(tmpdir(), "workstation-accounts-"));
  const core = await startCore({
    scripted: true,
    home,
    port: 0,
    extraProviders: [createFakeProvider()],
    log: silentLogger,
  });
  const cookie = await signIn(core.url, core.home.token);
  const call = client(() => ({ url: core.url, cookie }));
  const connect = async (id: string, key: string) => {
    const { body: login } = await call<LoginState>(
      "POST",
      `/api/providers/${id}/login`,
      { method: "api_key" },
    );
    const promptId = await until(
      async () =>
        (await call<ProviderState>("GET", "/api/providers")).body.login?.prompt
          ?.id,
      5000,
      "the question for the key",
    );
    await call("POST", `/api/logins/${login.id}/answer`, {
      promptId,
      value: key,
    });
    await until(
      async () =>
        (await call<ProviderState>("GET", "/api/providers")).body.login
          ?.status === "done"
          ? true
          : undefined,
      5000,
      "the sign-in",
    );
  };
  try {
    await connect(FAKE_PROVIDER, "first-key");
    const { id } = (
      await call<{ id: string }>(
        "POST",
        `/api/providers/${FAKE_PROVIDER}/accounts`,
        { name: "Fake (work)" },
      )
    ).body;
    assert.equal(id, `${FAKE_PROVIDER}~2`);
    // Not signed in by the first account's key.
    assert.equal(
      (await call("PUT", "/api/model", { provider: id, modelId: FAKE_MODEL }))
        .status,
      409,
    );
    await connect(id, "second-key");
    const stored = JSON.parse(
      await readFile(core.home.credentials, "utf8"),
    ) as { credentials: Record<string, { key: string }> };
    assert.equal(stored.credentials[FAKE_PROVIDER]?.key, "first-key");
    assert.equal(stored.credentials[id]?.key, "second-key");

    await call("PUT", "/api/model", { provider: id, modelId: FAKE_MODEL });
    const { body: chat } = await call<ConversationInfo>(
      "POST",
      "/api/conversations",
      { message: { clientId: randomUUID(), text: "hello" } },
    );
    assert.equal(chat.model.provider, id);
    await until(
      async () =>
        (await allItems(core.url, cookie, 10, chat.id)).find((item) =>
          assistantText(item).startsWith("Fake answer to: hello"),
        ),
      15_000,
      "the answer",
    );

    assert.equal((await call("DELETE", `/api/providers/${id}`)).status, 200);
    const left = JSON.parse(
      await readFile(core.home.credentials, "utf8"),
    ) as typeof stored;
    assert.deepEqual(Object.keys(left.credentials), [FAKE_PROVIDER]);
  } finally {
    await core.close();
    await rm(home, { recursive: true, force: true });
  }
});

test("an account asks under its provider's id and answers under its own", async () => {
  const fake = createFakeProvider();
  let seen: unknown[] = [];
  const account = accountOf(
    {
      ...fake,
      streamSimple: (model, context, options) => {
        seen = [
          model.provider,
          ...context.messages.flatMap((message) =>
            message.role === "assistant" ? [message.provider] : [],
          ),
        ];
        return fake.streamSimple(model, context, options);
      },
    },
    "fake~2",
    "Work",
  );
  const [chat] = account.getModels();
  assert.ok(chat);
  assert.equal(chat.provider, "fake~2");
  assert.equal(account.getModels()[0], chat);
  const ask = (messages: unknown[]) =>
    account.streamSimple(chat, { messages } as never).result();
  const hello = { role: "user", content: "hi", timestamp: 1 };
  const first = await ask([hello]);
  assert.equal(first.provider, "fake~2");
  assert.equal((await ask([hello, first, hello])).provider, "fake~2");
  assert.deepEqual(seen, ["fake", "fake"]);
});

const model = (id: string, more: object = {}) =>
  ({
    id,
    name: id,
    api: "openai-responses",
    provider: "p",
    baseUrl: "https://p.example/v1",
    reasoning: true,
    input: ["text", "image"],
    cost: { input: 2, output: 8, cacheRead: 0, cacheWrite: 0 },
    contextWindow: 400_000,
    maxTokens: 100_000,
    ...more,
  }) as AnyModel;

test("a listed model is new when it is a newer version of a known one, or is described in full", () => {
  const catalog = [model("gpt-6-sol"), model("gpt-6.2-sol", { maxTokens: 9 })];
  const found = newModels(
    catalog,
    readList({
      data: [
        { id: "gpt-6.2-sol" },
        { id: "gpt-6.4-sol" },
        { id: "gpt-5-sol" },
        { id: "gpt-6.4-sol-2027-01-02" },
        { id: "text-embedding-9" },
        {
          id: "maker/chat",
          name: "Maker: Chat",
          context_length: 1000,
          architecture: { input_modalities: ["text"] },
          supported_parameters: ["tools"],
          pricing: { prompt: "0.000001", completion: "0.000002" },
        },
        {
          id: "maker/no-tools",
          context_length: 1000,
          architecture: { input_modalities: ["text"] },
          supported_parameters: [],
        },
      ],
    }),
  );
  assert.deepEqual(
    found.map((item) => item.id),
    ["gpt-6.4-sol", "maker/chat"],
  );
  // The newer version works as the newest known one does.
  assert.equal(found[0]?.maxTokens, 9);
  assert.equal(found[0]?.reasoning, true);
  assert.deepEqual(
    [found[1]?.name, found[1]?.contextWindow, found[1]?.reasoning],
    ["Maker: Chat", 1000, false],
  );
  assert.deepEqual(found[1]?.input, ["text"]);
  assert.equal(found[1]?.cost.input, 1);
});

test("Google's and Anthropic's lists are read too", () => {
  assert.deepEqual(
    readList({
      models: [
        {
          name: "models/gemini-9-pro",
          displayName: "Gemini 9 Pro",
          inputTokenLimit: 5000,
        },
      ],
    }),
    [{ id: "gemini-9-pro", name: "Gemini 9 Pro", contextWindow: 5000 }],
  );
  assert.deepEqual(
    readList({ data: [{ id: "claude-x-9", display_name: "Claude X 9" }] }),
    [{ id: "claude-x-9", name: "Claude X 9" }],
  );
});

test("a provider with a list for its accounts is read again with a sign-in", async () => {
  const home = await mkdtemp(join(tmpdir(), "ws-reread-"));
  await mkdir(join(home, "core"));
  await writeFile(
    join(home, "core", "credentials.json"),
    JSON.stringify({
      version: 1,
      credentials: {
        gate: {
          type: "oauth",
          access: "a",
          refresh: "r",
          expires: Date.now() + 3_600_000,
        },
      },
    }),
  );
  const faux = fauxProvider({ provider: "gate", models: [{ id: "one" }] });
  const [one] = faux.provider.getModels();
  assert.ok(one);
  let listed: string[] | undefined = ["one"];
  const gate = createProvider({
    id: "gate",
    name: "Gate",
    auth: {
      oauth: {
        name: "Gate",
        isSubscription: true,
        login: () => Promise.reject(new Error("not here")),
        refresh: async (credential) => credential,
        toAuth: async ({ access }) => ({ apiKey: access }),
      },
    },
    models: [one],
    fetchModels: async () => {
      if (listed === undefined) throw new Error("down");
      return listed.map((id) => ({ ...one, id }));
    },
    api: faux.provider,
  });
  const core = await scriptedCore({ home, extraProviders: [gate] });
  try {
    const { body } = await core.request<ProviderState>("GET", "/api/providers");
    const rereads = (id: string) =>
      body.providers.find((item) => item.id === id)?.rereads;
    assert.equal(rereads("gate"), true);
    assert.equal(rereads("anthropic"), undefined);
    listed = ["one", "two"];
    const again = () => core.request("POST", "/api/providers/gate/refresh");
    assert.deepEqual((await again()).body, { added: 1 });
    assert.deepEqual((await again()).body, { added: 0 });
    listed = undefined;
    assert.equal((await again()).status, 502);
  } finally {
    await core.close();
    await rm(home, { recursive: true, force: true });
  }
});
