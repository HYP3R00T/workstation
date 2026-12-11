// Checks after edits: Durable's `afterRun` hook runs the project's check command after an answer that wrote files, and
// sends a failure back to the agent, at most three times in a row.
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
  Workspace,
} from "@workstation/protocol";
import { type RunningCore, startCore } from "../core.ts";
import { silentLogger } from "../logging/logger.ts";
import { allItems, signIn, until } from "../testing/helpers.ts";

describe("checks after edits", () => {
  let home: string;
  let folder: string;
  let core: RunningCore;
  let cookie: string;
  let project: Project;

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
  const newConversation = async (): Promise<number> => {
    const workspace = (await request<Workspace>("GET", "/api/workspace")).body;
    const section = workspace.sections.find(
      (item) => item.projectId === project.id,
    );
    return (
      await request<ConversationInfo>("POST", "/api/conversations", {
        sectionId: section?.id,
      })
    ).body.id;
  };
  const sendTo = (id: number, text: string) =>
    request("POST", `/api/conversations/${id}/messages`, {
      clientId: randomUUID(),
      text,
    });
  const notes = (items: readonly Item[], kind: string) =>
    items.filter(
      (item): item is Extract<Item, { kind: "note" }> =>
        item.kind === "note" && item.entryKind === kind,
    );
  const idle = (id: number) =>
    until(
      async () =>
        (
          await request<Workspace>("GET", "/api/workspace")
        ).body.conversations.find((item) => item.id === id)?.busy === false
          ? true
          : undefined,
      30_000,
      "the conversation idle",
    );
  const setCheck = (checkCommand: string) =>
    request("PATCH", `/api/projects/${project.id}`, { checkCommand });

  before(async () => {
    home = await mkdtemp(join(tmpdir(), "workstation-checks-test-"));
    folder = join(home, "site");
    await mkdir(folder);
    core = await startCore({
      home: join(home, "data"),
      port: 0,
      stubTokensPerSecond: 0,
      stubToolLineDelayMs: 0,
      log: silentLogger,
    });
    cookie = await signIn(core.url, core.home.token);
    project = (
      await request<Project>("POST", "/api/projects", {
        name: "Site",
        folders: [folder],
      })
    ).body;
    await request("PUT", `/api/projects/${project.id}/tools`, {
      tools: { write: true },
    });
  });

  after(async () => {
    await core.close();
    await rm(home, { recursive: true, force: true });
  });

  test("a passing check leaves a note, and no check runs without edits", async () => {
    const saved = await setCheck("echo all good");
    assert.equal(saved.status, 200);
    const id = await newConversation();
    await sendTo(id, "short answer with no edits");
    await idle(id);
    assert.equal(
      notes(await allItems(core.url, cookie, 100, id), "workstation.check")
        .length,
      0,
    );
    await sendTo(id, "write the file hello.txt");
    const passed = await until(
      async () =>
        notes(
          await allItems(core.url, cookie, 100, id),
          "workstation.check",
        )[0],
      30_000,
      "the check's note",
    );
    assert.equal(passed.text, "Check passed: echo all good");
    assert.match(passed.detail?.text ?? "", /all good/);
  });

  test("a failing check goes back to the agent, three times at most", async () => {
    await setCheck("echo it broke >&2; exit 3");
    const id = await newConversation();
    await sendTo(id, "write the file broken.txt");
    // The stub writes again after every failure, so only the limit ends the loop.
    await until(
      async () => {
        const items = await allItems(core.url, cookie, 100, id);
        return notes(items, "workstation.check").length >= 4
          ? items
          : undefined;
      },
      30_000,
      "four failed checks",
    );
    await idle(id);
    const final = await allItems(core.url, cookie, 100, id);
    const failed = notes(final, "workstation.check");
    assert.equal(failed.length, 4);
    assert.match(
      failed[0]?.text ?? "",
      /^Check failed: echo it broke >&2; exit 3 \(exit code 3\)$/,
    );
    assert.match(failed[0]?.detail?.text ?? "", /it broke/);
    const sent = notes(final, "workstation.check-input");
    assert.deepEqual(
      sent.map((note) => note.text),
      [1, 2, 3].map(
        (attempt) =>
          `Sent the failed check to the agent to fix (attempt ${attempt} of 3).`,
      ),
    );
  });

  test("an empty command removes the check", async () => {
    await setCheck("");
    const workspace = (await request<Workspace>("GET", "/api/workspace")).body;
    assert.equal(
      workspace.projects.find((item) => item.id === project.id)?.checkCommand,
      undefined,
    );
  });
});
