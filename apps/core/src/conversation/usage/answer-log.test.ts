// What happened is written down as answers end, a failure stops needing the owner once seen, and both outlive a restart.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  ActivityEvent,
  ConversationInfo,
  Item,
  Workspace,
} from "@workstation/protocol";
import { onTestFinished, test } from "vitest";
import { silentLogger } from "../../base/logging/logger.ts";
import { type RunningCore, startCore } from "../../core.ts";
import { client, signIn, until } from "../../testing/helpers.ts";
import { answersIn, oneLine } from "./ended-answers.ts";

test("answers are written down, and a failure once seen stays seen until the next one", async () => {
  const base = await mkdtemp(join(tmpdir(), "ws-activity-"));
  let core: RunningCore | undefined;
  onTestFinished(async () => {
    await core?.close();
    await rm(base, { recursive: true, force: true });
  });
  let cookie = "";
  const open = async () => {
    await core?.close();
    core = await startCore({
      scripted: true,
      home: join(base, "data"),
      port: 0,
      stubTokensPerSecond: 0,
      log: silentLogger,
      picker: null,
      userHome: join(base, "home"),
    });
    cookie = await signIn(core.url, core.home.token);
  };
  await open();
  const call = client(() => ({ url: core?.url ?? "", cookie }));
  const { revision } = (
    await call<{ revision: number }>("GET", "/api/preferences")
  ).body;
  await call("PATCH", "/api/preferences", {
    revision,
    set: { "agent.retries": "0" },
  });
  const failure = async (id: number) =>
    (await call<Workspace>("GET", "/api/workspace")).body.conversations.find(
      (item) => item.id === id,
    )?.failure;
  const events = async () =>
    (await call<{ events: ActivityEvent[] }>("GET", "/api/activity")).body
      .events;
  const say = (id: number, text: string) =>
    call("POST", `/api/conversations/${id}/messages`, {
      clientId: randomUUID(),
      text,
    });

  const { id } = (
    await call<ConversationInfo>("POST", "/api/conversations", {
      title: "Try it",
      message: { clientId: randomUUID(), text: "hello" },
    })
  ).body;
  const answered = await until(async () =>
    (await events()).find((event) => event.conversationId === id),
  );
  assert.equal(answered.outcome, "answered");
  assert.equal(answered.title, "Try it");
  assert.ok((answered.tokens ?? 0) > 0);
  assert.ok(answered.text);
  // The lists have its words too, for the notification, and keep them when the next run fails.
  const lastAnswer = async () =>
    (await call<Workspace>("GET", "/api/workspace")).body.conversations.find(
      (item) => item.id === id,
    )?.lastAnswer;
  const told = await until(lastAnswer);
  assert.equal(told.text, answered.text);

  await say(id, "fail with an error");
  await until(async () => await failure(id));
  await until(async () => (await events())[0]?.outcome === "failed");
  assert.deepEqual(await lastAnswer(), told);
  // Naming other things leaves it; naming it, or nothing at all, marks it seen.
  await call("POST", "/api/inbox/read", { ids: [] });
  assert.ok(await failure(id));
  await call("POST", "/api/inbox/read", { failures: [id] });
  assert.equal(await failure(id), undefined);

  await open();
  assert.equal(await failure(id), undefined);
  assert.equal((await events())[0]?.kind, "started");
  assert.equal((await events())[1]?.outcome, "failed");

  await say(id, "fail with an error");
  await until(async () => await failure(id));
  await call("POST", "/api/inbox/read", {});
  assert.equal(await failure(id), undefined);
});

test("an answer's line has no Markdown and no code", () => {
  assert.equal(
    oneLine("## Done\n\n- **Two** files\n```ts\nx\n```\nend"),
    "Done - Two files end",
  );
  assert.equal(
    oneLine("Opened [PR 12](https://example.com/12) ![shot](a.png)"),
    "Opened PR 12 shot",
  );
});

test("one message's tool rounds and retries are one answer", () => {
  let id = 0;
  const said = (stopReason: string, from: number, text = ""): Item => ({
    kind: "assistant",
    id: ++id,
    stopReason,
    blocks: [
      { type: "text", text: { text, truncated: false, length: text.length } },
    ],
    workStartedAt: from,
    workFinishedAt: from + 5,
  });
  const asked = (): Item => ({
    kind: "user",
    id: ++id,
    text: { text: "go", truncated: false, length: 2 },
  });
  assert.deepEqual(
    answersIn([
      asked(),
      said("toolUse", 10, "Looking"),
      said("error", 20),
      said("stop", 30, "Done"),
      asked(),
      said("toolUse", 50, "Looking again"),
    ]),
    [
      { at: 35, ms: 25, outcome: "answered", text: "Done" },
      { at: 55, ms: 5, outcome: "stopped", text: "Looking again" },
    ],
  );
});
