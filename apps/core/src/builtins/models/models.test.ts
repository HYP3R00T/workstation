// The image and decision tools against a fake account: offered only once it is connected, a picture saved to a file and
// served to the chat, answers with their odds, and what each costs counted.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  ConversationInfo,
  ConversationSetup,
  ExtraModels,
  Item,
  Preferences,
  ProviderState,
} from "@workstation/protocol";
import { afterAll, beforeAll, describe, test } from "vitest";
import { type RunningCore, startCore } from "../../core.ts";
import { silentLogger } from "../../logging/logger.ts";
import { automatic } from "../../providers/extra-models.ts";
import {
  createFakeExtras,
  FAKE_EXTRAS,
} from "../../testing/fake-extra-models.ts";
import {
  createFakeProvider,
  FAKE_MODEL,
  FAKE_PROVIDER,
} from "../../testing/fake-provider.ts";
import { allItems, signIn, until } from "../../testing/helpers.ts";
import { answerLine, picturePath, toQuestion } from "./tool.ts";

test("a picture is saved with the ending its format has, numbered from the second", () => {
  assert.equal(picturePath("outputs/a.png", "png", 0), "outputs/a.png");
  assert.equal(picturePath("outputs/a.png", "jpg", 0), "outputs/a.jpg");
  assert.equal(picturePath("a.JPEG", "jpg", 0), "a.JPEG");
  assert.equal(picturePath("outputs/a.b", "webp", 1), "outputs/a.b-2.webp");
});

test("automatic takes a family's newest and leaves batch and free models for last", () => {
  assert.equal(
    automatic("image", [
      "openrouter/google/gemini-3.1-flash-image",
      "openrouter/google/gemini-nano-banana-2.1",
      "openrouter/google/gemini-nano-banana-2.1:batch",
      "openrouter/google/gemini-nano-banana-3",
    ]),
    "openrouter/google/gemini-nano-banana-3",
  );
  assert.equal(automatic("decision", ["x/a:free", "x/b"]), "x/b");
  assert.equal(automatic("decision", ["x/a:free"]), "x/a:free");
  assert.equal(automatic("image", []), undefined);
});

test("questions become what a decision model takes, or say what is wrong", () => {
  assert.deepEqual(toQuestion({ id: "q", kind: "yes-no", ask: "Is it?" }), {
    type: "bool",
    instructions: "Is it?",
    criteria: { true: "Yes, this is true.", false: "No, this is not true." },
  });
  const low = { name: "low", meaning: "can wait" };
  assert.equal(
    toQuestion({ id: "q", kind: "choice", ask: "?", options: [low] }),
    "q: give at least two options.",
  );
  assert.equal(
    toQuestion({ id: "q", kind: "choice", ask: "?", options: [low, low] }),
    "q: two options have the same name.",
  );
  assert.equal(
    answerLine("q", { type: "bool", answer: true, probability: 0.8 }),
    "q: yes (80% yes)",
  );
});

