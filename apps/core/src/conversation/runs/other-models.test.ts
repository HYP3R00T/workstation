// The models the owner chose for work beside the conversation: helpers, and the summary of a long one.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ConversationInfo } from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import {
  type FauxResponseFactory,
  fauxAssistantMessage,
  fauxToolCall,
} from "../../models/engine/ai-faux.ts";
import { until } from "../../testing/helpers.ts";
import { keysFor, paidProvider } from "../../testing/paid-provider.ts";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../testing/scripted-core.ts";

const own = paidProvider("own", 0);
const small = paidProvider("small", 0);
const SMALL = "small/small-1";
const summaries = (of: typeof own) =>
  of.asked.filter((text) => text.startsWith("<conversation>")).length;

let base: string;
let s: ScriptedCore;
beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), "ws-models-"));
  const home = join(base, "data");
  await mkdir(join(home, "core"), { recursive: true });
  await writeFile(join(home, "core", "credentials.json"), keysFor(own, small));
  s = await scriptedCore({ home, extraProviders: [own, small] });
  await s.request("PUT", "/api/model", { provider: "own", modelId: "own-1" });
  await set({ "agent.compactionKeepRecent": "1000" });
});
afterAll(async () => {
  await s.close();
  await rm(base, { recursive: true, force: true });
});

async function set(values: Record<string, unknown>) {
  const { body } = await s.request<{ revision: number }>(
    "GET",
    "/api/preferences",
  );
  const { status } = await s.request("PATCH", "/api/preferences", {
    revision: body.revision,
    set: values,
  });
  assert.equal(status, 200);
}

const find = async (id: number) =>
  (await s.workspace()).conversations.find((item) => item.id === id);

/** A new conversation that was told each of these. */
async function told(...texts: string[]): Promise<number> {
  const { id } = (
    await s.request<ConversationInfo>("POST", "/api/conversations", {})
  ).body;
  for (const text of texts) {
    const before = own.asked.length;
    await s.request("POST", `/api/conversations/${id}/messages`, {
      clientId: randomUUID(),
      text,
    });
    await until(async () =>
      own.asked.length > before && (await find(id))?.busy !== true
        ? true
        : undefined,
    );
  }
  return id;
}

test("a summary is written by the model chosen for it, and by the conversation's own when that one fails", async () => {
  const long = "A long story about a boat. ".repeat(400);
  const compact = async () => {
    const id = await told(long, long, "And now?");
    const { status } = await s.request(
      "POST",
      `/api/conversations/${id}/compact`,
      {},
    );
    assert.equal(status, 200);
    return [summaries(own), summaries(small)];
  };
  assert.deepEqual(await compact(), [1, 0]);
  await set({ "models.summaries": SMALL });
  assert.deepEqual(await compact(), [1, 1]);
  small.next = () =>
    fauxAssistantMessage("", { stopReason: "error", errorMessage: "gone" });
  assert.deepEqual(await compact(), [2, 2]);
});

test("a helper runs on the model chosen for helpers, unless one is named", async () => {
  let args: { task: string; model?: string } = { task: "Look around" };
  const starts: FauxResponseFactory = ({ messages }) =>
    messages.at(-1)?.role === "toolResult"
      ? fauxAssistantMessage("Done")
      : own.asked.at(-1) === "Go"
        ? fauxAssistantMessage([fauxToolCall("agent", args)], {
            stopReason: "toolUse",
          })
        : fauxAssistantMessage("Looked");
  own.next = starts;
  small.next = () => fauxAssistantMessage("Looked");
  const helped = async () => {
    const before = [own.asked.length, small.asked.length];
    await told("Go");
    return [own, small].map((one, at) =>
      one.asked.slice(before[at]).some((text) => text.includes("Look around")),
    );
  };
  assert.deepEqual(await helped(), [true, false]);
  await set({ "models.helpers": SMALL });
  assert.deepEqual(await helped(), [false, true]);
  args = { ...args, model: "own/own-1" };
  assert.deepEqual(await helped(), [true, false]);
});
