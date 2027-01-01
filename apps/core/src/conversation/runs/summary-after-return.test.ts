// A summary asked for after a conversation came back to Claude Code, whose own session is longer than what is on record.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, test } from "vitest";
import type { Message } from "../../models/engine/ai.ts";
import { fauxAssistantMessage } from "../../models/engine/ai-faux.ts";
import { allItems, assistantText, until } from "../../testing/helpers.ts";
import { keysFor, paidProvider } from "../../testing/paid-provider.ts";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../testing/scripted-core.ts";

const own = paidProvider("own", 0);
const base = mkdtempSync(join(tmpdir(), "ws-return-"));
let s: ScriptedCore;

beforeAll(async () => {
  own.next = () => fauxAssistantMessage("Paid answer");
  const home = join(base, "data");
  const account = join(base, "account");
  for (const folder of [join(home, "core"), account])
    mkdirSync(folder, { recursive: true });
  writeFileSync(join(home, "core", "credentials.json"), keysFor(own));
  s = await scriptedCore({
    home,
    extraProviders: [own],
    claudeEnv: { CLAUDE_CONFIG_DIR: account },
  });
  await s.request("PUT", "/api/model", { provider: "own", modelId: "own-1" });
  await set({
    "claudeCode.command": join(
      import.meta.dirname,
      "../../testing/fake-claude.ts",
    ),
  });
});
afterAll(async () => {
  await s.close();
  rmSync(base, { recursive: true, force: true });
});

async function set(values: Record<string, unknown>) {
  const { body } = await s.request<{ revision: string }>(
    "GET",
    "/api/preferences",
  );
  const { status } = await s.request("PATCH", "/api/preferences", {
    revision: body.revision,
    set: values,
  });
  assert.equal(status, 200);
}

async function use(id: number, program: "claude-code" | "pi") {
  const { status } = await s.request(
    "PUT",
    `/api/conversations/${id}/model`,
    program === "pi"
      ? { provider: "own", modelId: "own-1" }
      : { provider: "claude-code", modelId: "claude-sonnet-5-6" },
  );
  assert.equal(status, 200);
}

const make = async () =>
  (await s.request<{ id: number }>("POST", "/api/conversations", {})).body.id;
const items = (id: number) => allItems(s.core.url, s.cookie, 100, id);
const write = (id: number, text: string) =>
  s.request("POST", `/api/conversations/${id}/messages`, {
    clientId: randomUUID(),
    text,
  });
const answers = async (id: number) =>
  (await items(id)).filter(
    (item) => item.kind === "assistant" && item.stopReason === "stop",
  );
const quiet = async (id: number, count: number) =>
  until(async () => {
    const found = await answers(id);
    const busy = (await s.workspace()).conversations.find(
      (item) => item.id === id,
    )?.busy;
    return found.length >= count && busy !== true ? found : undefined;
  });
async function tell(id: number, text: string): Promise<string> {
  const had = (await answers(id)).length;
  await write(id, text);
  const last = (await quiet(id, had + 1)).at(-1);
  return last === undefined ? "" : assistantText(last);
}

const long = (word: string) => `${word} `.repeat(3500);

const compact = async (id: number) =>
  (
    await s.request<{ compacted: boolean }>(
      "POST",
      `/api/conversations/${id}/compact`,
      {},
    )
  ).body.compacted;
/** The lines in the chat that say older messages take less room now. */
const shorter = async (id: number) =>
  (await items(id)).flatMap((item) =>
    item.kind === "note" &&
    /^(pi\.compaction|workstation\.shorter)$/.test(item.entryKind)
      ? [item.text]
      : [],
  );
const ACCOUNT = /<earlier-conversation>/;
/** What Claude Code was told last, whole, from the session it saved. */
function toldLast(): string {
  const [file = ""] = readdirSync(join(base, "account"), { recursive: true })
    .map((name) => join(base, "account", String(name)))
    .filter((name) => name.endsWith(".jsonl"))
    .sort((one, other) => statSync(other).mtimeMs - statSync(one).mtimeMs);
  const users = readFileSync(file, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as { type: string; message?: Message })
    .filter(({ type }) => type === "user");
  const content = users.at(-1)?.message?.content ?? "";
  return typeof content === "string"
    ? content
    : content.map((part) => (part.type === "text" ? part.text : "")).join("\n");
}

test("a summary asked for after the way back shortens Claude Code's own session, once", async () => {
  // All of the record stays word for word.
  await set({ "agent.compactionKeepRecent": "80000" });
  const id = await make();
  await use(id, "claude-code");
  await tell(id, `first of all ${long("boats")}`);
  await tell(id, `and then ${long("masts")}`);
  // Nothing was handed over yet, and the record is all there is.
  assert.equal(await compact(id), false);

  await use(id, "pi");
  await tell(id, "what about oars?");
  // The session that is long is not the one that answers now.
  assert.equal(await compact(id), false);
  await use(id, "claude-code");
  assert.doesNotMatch(await tell(id, "back again"), /masts/);

  assert.deepEqual(await shorter(id), []);
  assert.equal(await compact(id), true);
  // No summary was written, and the chat does not say so.
  const line = "The agent goes on from a shorter account of what was said.";
  assert.deepEqual(await shorter(id), [line]);
  await tell(id, "go on");
  const next = toldLast();
  assert.ok(!next.includes(line));
  assert.match(next, ACCOUNT);
  assert.match(
    next,
    /and then masts[\s\S]*and then masts[\s\S]*oars[\s\S]*back again[\s\S]*go on/,
  );
  assert.ok(next.length < 45_000, String(next.length));

  // It knows no more than the record now, and goes on as before.
  assert.equal(await compact(id), false);
  assert.deepEqual(await shorter(id), [line]);
  assert.doesNotMatch(await tell(id, "and on"), ACCOUNT);
});

test("a summary of a single message shortens the session, too", async () => {
  await set({ "agent.compactionKeepRecent": "1000" });
  const id = await make();
  await use(id, "claude-code");
  await tell(id, long("boats"));
  await tell(id, "and masts");
  assert.equal(await compact(id), true);
  assert.deepEqual(await shorter(id), ["Older messages were summarized."]);
  const next = await tell(id, "go on");
  assert.match(next, /<summary>[\s\S]*and masts[\s\S]*go on/);
  // The stand-in repeats what it hears, so its own answer still has them.
  assert.doesNotMatch(next, /<said[^>]*>\nboats/);
});
