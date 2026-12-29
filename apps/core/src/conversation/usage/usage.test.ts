// The usage breakdown: the store's spend split by project, with the conversations that spent.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  ConversationInfo,
  Project,
  UsageBreakdown,
  Workspace,
} from "@workstation/protocol";
import { test } from "vitest";
import { silentLogger } from "../../base/logging/logger.ts";
import { startCore } from "../../core.ts";
import { signIn, until } from "../../testing/helpers.ts";

test("usage is split by project, with each conversation that spent", async () => {
  const base = await mkdtemp(join(tmpdir(), "ws-usage-"));
  const folder = join(base, "site");
  await mkdir(folder, { recursive: true });
  const core = await startCore({
    scripted: true,
    home: join(base, "data"),
    port: 0,
    stubTokensPerSecond: 0,
    stubToolLineDelayMs: 0,
    log: silentLogger,
    picker: null,
    userHome: join(base, "home"),
  });
  try {
    const cookie = await signIn(core.url, core.home.token);
    const request = async <T>(method: string, path: string, body?: unknown) => {
      const response = await fetch(`${core.url}${path}`, {
        method,
        headers: {
          cookie,
          origin: core.url,
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      return (await response.json()) as T;
    };
    const project = await request<Project>("POST", "/api/projects", {
      name: "Site",
      folders: [folder],
    });
    const workspace = await request<Workspace>("GET", "/api/workspace");
    const section = workspace.sections.find(
      (item) => item.projectId === project.id,
    );
    const made = await request<ConversationInfo>("POST", "/api/conversations", {
      sectionId: section?.id,
      title: "Hello",
      message: { clientId: randomUUID(), text: "hello" },
    });
    const breakdown = await until(async () => {
      const found = await request<UsageBreakdown>(
        "GET",
        "/api/usage/breakdown",
      );
      return found.conversations.some((item) => item.id === made.id)
        ? found
        : undefined;
    }, 20_000);
    const row = breakdown.projects.find(
      (item) => item.projectId === project.id,
    );
    assert.equal(row?.name, "Site");
    assert.equal(row?.conversations, 1);
    const conversation = breakdown.conversations.find(
      (item) => item.id === made.id,
    );
    assert.equal(conversation?.projectId, project.id);
    assert.ok(Object.keys(conversation?.models ?? {}).length > 0);
  } finally {
    await core.close();
    await rm(base, { recursive: true, force: true });
  }
});
