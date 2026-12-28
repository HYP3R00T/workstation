// The pieces added with the 18 December 2026 Preferences review that need no running Core: the model picker's provider
// controls, the Workstation folder, the context limit, and pull request checks.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, stat, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "vitest";
import { checksOf } from "../computer/files/git-home.ts";
import {
  controlsFor,
  withProviderOptions,
} from "../models/providers/provider-options.ts";
import { reserveFor } from "./runs/run-config.ts";
import {
  folderName,
  makeConversationFolder,
  makeProjectFolder,
  removeConversationFolder,
  workstationRoot,
} from "./workspace/workstation-folder.ts";

test("Fast asks OpenAI for priority, answer length sets Codex verbosity, others are left alone", () => {
  const openai = { provider: "openai", api: "openai-responses" };
  const codex = { provider: "openai-codex", api: "openai-codex-responses" };
  assert.deepEqual(
    withProviderOptions(openai, { model: "x" }, { fast: true }),
    {
      model: "x",
      service_tier: "priority",
    },
  );
  assert.deepEqual(
    withProviderOptions(
      codex,
      { text: { format: "plain" } },
      { fast: true, answerLength: "low" },
    ),
    { text: { format: "plain", verbosity: "low" }, service_tier: "priority" },
  );
  // Answer length is the Codex sign-in's only; other providers are never changed.
  assert.equal(
    withProviderOptions(openai, {}, { answerLength: "high" }),
    undefined,
  );
  // Same Responses API, another provider: no service_tier it never promised.
  for (const provider of ["github-copilot", "xai", "azure-openai-responses"])
    assert.equal(
      withProviderOptions(
        { provider, api: "openai-responses" },
        {},
        { fast: true },
      ),
      undefined,
    );
  assert.equal(
    withProviderOptions(
      { provider: "anthropic", api: "anthropic-messages" },
      {},
      { fast: true },
    ),
    undefined,
  );
  assert.equal(withProviderOptions(openai, {}, {}), undefined);
  assert.deepEqual(controlsFor({ ...codex, input: ["text"] }), {
    fast: true,
    answerLength: true,
    images: false,
  });
  assert.deepEqual(controlsFor(undefined), {
    fast: false,
    answerLength: false,
    images: true,
  });
});

test("the Workstation folder: names, a conversation's folder, a project's, and safe removal", async () => {
  const base = await mkdtemp(join(tmpdir(), "ws-folders-"));
  try {
    assert.equal(workstationRoot("", base), join(base, "Workstation"));
    assert.equal(workstationRoot("~/Elsewhere", base), join(base, "Elsewhere"));
    assert.equal(
      workstationRoot("relative/path", base),
      join(base, "Workstation"),
    );
    assert.equal(folderName("Café: the plan!", "x"), "cafe-the-plan");
    assert.equal(folderName("***", "conversation"), "conversation");
    const root = join(base, "Workstation");
    const folder = await makeConversationFolder(root, "Fix the build", 42);
    assert.equal(folder, join(root, "conversations", "fix-the-build-42"));
    assert.ok((await stat(join(folder, "outputs"))).isDirectory());
    assert.ok((await stat(join(folder, "scratch"))).isDirectory());
    const first = await makeProjectFolder(root, "Site");
    const second = await makeProjectFolder(root, "Site");
    assert.equal(first, join(root, "projects", "site"));
    assert.equal(second, join(root, "projects", "site-2"));
    // Only a folder directly inside conversations/ is ever removed, also through a link.
    const outside = join(base, "keep");
    await mkdir(outside);
    const link = join(root, "conversations", "link-1");
    await symlink(outside, link);
    assert.equal(await removeConversationFolder(root, link), false);
    assert.equal(await removeConversationFolder(root, first), false);
    assert.ok((await stat(outside)).isDirectory());
    assert.equal(await removeConversationFolder(root, folder), true);
    await assert.rejects(stat(folder));
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

test("the context limit and summarize point become Durable's reserve", () => {
  // 200K limit on a 400K window, summarize at 85%: start at 170K, so reserve 230K.
  assert.equal(
    reserveFor(400_000, { limit: 200_000, summarizeAt: 85 }),
    230_000,
  );
  // No limit: the whole window.
  assert.equal(reserveFor(200_000, { limit: 0, summarizeAt: 90 }), 20_000);
  // A limit over the window is the window.
  assert.equal(
    reserveFor(128_000, { limit: 400_000, summarizeAt: 50 }),
    64_000,
  );
});

test("a pull request's checks sum up: any failure fails, anything unfinished is pending", () => {
  assert.equal(checksOf(undefined), undefined);
  assert.equal(
    checksOf([{ status: "COMPLETED", conclusion: "SUCCESS" }]),
    "passing",
  );
  assert.equal(
    checksOf([
      { status: "COMPLETED", conclusion: "SUCCESS" },
      { status: "IN_PROGRESS" },
    ]),
    "pending",
  );
  assert.equal(
    checksOf([{ status: "IN_PROGRESS" }, { conclusion: "FAILURE" }]),
    "failing",
  );
  assert.equal(checksOf([{ state: "PENDING" }]), "pending");
});
