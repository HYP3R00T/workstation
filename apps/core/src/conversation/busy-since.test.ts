// How long an answer has taken, over all of its steps: what "Working for" in the chat counts from.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ConversationInfo, Workspace } from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import { type RunningCore, startCore } from "../core.ts";
import { silentLogger } from "../logging/logger.ts";
import { allItems, client, signIn, until } from "../testing/helpers.ts";

let home: string;
let core: RunningCore;
let cookie: string;

beforeAll(async () => {
  home = await mkdtemp(join(tmpdir(), "workstation-since-test-"));
  core = await startCore({
    scripted: true,
    home,
    port: 0,
    stubTokensPerSecond: 40,
    stubToolLineDelayMs: 0,
    log: silentLogger,
  });
  cookie = await signIn(core.url, core.home.token);
});

afterAll(async () => {
  await core.close();
  await rm(home, { recursive: true, force: true });
});

test("the start of an answer stays the same through its steps", async () => {
  const request = client(() => ({ url: core.url, cookie }));
  const { id } = (
    await request<ConversationInfo>("POST", "/api/conversations", {})
  ).body;
  await request("POST", `/api/conversations/${id}/messages`, {
    clientId: randomUUID(),
    text: "investigate quietly README.md",
  });
  const starts = new Set<number>();
  await until(
    async () => {
      const { conversations } = (
        await request<Workspace>("GET", "/api/workspace")
      ).body;
      const found = conversations.find((item) => item.id === id);
      if (found?.busySince !== undefined) starts.add(found.busySince);
      return starts.size > 0 && found?.busy === false ? true : undefined;
    },
    60_000,
    "the answer",
  );
  const answers = (await allItems(core.url, cookie, 100, id)).filter(
    (item) => item.kind === "assistant",
  );
  assert.ok(answers.length > 1, "it took several steps");
  assert.equal(starts.size, 1);
});
