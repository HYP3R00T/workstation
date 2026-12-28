// How long an answer has taken, over all of its steps: what "Working for" in the chat counts from.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ConversationInfo, Workspace } from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import { silentLogger } from "../../base/logging/logger.ts";
import { type RunningCore, startCore } from "../../core.ts";
import {
  allItems,
  client,
  EventStream,
  signIn,
  until,
} from "../../testing/helpers.ts";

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
  const stream = await EventStream.open(core.url, cookie, id);
  await stream.next("snapshot");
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

  // A page that was open all the while learns when each step ended, as one that loads it afterwards does.
  const told = await until(
    () => {
      const times = new Map(
        stream.events.flatMap((event) =>
          event.type === "finished"
            ? event.items.map(({ id, at }) => [id, at] as const)
            : event.type === "items"
              ? event.items.flatMap((item) =>
                  item.kind === "assistant" && item.workFinishedAt !== undefined
                    ? [[item.id, item.workFinishedAt] as const]
                    : [],
                )
              : [],
        ),
      );
      return times.size === answers.length ? times : undefined;
    },
    10_000,
    "the end of every step",
  );
  for (const item of answers)
    assert.equal(told.get(item.id), item.workFinishedAt);
  await stream.close();
});
