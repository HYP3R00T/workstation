// Workers: what a coordinator delegates becomes a conversation filed under it, steerable, gone when it is cleared.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import type {
  ConversationInfo,
  Project,
  Workspace,
} from "@workstation/protocol";
import { type RunningCore, startCore } from "../core.ts";
import { silentLogger } from "../logging/logger.ts";
import { signIn, until } from "../testing/helpers.ts";

describe("worker conversations", () => {
  let base: string;
  let core: RunningCore;
  let cookie: string;
  let project: Project;
  let coordinator: ConversationInfo;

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
  const send = (id: number, text: string) =>
    request("POST", `/api/conversations/${id}/messages`, {
      clientId: randomUUID(),
      text,
    });
  const workersOf = async (id: number) =>
    (await workspace()).conversations.filter((item) => item.workerOf === id);

  before(async () => {
    base = await mkdtemp(join(tmpdir(), "ws-workers-"));
    await mkdir(join(base, "site"));
    core = await startCore({
      scripted: true,
      home: join(base, "data"),
      port: 0,
      stubTokensPerSecond: 0,
      stubToolLineDelayMs: 0,
      log: silentLogger,
    });
    cookie = await signIn(core.url, core.home.token);
    project = (
      await request<Project>("POST", "/api/projects", {
        name: "Site",
        folders: [join(base, "site")],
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

  test("a project coordinator's delegation becomes a worker in the same section", async () => {
    await send(coordinator.id, "delegate fix the footer");
    const found = await until(
      async () => (await workersOf(coordinator.id))[0],
      30_000,
      "a worker",
    );
    assert.equal(found.title, "fix the footer");
    assert.equal(found.sectionId, coordinator.sectionId);
    assert.equal(found.coordinatorOf, undefined);
  });

  test("the worker can be opened and steered like a conversation", async () => {
    const worker = (await workersOf(coordinator.id))[0];
    assert.ok(worker);
    const sent = await send(worker.id, "short: how is it going?");
    assert.equal(sent.status, 200);
    await until(
      async () => {
        const page = await request<{
          items: { kind: string; text?: { text: string } }[];
        }>("GET", `/api/conversations/${worker.id}/messages?limit=50`);
        const items = page.body.items;
        const at = items.findIndex(
          (item) =>
            item.kind === "user" &&
            /how is it going/.test(item.text?.text ?? ""),
        );
        return at >= 0 &&
          items.slice(at).some((item) => item.kind === "assistant")
          ? true
          : undefined;
      },
      30_000,
      "the worker's answer",
    );
  });

  test("a worker knows it is one: the contract is in its instructions", async () => {
    await send(coordinator.id, "delegate show the instructions");
    const worker = await until(
      async () =>
        (await workersOf(coordinator.id)).find((item) =>
          item.title.startsWith("show the instructions"),
        ),
      30_000,
      "the worker",
    );
    const page = await until(async () => {
      const items = (
        await request<{
          items: { kind: string; blocks?: { type: string; text?: string }[] }[];
        }>("GET", `/api/conversations/${worker.id}/messages?limit=50`)
      ).body.items;
      return items.find((item) => item.kind === "assistant");
    }, 30_000);
    const text = JSON.stringify(page);
    assert.match(text, /You are a worker/);
    assert.match(text, /Open: each question or decision/);
  });

  test("a worker that ends with open questions waits until it is sent more work", async () => {
    await send(coordinator.id, "delegate short note. Open: which colour?");
    const asking = await until(
      async () =>
        (await workersOf(coordinator.id)).find(
          (item) => item.title.startsWith("short note") && item.asking === true,
        ),
      30_000,
      "the asking worker",
    );
    await send(asking.id, "short: blue");
    await until(
      async () =>
        (await workersOf(coordinator.id)).find(
          (item) => item.id === asking.id && item.asking !== true,
        ),
      30_000,
      "the mark cleared",
    );
  });

  test("an ordinary conversation's subagents are not listed as workers", async () => {
    const ordinary = (
      await request<ConversationInfo>("POST", "/api/conversations", {
        sectionId: coordinator.sectionId,
        title: "Plain",
      })
    ).body;
    await request("PUT", `/api/conversations/${ordinary.id}/tools`, {
      tools: { subagent: true },
    });
    await send(ordinary.id, "delegate something");
    await new Promise((resolve) => setTimeout(resolve, 1500));
    assert.equal((await workersOf(ordinary.id)).length, 0);
  });

  test("clearing the project coordinator removes its workers and gives a fresh one", async () => {
    const before_ = await workersOf(coordinator.id);
    assert.ok(before_.length > 0);
    const cleared = await request<ConversationInfo>(
      "POST",
      `/api/projects/${project.id}/coordinator/clear`,
      {},
    );
    assert.equal(cleared.status, 200);
    assert.notEqual(cleared.body.id, coordinator.id);
    const after_ = await workspace();
    assert.ok(!after_.conversations.some((c) => c.id === coordinator.id));
    for (const worker of before_)
      assert.ok(!after_.conversations.some((c) => c.id === worker.id));
    assert.equal(
      after_.projects.find((p) => p.id === project.id)?.coordinator,
      cleared.body.id,
    );
    assert.equal(
      after_.conversations.filter((c) => c.coordinatorOf === project.id).length,
      1,
    );
  });

  test("the global coordinator's workers are cleared with it", async () => {
    const global = (await workspace()).coordinator;
    await request("PUT", `/api/conversations/${global}/tools`, {
      tools: { subagent: true },
    });
    await send(global, "delegate tidy the notes");
    const worker = await until(
      async () => (await workersOf(global))[0],
      30_000,
      "a worker",
    );
    assert.equal(worker.sectionId, undefined);
    await request("POST", "/api/coordinator/clear", {});
    assert.ok(
      !(await workspace()).conversations.some((c) => c.id === worker.id),
    );
  });
});