describe("the image and decision tools", () => {
  let home: string;
  let core: RunningCore;
  let cookie: string;
  const calls: unknown[] = [];
  const call = async <T>(method: string, path: string, body?: unknown) => {
    const response = await fetch(`${core.url}${path}`, {
      method,
      headers: {
        cookie,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    assert.ok(response.ok, `${method} ${path}: ${response.status}`);
    return (await response.json().catch(() => undefined)) as T;
  };
  const say = (id: number, text: string) =>
    call("POST", `/api/conversations/${id}/messages`, {
      clientId: randomUUID(),
      text,
    });
  type Result = Extract<Item, { kind: "toolResult" }>;
  const results = async (id: number) =>
    (await allItems(core.url, cookie, 100, id)).filter(
      (item): item is Result => item.kind === "toolResult",
    );
  const run = async (id: number, tool: string, args: unknown) => {
    const before = (await results(id)).length;
    await say(id, `call the tool ${tool} ${JSON.stringify(args)}`);
    return until(
      async () => (await results(id))[before],
      30_000,
      `${tool}'s result`,
    );
  };
  const start = () => call<ConversationInfo>("POST", "/api/conversations", {});
  const toolState = async (id: number, name: string) =>
    (
      await call<ConversationSetup>("GET", `/api/conversations/${id}/setup`)
    ).groups
      .flatMap((group) => group.tools)
      .find((tool) => tool.name === name);

  const connect = async (provider: string) => {
    const { login } = await call<{ login?: unknown } & { id: string }>(
      "POST",
      `/api/providers/${provider}/login`,
      { method: "api_key" },
    ).then(async (started) => ({
      login: await until(
        async () => {
          const state = await call<ProviderState>("GET", "/api/providers");
          return state.login?.prompt === undefined ? undefined : state.login;
        },
        5_000,
        `the key question of ${started.id}`,
      ),
    }));
    await call("POST", `/api/logins/${login.id}/answer`, {
      promptId: login.prompt?.id,
      value: "a-test-key",
    });
  };

  beforeAll(async () => {
    home = await mkdtemp(join(tmpdir(), "workstation-extra-models-test-"));
    core = await startCore({
      scripted: true,
      home,
      port: 0,
      stubTokensPerSecond: 0,
      stubToolLineDelayMs: 0,
      extraProviders: [createFakeExtras(calls), createFakeProvider()],
      log: silentLogger,
    });
    cookie = await signIn(core.url, core.home.token);
  });
  afterAll(async () => {
    await core.close();
    await rm(home, { recursive: true, force: true });
  });

  test("without a decision model, the background model decides, without odds", async () => {
    const { revision } = await call<Preferences>("GET", "/api/preferences");
    await call("PATCH", "/api/preferences", {
      revision,
      set: { "models.background": "stub/stub-1" },
    });
    const { id } = await start();
    assert.equal((await toolState(id, "decide"))?.unavailable, undefined);
    const questions = [
      {
        id: "kind",
        kind: "choice",
        ask: "What is it?",
        options: [
          { name: "bug", meaning: "something broke" },
          { name: "wish", meaning: "something new" },
        ],
      },
      { id: "done", kind: "yes-no", ask: "Is it finished?" },
    ];
    // The stub model answers what the text tells it to.
    const answered = await run(id, "decide", {
      about: 'reply with: {"kind": "bug", "done": "no"}',
      questions,
    });
    assert.equal(
      answered.output.text,
      "kind: bug\ndone: no\nAnswered by stub/stub-1, the background model, which gives no odds.",
    );
    const odd = await run(id, "decide", {
      about: 'reply with: {"kind": "neither", "done": "no"}',
      questions,
    });
    assert.equal(odd.isError, true);
    assert.match(odd.output.text, /not answer in the shape/);
    const back = await call<Preferences>("GET", "/api/preferences");
    await call("PATCH", "/api/preferences", {
      revision: back.revision,
      set: { "models.background": null },
    });
  });

  test("neither is offered until an account has such models", async () => {
    const { id } = await start();
    assert.match(
      (await toolState(id, "decide"))?.unavailable ?? "",
      /connect one/,
    );
    const none = await call<ExtraModels>("GET", "/api/extra-models/image");
    assert.deepEqual(none.models, []);
    assert.match(none.missing ?? "", /OpenRouter/);
  });

  test("connecting an account offers them and picks a model", async () => {
    await connect(FAKE_EXTRAS);
    const found = await until(
      async () => {
        const list = await call<ExtraModels>(
          "GET",
          "/api/extra-models/decision",
        );
        return list.models.length > 0 ? list : undefined;
      },
      5_000,
      "the decision models",
    );
    assert.equal(found.using, `${FAKE_EXTRAS}/decider`);
    const { id } = await start();
    assert.equal((await toolState(id, "decide"))?.unavailable, undefined);
    // A key for pictures alone brings no chat model, so the scripted one goes on answering.
    await call("PUT", "/api/model", { provider: "stub", modelId: "stub-1" });
  });

  test("a picture is saved, shown in the chat and counted", async () => {
    const { id } = await start();
    const drawn = await run(id, "generate_image", {
      path: "outputs/dot.png",
      prompt: "a red dot",
      size: "1K",
    });
    assert.equal(drawn.isError, false, drawn.output.text);
    assert.equal(drawn.images, 1);
    assert.match(
      drawn.output.text,
      /Saved outputs\/dot\.png, drawn by Painter/,
    );
    const served = await fetch(
      `${core.url}/api/conversations/${id}/messages/${drawn.id}/images/0`,
      { headers: { cookie } },
    );
    assert.equal(served.status, 200);
    const workspace = await call<{ conversations: ConversationInfo[] }>(
      "GET",
      "/api/workspace",
    );
    const folder = workspace.conversations.find((c) => c.id === id)?.folder;
    assert.ok(folder);
    const file = await readFile(join(folder, "outputs/dot.png"));
    assert.equal(file.subarray(1, 4).toString(), "PNG");

    // The saved picture as a reference, and a failure: both reach the model, and the error says why.
    await run(id, "generate_image", {
      path: "outputs/two.png",
      prompt: "bluer",
      from: ["outputs/dot.png"],
    });
    const last = calls.at(-1) as { asked: { input: { type: string }[] } };
    assert.deepEqual(
      last.asked.input.map((block) => block.type),
      ["text", "image"],
    );
    const failed = await run(id, "generate_image", {
      path: "outputs/three.png",
      prompt: "fail",
    });
    assert.equal(failed.isError, true);
    assert.match(failed.output.text, /drew nothing: no paint left/);
  });

  test("decide answers each question with its odds", async () => {
    const { id } = await start();
    const answered = await run(id, "decide", {
      about: "The build is red.",
      questions: [
        {
          id: "kind",
          kind: "choice",
          ask: "What is it?",
          options: [
            { name: "bug", meaning: "something broke" },
            { name: "wish", meaning: "something new" },
          ],
        },
        { id: "done", kind: "yes-no", ask: "Is it finished?" },
      ],
    });
    assert.equal(
      answered.output.text,
      "kind: bug (90%; wish 10%)\ndone: no (20% yes)\nAnswered by fake-extras/decider.",
    );
  });

  test("a call can name another model, and list_models says which there are", async () => {
    const { id } = await start();
    const listed = await run(id, "list_models", { kind: "decision" });
    assert.match(listed.output.text, /fake-extras\/decider: the usual one/);
    assert.match(listed.output.text, /fake-extras\/decider:free: /);
    const ask = {
      about: "x",
      questions: [{ id: "ok", kind: "yes-no", ask: "Is it?" }],
    };
    const named = await run(id, "decide", { ...ask, model: "decider:free" });
    assert.match(named.output.text, /^ok: no \(20% yes\)\nAnswered by .*:free/);
    const unknown = await run(id, "decide", { ...ask, model: "oracle" });
    assert.equal(unknown.isError, true);
    assert.match(unknown.output.text, /called oracle: list_models/);
    const picture = await run(id, "decide", { ...ask, images: ["a.png"] });
    assert.match(picture.output.text, /reads only text/);
  });

  test("a worker runs on the model its task names", async () => {
    await connect(FAKE_PROVIDER);
    await until(
      async () => {
        const state = await call<ProviderState>("GET", "/api/providers");
        return state.providers.find((item) => item.id === FAKE_PROVIDER)
          ?.connected;
      },
      5_000,
      "the fake account",
    );
    await call("PUT", "/api/model", { provider: "stub", modelId: "stub-1" });
    const { id } = await start();
    await call("PUT", `/api/conversations/${id}/tools`, {
      tools: { agent: true },
    });
    const done = await run(id, "agent", { task: "Sum up.", model: FAKE_MODEL });
    assert.match(done.output.text, /^Fake answer to: /);
    const unknown = await run(id, "agent", { task: "Sum.", model: "oracle" });
    assert.equal(unknown.isError, true);
    assert.match(unknown.output.text, /No chat model here is called oracle/);
  });

  test("a picked model that is gone is named, not replaced", async () => {
    const { revision } = await call<Preferences>("GET", "/api/preferences");
    await call("PATCH", "/api/preferences", {
      revision,
      set: { "tools.imageModel": "gone/model" },
    });
    const list = await call<ExtraModels>("GET", "/api/extra-models/image");
    assert.equal(list.using, undefined);
    assert.match(list.missing ?? "", /gone\/model is not available/);
  });
});
