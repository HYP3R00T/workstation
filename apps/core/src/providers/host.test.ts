import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import type {
  ConversationInfo,
  LoginState,
  ModelInfo,
  Preferences,
  ProviderState,
  Workspace,
} from "@workstation/protocol";
import { type RunningCore, startCore } from "../core.ts";
import { silentLogger } from "../logging/logger.ts";
import {
  createFakeProvider,
  FAKE_MODEL,
  FAKE_PROVIDER,
  FAKE_THINKER,
} from "../testing/fake-provider.ts";
import {
  allItems,
  assistantText,
  EventStream,
  signIn,
  until,
} from "../testing/helpers.ts";
import { FileCredentialStore } from "./credentials.ts";
import { ProviderHost } from "./host.ts";

describe("Model providers", () => {
  let home: string;
  let core: RunningCore;
  let cookie: string;
  const call = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(`${core.url}${path}`, {
      method,
      headers: {
        cookie,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return {
      status: response.status,
      body: (await response.json()) as unknown,
    };
  };
  const modelsOf = async (id: string) =>
    (
      (await call("GET", `/api/providers/${id}/models`)).body as {
        models: ModelInfo[];
      }
    ).models;
  const providers = async () =>
    (await call("GET", "/api/providers")).body as ProviderState;

  before(async () => {
    home = await mkdtemp(join(tmpdir(), "workstation-providers-test-"));
    core = await startCore({
      scripted: true,
      home,
      port: 0,
      stubTokensPerSecond: 0,
      stubToolLineDelayMs: 0,
      extraProviders: [createFakeProvider()],
      log: silentLogger,
    });
    cookie = await signIn(core.url, core.home.token);
  });

  after(async () => {
    await core.close();
    await rm(home, { recursive: true, force: true });
  });

  test("lists Pi's providers with their sign-in methods, the stub first", async () => {
    const state = await providers();
    assert.equal(state.providers[0]?.id, "stub");
    assert.deepEqual(state.model, { provider: "stub", modelId: "stub-1" });
    const openai = state.providers.find((p) => p.id === "openai");
    assert.ok(openai, "openai is listed");
    assert.deepEqual(
      openai.methods.map((m) => m.type),
      ["oauth", "api_key"],
    );
    assert.equal(openai.connected, undefined);
    assert.ok(state.providers.some((p) => p.id === "openai-codex"));
    assert.ok(state.providers.some((p) => p.id === "anthropic"));
    // Auth that comes only from other tools' files is left out.
    assert.ok(!state.providers.some((p) => p.id === "amazon-bedrock"));
    assert.ok(!state.providers.some((p) => p.id === "google-vertex"));
    const models = await modelsOf("openai");
    assert.ok(models.length > 0);
  });

  test("a release offers no sign-in with a Claude plan, and one from before is not used", async () => {
    const folder = await mkdtemp(join(tmpdir(), "ws-published-"));
    const credentialsPath = join(folder, "credentials.json");
    const open = async (published: boolean) => {
      const host = await ProviderHost.open({
        ...{ credentialsPath, published, log: silentLogger },
        deviceIdPath: join(folder, "device"),
        ownPath: join(folder, "own.json"),
        builtin: [createFakeProvider()],
      });
      const { providers } = await host.state();
      host.close();
      const claude = providers.find(({ id }) => id === "anthropic");
      return [claude?.methods.map(({ type }) => type), claude?.connected];
    };
    try {
      assert.deepEqual(await open(true), [["api_key"], undefined]);
      const kept = await FileCredentialStore.open(credentialsPath);
      await kept.modify("anthropic", async () => ({
        ...{ type: "oauth", access: "a", refresh: "r" },
        expires: Date.now() + 3_600_000,
      }));
      assert.deepEqual(await open(true), [["api_key"], undefined]);
      assert.deepEqual(await open(false), [["oauth", "api_key"], "oauth"]);
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });

  test("OpenAI's decision models take a key of their own beside ChatGPT", async () => {
    const own = (await providers()).providers.find(
      (p) => p.id === "openai-decisions",
    );
    assert.deepEqual(
      own?.methods.map((m) => m.type),
      ["api_key"],
    );
    assert.equal(own?.models, own?.decisionModels);
    const kinds = new Set(
      (await modelsOf("openai-decisions")).map((model) => model.kind),
    );
    assert.deepEqual([...kinds], ["decision"]);
  });

  test("ignores API keys in the environment", async () => {
    process.env.OPENAI_API_KEY = "sk-from-the-shell";
    try {
      const state = await providers();
      assert.equal(
        state.providers.find((p) => p.id === "openai")?.connected,
        undefined,
      );
      const choose = await call("PUT", "/api/model", {
        provider: "openai",
        modelId: (await modelsOf("openai"))[0]?.id,
      });
      assert.equal(choose.status, 409);
    } finally {
      delete process.env.OPENAI_API_KEY;
    }
  });

  test("signs in through the web: a link, a code, then connected and chosen", async () => {
    const events = await EventStream.open(core.url, cookie);
    try {
      const start = await call(
        "POST",
        `/api/providers/${FAKE_PROVIDER}/login`,
        {
          method: "oauth",
        },
      );
      assert.equal(start.status, 200);
      const login = start.body as LoginState;
      const asking = await events.next(
        "providers",
        (event) => event.state.login?.prompt !== undefined,
      );
      const asked = asking.state.login;
      assert.equal(asked?.id, login.id);
      assert.equal(asked?.authUrl?.url, "https://fake.invalid/authorize");
      assert.equal(asked?.prompt?.kind, "manual_code");
      const answer = await call("POST", `/api/logins/${login.id}/answer`, {
        promptId: asked?.prompt?.id,
        value: "code-123",
      });
      assert.equal(answer.status, 200);
      await events.next(
        "providers",
        (event) => event.state.login?.status === "done",
      );
      const state = await providers();
      assert.equal(
        state.providers.find((p) => p.id === FAKE_PROVIDER)?.connected,
        "oauth",
      );
      // The credential is in Core's owner-only file, and nowhere in what the web app gets.
      const file = await readFile(core.home.credentials, "utf8");
      assert.match(file, /access-code-123/);
      assert.equal((await stat(core.home.credentials)).mode & 0o777, 0o600);
      assert.doesNotMatch(JSON.stringify(state), /code-123/);
      assert.doesNotMatch(JSON.stringify(events.events), /code-123/);

      const choose = await call("PUT", "/api/model", {
        provider: FAKE_PROVIDER,
        modelId: FAKE_MODEL,
      });
      assert.equal(choose.status, 200);
      assert.deepEqual((choose.body as ProviderState).model, {
        provider: FAKE_PROVIDER,
        modelId: FAKE_MODEL,
      });
      // A new conversation starts with the chosen model, and the coordinator leaves the built-in one for it too.
      const created = (
        await call("POST", "/api/conversations", {
          message: { clientId: randomUUID(), text: "hello fake" },
        })
      ).body as ConversationInfo;
      assert.deepEqual(created.model, {
        provider: FAKE_PROVIDER,
        modelId: FAKE_MODEL,
      });
      const answered = await until(
        async () =>
          (await allItems(core.url, cookie, 10, created.id)).find((item) =>
            assistantText(item).startsWith("Fake answer to: hello fake"),
          ),
        20_000,
        "the fake model's answer",
      );
      assert.ok(answered);
      const coordinatorModel = await until(
        async () => {
          const workspace = (await call("GET", "/api/workspace"))
            .body as Workspace;
          const model = workspace.conversations.find(
            (item) => item.id === workspace.coordinator,
          )?.model.provider;
          return model === FAKE_PROVIDER ? model : undefined;
        },
        5_000,
        "the coordinator on the signed-in model",
      );
      assert.equal(coordinatorModel, FAKE_PROVIDER);
    } finally {
      await events.close();
    }
  });

  test("thinking levels follow the model, and a choice is kept with the conversation", async () => {
    let state = (
      await call("PUT", "/api/model", {
        provider: FAKE_PROVIDER,
        modelId: FAKE_MODEL,
      })
    ).body as ProviderState;
    assert.deepEqual(state.thinkingLevels, ["off"]);
    assert.equal(
      (await call("PUT", "/api/thinking", { level: "high" })).status,
      400,
    );
    state = (
      await call("PUT", "/api/model", {
        provider: FAKE_PROVIDER,
        modelId: FAKE_THINKER,
      })
    ).body as ProviderState;
    assert.ok(state.thinkingLevels.includes("high"));
    state = (await call("PUT", "/api/thinking", { level: "high" }))
      .body as ProviderState;
    assert.equal(state.thinkingLevel, "high");
    assert.equal((await providers()).thinkingLevel, "high");
    // Back to a model that does not think: the level becomes "off".
    state = (
      await call("PUT", "/api/model", {
        provider: FAKE_PROVIDER,
        modelId: FAKE_MODEL,
      })
    ).body as ProviderState;
    assert.equal(state.thinkingLevel, "off");
  });

  test("each conversation keeps its own model and thinking level", async () => {
    await call("PUT", "/api/model", {
      provider: FAKE_PROVIDER,
      modelId: FAKE_THINKER,
    });
    await call("PUT", "/api/thinking", { level: "low" });
    const make = async () =>
      ((await call("POST", "/api/conversations", {})).body as ConversationInfo)
        .id;
    const first = await make();
    const second = await make();
    const info = async (id: number) =>
      (
        (await call("GET", "/api/workspace")).body as Workspace
      ).conversations.find((item) => item.id === id) as ConversationInfo;
    assert.equal((await info(first)).thinkingLevel, "low");
    const changed = await call("PUT", `/api/conversations/${first}/thinking`, {
      level: "high",
    });
    assert.equal(changed.status, 200);
    assert.equal((await info(first)).thinkingLevel, "high");
    // Neither the other conversation nor the default for new ones moved.
    assert.equal((await info(second)).thinkingLevel, "low");
    assert.equal((await providers()).thinkingLevel, "low");
    // Changing the default leaves existing conversations alone.
    await call("PUT", "/api/thinking", { level: "medium" });
    assert.equal((await info(first)).thinkingLevel, "high");
    assert.equal((await info(second)).thinkingLevel, "low");
    // A conversation's model is its own too, and its level follows what the model supports.
    const model = await call("PUT", `/api/conversations/${second}/model`, {
      provider: FAKE_PROVIDER,
      modelId: FAKE_MODEL,
    });
    assert.equal(model.status, 200);
    assert.deepEqual((await info(second)).thinkingLevels, ["off"]);
    assert.equal((await info(second)).thinkingLevel, "off");
    assert.equal((await info(first)).model.modelId, FAKE_THINKER);
    assert.equal(
      (
        await call("PUT", `/api/conversations/${second}/thinking`, {
          level: "high",
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await call("PUT", `/api/conversations/${second}/model`, {
          provider: FAKE_PROVIDER,
          modelId: "no-such-model",
        })
      ).status,
      404,
    );
  });

  test("a secret answer is never shown back, and disconnecting returns to the stub", async () => {
    const loaded = (await call("GET", "/api/preferences")).body as Preferences;
    await call("PATCH", "/api/preferences", {
      revision: loaded.revision,
      set: {
        "models.enabled": [
          `${FAKE_PROVIDER}/${FAKE_MODEL}`,
          "other/kept",
          `${FAKE_PROVIDER}/${FAKE_THINKER}`,
        ],
      },
    });
    await call("DELETE", `/api/providers/${FAKE_PROVIDER}/credential`);
    // Its models leave the model picker, as does one of a provider never connected.
    const prefs = (await call("GET", "/api/preferences")).body as Preferences;
    assert.deepEqual(prefs.values["models.enabled"], []);
    let state = await providers();
    assert.deepEqual(state.model, { provider: "stub", modelId: "stub-1" });
    // Conversations that used it go back to the stub too.
    const after = (await call("GET", "/api/workspace")).body as Workspace;
    assert.ok(
      after.conversations.every((item) => item.model.provider === "stub"),
    );
    const login = (
      await call("POST", `/api/providers/${FAKE_PROVIDER}/login`, {
        method: "api_key",
      })
    ).body as LoginState;
    const prompt = await until(
      async () => (await providers()).login?.prompt,
      5_000,
      "the key question",
    );
    assert.equal(prompt.kind, "secret");
    await call("POST", `/api/logins/${login.id}/answer`, {
      promptId: prompt.id,
      value: "sk-secret-value",
    });
    state = await until(
      async () => {
        const next = await providers();
        return next.login?.status === "done" ? next : undefined;
      },
      5_000,
      "the sign-in to finish",
    );
    assert.equal(
      state.providers.find((p) => p.id === FAKE_PROVIDER)?.connected,
      "api_key",
    );
    assert.doesNotMatch(JSON.stringify(state), /sk-secret-value/);
    await call("DELETE", `/api/providers/${FAKE_PROVIDER}/credential`);
    assert.doesNotMatch(
      await readFile(core.home.credentials, "utf8"),
      /sk-secret-value/,
    );
  });

  test("a sign-in can be cancelled, and then takes no answer", async () => {
    const login = (
      await call("POST", `/api/providers/${FAKE_PROVIDER}/login`, {
        method: "oauth",
      })
    ).body as LoginState;
    const prompt = await until(
      async () => (await providers()).login?.prompt,
      5_000,
      "the code question",
    );
    assert.equal(
      (await call("POST", `/api/logins/${login.id}/cancel`)).status,
      200,
    );
    assert.equal((await providers()).login?.status, "cancelled");
    const late = await call("POST", `/api/logins/${login.id}/answer`, {
      promptId: prompt.id,
      value: "too-late",
    });
    assert.equal(late.status, 409);
    assert.equal((await call("DELETE", `/api/logins/${login.id}`)).status, 200);
    assert.equal((await providers()).login, undefined);
    assert.equal(
      (await providers()).providers.find((p) => p.id === FAKE_PROVIDER)
        ?.connected,
      undefined,
    );
  });
});
