import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  ConversationInfo,
  LoginState,
  ProviderState,
} from "@workstation/protocol";
import { afterAll, beforeAll, describe, test } from "vitest";
import { silentLogger } from "../../base/logging/logger.ts";
import { type RunningCore, startCore } from "../../core.ts";
import {
  createFakeProvider,
  FAKE_PROVIDER,
} from "../../testing/fake-provider.ts";
import {
  allItems,
  assistantText,
  signIn,
  until,
} from "../../testing/helpers.ts";

describe("The echo model", () => {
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
  const state = async () =>
    (await call("GET", "/api/providers")).body as ProviderState;

  beforeAll(async () => {
    home = await mkdtemp(join(tmpdir(), "workstation-echo-test-"));
    core = await startCore({
      home,
      port: 0,
      extraProviders: [createFakeProvider()],
      log: silentLogger,
    });
    cookie = await signIn(core.url, core.home.token);
  });

  afterAll(async () => {
    await core.close();
    await rm(home, { recursive: true, force: true });
  });

  test("is the default and prints back what was typed", async () => {
    const first = await state();
    assert.deepEqual(first.model, { provider: "echo", modelId: "echo-1" });
    assert.equal(first.providers[0]?.id, "echo");
    const created = (
      await call("POST", "/api/conversations", {
        message: { clientId: randomUUID(), text: "say it back" },
      })
    ).body as ConversationInfo;
    const answered = await until(
      async () =>
        (await allItems(core.url, cookie, 10, created.id)).find(
          (item) => assistantText(item) === "say it back",
        ),
      20_000,
      "the echo",
    );
    assert.ok(answered);
  });

  test("leaves the lists once a provider is connected, and returns after the last is disconnected", async () => {
    const start = (
      await call("POST", `/api/providers/${FAKE_PROVIDER}/login`, {
        method: "api_key",
      })
    ).body as LoginState;
    const prompt = await until(
      async () => {
        const login = (await state()).login;
        return login?.prompt === undefined ? undefined : login;
      },
      10_000,
      "the key prompt",
    );
    await call("POST", `/api/logins/${start.id}/answer`, {
      promptId: prompt?.prompt?.id,
      value: "key-1",
    });
    const connected = await until(
      async () => {
        const now = await state();
        return now.providers.find((p) => p.id === FAKE_PROVIDER)?.connected
          ? now
          : undefined;
      },
      10_000,
      "the connection",
    );
    assert.ok(!connected?.providers.some((p) => p.id === "echo"));
    const gone = await call(
      "DELETE",
      `/api/providers/${FAKE_PROVIDER}/credential`,
    );
    assert.equal(gone.status, 200);
    const after = await state();
    assert.equal(after.providers[0]?.id, "echo");
    assert.deepEqual(after.model, { provider: "echo", modelId: "echo-1" });
  });
});
