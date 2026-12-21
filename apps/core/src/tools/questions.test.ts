// The owner's questions as one shared decision: a worker's open question reaches the owner through its coordinator,
// linked to that worker's wait, without pausing the coordinator; it can be saved for later and reopened without
// anything reaching the work, survives a restart, is not settled by unrelated chat, and its answer resumes the worker
// once. A conversation of its own keeps the
// old behaviour, where a message typed instead of an answer sets the question aside.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import type {
  ConversationInfo,
  Item,
  Project,
  QuestionInfo,
  Workspace,
} from "@workstation/protocol";
import { type RunningCore, startCore } from "../core.ts";
import { silentLogger } from "../logging/logger.ts";
import { allItems, signIn, until } from "../testing/helpers.ts";
import { decisionText } from "./ask.ts";

describe("shared questions", () => {
  let base: string;
  let core: RunningCore;
  let cookie: string;
  let project: Project;
  let coordinator: ConversationInfo;

  const start = async () => {
    core = await startCore({
      scripted: true,
      home: join(base, "data"),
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
  const workspace = async () =>
    (await request<Workspace>("GET", "/api/workspace")).body;
  const question = async (
    check: (item: QuestionInfo) => boolean,
    what = "a question",
  ) =>
    until(async () => (await workspace()).questions?.find(check), 30_000, what);
  const sendTo = (id: number, text: string) =>
    request("POST", `/api/conversations/${id}/messages`, {
      clientId: randomUUID(),
      text,
    });
  const answer = (id: number, callId: string, value: string | boolean) =>
    request<{ error?: string }>("POST", `/api/conversations/${id}/answer`, {
      callId,
      answer: { outcome: "answered", value },
    });
  const save = (item: QuestionInfo, saved: boolean) =>
    request(
      "POST",
      `/api/conversations/${item.conversationId}/asks/${encodeURIComponent(item.callId)}/save`,
      { saved },
    );
  const ownerMessages = (items: Item[]) =>
    items.filter(
      (item) =>
        item.kind === "user" &&
        (item.from === undefined || item.from.trust === "owner"),
    );

  before(async () => {
    base = await mkdtemp(join(tmpdir(), "ws-questions-"));
    await mkdir(join(base, "demo"));
    await start();
    project = (
      await request<Project>("POST", "/api/projects", {
        name: "Demo",
        folders: [join(base, "demo")],
      })
    ).body;
    coordinator = (
      await request<ConversationInfo>(
        "POST",
        `/api/projects/${project.id}/coordinator`,
        {},
      )
    ).body;
  });
  after(async () => {
    await core.close();
    await rm(base, { recursive: true, force: true });
  });

  test("a worker's question is saved, survives a restart and unrelated chat, then resumes the worker once", async () => {
    await sendTo(coordinator.id, "in the background report a question");
    const asked = await question(
      (item) => item.title === "Pick a colour" && item.state === "pending",
      "the worker's question",
    );
    // One decision, linked to the worker that waits on it, in the project.
    assert.equal(asked.conversationId, coordinator.id);
    assert.equal(asked.projectId, project.id);
    assert.equal(asked.origin.kind, "worker");
    assert.ok(asked.worker !== undefined);
    const workerId = asked.worker.conversationId;
    assert.equal(asked.question.link?.conversationId, workerId);
    // Core holds it: the coordinator's call returned at once.
    assert.equal(asked.detached, true);
    const workerBefore = await allItems(core.url, cookie, 100, workerId);

    // Answer later: saved, and nothing reaches the waiting work.
    assert.equal((await save(asked, true)).status, 200);
    const saved = await question((item) => item.key === asked.key);
    assert.equal(saved.state, "saved");
    await until(async () => {
      const listed = (await workspace()).conversations.find(
        (item) => item.id === coordinator.id,
      );
      return listed?.busy === false ? listed : undefined;
    }, 30_000);
    const listed = (await workspace()).conversations.find(
      (item) => item.id === coordinator.id,
    );
    assert.notEqual(listed?.waiting, true, "the coordinator is not paused");

    // Unrelated chat in the project neither answers nor replaces the decision, and the coordinator answers it now.
    const lunchMark =
      (await allItems(core.url, cookie, 100, coordinator.id)).at(-1)?.id ?? 0;
    await sendTo(coordinator.id, "short unrelated question about lunch");
    await until(
      async () =>
        (await allItems(core.url, cookie, 100, coordinator.id)).find(
          (item) => item.kind === "assistant" && item.id > lunchMark + 1,
        ),
      30_000,
      "the coordinator's reply while the question is saved",
    );
    assert.equal(
      (await question((item) => item.key === asked.key)).state,
      "saved",
    );

    // A second card for the same waiting worker is refused: one answer must not resume it twice.
    await sendTo(
      coordinator.id,
      `call the tool ask_human ${JSON.stringify({ title: "Second colour", kind: "confirm", agent: asked.worker.anchor })}`,
    );
    const refused = await until(
      async () =>
        (await allItems(core.url, cookie, 100, coordinator.id)).findLast(
          (item) =>
            item.kind === "toolResult" &&
            item.name === "ask_human" &&
            item.isError,
        ),
      30_000,
      "the refused second question",
    );
    assert.ok(refused.kind === "toolResult");
    assert.match(refused.output.text, /already has a question waiting/);
    assert.equal(
      (await workspace()).questions?.filter(
        (item) => item.worker?.anchor === asked.worker?.anchor,
      ).length,
      1,
    );

    // A restart keeps it saved and waiting.
    await core.close();
    await start();
    const afterRestart = await question(
      (item) => item.key === asked.key,
      "the question after a restart",
    );
    assert.equal(afterRestart.state, "saved");
    assert.equal(
      (await allItems(core.url, cookie, 100, workerId)).length,
      workerBefore.length,
      "the worker got nothing while the question was saved",
    );

    // Reopen brings it back without answering it.
    assert.equal((await save(afterRestart, false)).status, 200);
    assert.equal(
      (await question((item) => item.key === asked.key)).state,
      "pending",
    );

    const ownerBefore = ownerMessages(
      await allItems(core.url, cookie, 100, coordinator.id),
    ).length;
    const taken = await answer(coordinator.id, asked.callId, "red");
    assert.equal(taken.status, 200, taken.body.error);
    const resolved = await question(
      (item) => item.key === asked.key && item.state === "resolved",
    );
    assert.equal(resolved.resolution?.outcome, "answered");
    assert.equal(resolved.resolution?.label, "Red");

    // The worker resumes with the decision, from its coordinator, and builds the chosen variant.
    const built = await until(
      async () =>
        (await allItems(core.url, cookie, 100, workerId)).find(
          (item) =>
            item.kind === "assistant" &&
            item.blocks.some(
              (block) =>
                block.type === "text" &&
                block.text.text.includes("Built the red variant"),
            ),
        ),
      30_000,
      "the worker's result",
    );
    assert.ok(built);
    const worker = await allItems(core.url, cookie, 100, workerId);
    const decision = worker.find(
      (item) =>
        item.kind === "user" &&
        item.text.text.startsWith(
          "The owner answered the question you reported",
        ),
    );
    assert.ok(decision?.kind === "user");
    assert.equal(decision.from?.trust, "peer");
    assert.equal(decision.from?.source.conversationId, coordinator.id);
    // The coordinator gets a passive note of the decision.
    const note = (await allItems(core.url, cookie, 100, coordinator.id)).find(
      (item) =>
        item.kind === "note" &&
        item.entryKind === "workstation.question-answer",
    );
    assert.ok(note?.kind === "note");
    assert.match(note.text, /Pick a colour.*Red/);

    // A second answer, from a stale card, is refused and wakes nothing.
    const again = await answer(coordinator.id, asked.callId, "blue");
    assert.equal(again.status, 409);
    await new Promise((resolve) => setTimeout(resolve, 500));
    const decisions = (await allItems(core.url, cookie, 100, workerId)).filter(
      (item) =>
        item.kind === "user" &&
        item.text.text.startsWith(
          "The owner answered the question you reported",
        ),
    );
    assert.equal(decisions.length, 1);
    // The owner messages are the ones the owner sent: the card's answer wrote none.
    const owner = await until(async () => {
      const found = ownerMessages(
        await allItems(core.url, cookie, 100, coordinator.id),
      );
      return found.length >= 3 ? found : undefined;
    });
    assert.deepEqual(
      owner.map((item) => (item.kind === "user" ? item.text.text : "")),
      [
        "in the background report a question",
        "short unrelated question about lunch",
        `call the tool ask_human ${JSON.stringify({ title: "Second colour", kind: "confirm", agent: asked.worker.anchor })}`,
      ],
    );
    assert.equal(ownerBefore, 3);
  });

  test("Athena saves a question when the owner answers later, answers it when they say so, and routes a worker reference to its coordinator", async () => {
    const athena = (await workspace()).coordinator;
    const toolResult = async (id: number, name: string, after: number) =>
      until(
        async () =>
          (await allItems(core.url, cookie, 100, id)).find(
            (item) =>
              item.kind === "toolResult" &&
              item.name === name &&
              item.id > after,
          ),
        30_000,
        `${name} result`,
      );
    const newest = async (id: number) =>
      (await allItems(core.url, cookie, 100, id)).at(-1)?.id ?? 0;
    await sendTo(coordinator.id, "in the background report a question");
    const asked = await question(
      (item) => item.title === "Pick a colour" && item.state === "pending",
    );
    const workerId = asked.worker?.conversationId;
    assert.ok(workerId !== undefined);

    let mark = await newest(athena);
    await sendTo(
      athena,
      `admin admin_questions ${JSON.stringify({ action: "save", key: asked.key })}`,
    );
    const saved = await toolResult(athena, "admin_questions", mark);
    assert.ok(saved.kind === "toolResult" && saved.isError !== true);
    assert.equal(
      (await question((item) => item.key === asked.key)).state,
      "saved",
    );

    mark = await newest(athena);
    await sendTo(
      athena,
      `admin admin_questions ${JSON.stringify({ action: "answer", key: asked.key, value: "Blue" })}`,
    );
    const answered = await toolResult(athena, "admin_questions", mark);
    assert.ok(answered.kind === "toolResult");
    assert.equal(answered.isError, false, answered.output.text);
    const resolved = await question(
      (item) => item.key === asked.key && item.state === "resolved",
    );
    assert.equal(resolved.resolution?.label, "Blue");
    await until(
      async () =>
        (await allItems(core.url, cookie, 100, workerId)).some(
          (item) =>
            item.kind === "assistant" &&
            item.blocks.some(
              (block) =>
                block.type === "text" &&
                block.text.text.includes("Built the blue variant"),
            ),
        ),
      30_000,
      "the worker's blue result",
    );

    // Work about a worker's conversation goes to its project's coordinator, with the worker as context.
    await until(async () => {
      const found = (await workspace()).conversations.find(
        (item) => item.id === coordinator.id,
      );
      return found?.busy === false;
    });
    mark = await newest(coordinator.id);
    await sendTo(
      athena,
      `admin admin_delegate ${JSON.stringify({ conversationId: String(workerId), prompt: "short follow up on the colour" })}`,
    );
    const handed = await until(
      async () =>
        (await allItems(core.url, cookie, 100, coordinator.id)).find(
          (item) =>
            item.kind === "user" &&
            item.id > mark &&
            item.text.text.startsWith("short follow up on the colour"),
        ),
      30_000,
      "the handoff in the coordinator",
    );
    assert.ok(handed.kind === "user");
    assert.match(
      handed.text.text,
      new RegExp(`\\[conversation:${workerId}\\]`),
    );
    assert.equal(handed.from?.wake, "delegation");
    assert.equal(handed.from?.source.conversationId, athena);
    assert.ok(handed.from?.handoff !== undefined);
  });

  test("Athena's handoff runs in the coordinator while a worker's question waits, and a stopped worker's question expires", async () => {
    const athena = (await workspace()).coordinator;
    await sendTo(coordinator.id, "in the background report a question");
    const asked = await question(
      (item) =>
        item.title === "Pick a colour" &&
        item.state === "pending" &&
        item.conversationId === coordinator.id,
      "the worker's question",
    );
    assert.equal((await save(asked, true)).status, 200);
    await until(async () => {
      const found = (await workspace()).conversations.find(
        (item) => item.id === coordinator.id,
      );
      return found?.busy === false;
    }, 30_000);

    // New work from Athena starts a run in the coordinator, instead of queueing behind the saved question.
    const task = "short new task while a question waits";
    await sendTo(
      athena,
      `admin admin_delegate ${JSON.stringify({ project: project.id, prompt: task })}`,
    );
    const handed = await until(
      async () =>
        (await allItems(core.url, cookie, 100, coordinator.id)).find(
          (item) => item.kind === "user" && item.text.text.startsWith(task),
        ),
      30_000,
      "the handoff in the coordinator",
    );
    await until(
      async () =>
        (await allItems(core.url, cookie, 100, coordinator.id)).find(
          (item) => item.kind === "assistant" && item.id > handed.id,
        ),
      30_000,
      "the coordinator's run on the handoff",
    );
    assert.equal(
      (await question((item) => item.key === asked.key)).state,
      "saved",
    );

    // Stopping the worker leaves nothing to answer: the question says so, and a late answer is refused.
    const anchor = asked.worker?.anchor;
    assert.ok(anchor !== undefined);
    assert.equal(
      (await request("POST", `/api/tasks/${anchor}/stop`, {})).status,
      200,
    );
    const expired = await question(
      (item) => item.key === asked.key && item.state === "resolved",
      "the stopped worker's question",
    );
    assert.equal(expired.resolution?.outcome, "expired");
    assert.equal(
      (await answer(coordinator.id, asked.callId, "red")).status,
      409,
    );
  });

  test("a hold or a refusal reaches the worker as no approval", () => {
    const question = {
      title: "Deploy the build",
      kind: "single" as const,
      options: [
        { id: "go", label: "Deploy", effect: "approve" as const },
        { id: "wait", label: "Hold until I approve", effect: "hold" as const },
        { id: "no", label: "Do not deploy", effect: "decline" as const },
      ],
      revision: "abc123",
    };
    const hold = decisionText(question, { outcome: "answered", value: "wait" });
    assert.match(hold, /^Deploy the build: Hold until I approve\n/);
    assert.match(hold, /not an approval: do not run the protected action/);
    assert.match(
      decisionText(question, { outcome: "answered", value: "no" }),
      /refuses the action: do not do it/,
    );
    assert.match(
      decisionText(question, { outcome: "declined" }),
      /refuses the action/,
    );
    assert.match(
      decisionText(question, { outcome: "answered", value: "go" }),
      /covers revision abc123 only/,
    );
    assert.match(
      decisionText(
        { title: "Go on?", kind: "confirm" },
        { outcome: "answered", value: false, note: "not today" },
      ),
      /^Go on\?: No \(note: not today\)\nThe answer is no/,
    );
  });

  test("a question cannot be linked to an agent that is not waiting on one", async () => {
    await sendTo(
      coordinator.id,
      `call the tool ask_human ${JSON.stringify({ title: "Unlinked", kind: "confirm", agent: 999999 })}`,
    );
    const result = await until(
      async () =>
        (await allItems(core.url, cookie, 100, coordinator.id)).findLast(
          (item) => item.kind === "toolResult" && item.name === "ask_human",
        ),
      30_000,
      "the refused link",
    );
    assert.ok(result?.kind === "toolResult");
    assert.equal(result.isError, true);
    assert.match(result.output.text, /No running background agent 999999/);
  });

  test("in a conversation of its own, a typed message still sets the question aside", async () => {
    const own = (
      await request<ConversationInfo>("POST", "/api/conversations", {
        title: "Own",
      })
    ).body;
    await sendTo(own.id, "ask me confirm");
    const asked = await question(
      (item) => item.conversationId === own.id && item.state === "pending",
    );
    assert.equal(asked.origin.kind, "conversation");
    // Saving one question here leaves others alone, and a saved one is not settled by typing.
    assert.equal((await save(asked, true)).status, 200);
    await sendTo(own.id, "short aside");
    await new Promise((resolve) => setTimeout(resolve, 500));
    assert.equal(
      (await question((item) => item.key === asked.key)).state,
      "saved",
    );
    assert.equal((await save(asked, false)).status, 200);
    await sendTo(own.id, "short reply instead");
    const settled = await question(
      (item) => item.key === asked.key && item.state === "resolved",
    );
    assert.equal(settled.resolution?.outcome, "discuss");
    const stale = await save(settled, true);
    assert.equal(stale.status, 409);
  });
});
