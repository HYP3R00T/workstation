import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import type {
  LoginState,
  ModelInfo,
  ProviderState,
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
  send,
  signIn,
  until,
} from "../testing/helpers.ts";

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
      await send(core.url, cookie, randomUUID(), "hello fake");
      const answered = await until(
        async () =>
          (await allItems(core.url, cookie)).find((item) =>
            assistantText(item).startsWith("Fake answer to: hello fake"),
          ),
        20_000,
        "the fake model's answer",
      );
      assert.ok(answered);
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

  test("a secret answer is never shown back, and disconnecting returns to the stub", async () => {
    await call("DELETE", `/api/providers/${FAKE_PROVIDER}/credential`);
    let state = await providers();
    assert.deepEqual(state.model, { provider: "stub", modelId: "stub-1" });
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
