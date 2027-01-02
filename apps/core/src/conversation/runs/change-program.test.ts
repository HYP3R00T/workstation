// A conversation that goes from Claude Code to a provider's model and back, with a stand-in for the program: what each is
// told of what the other did, how much of it, and who answers what was written while an answer ran.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
/** What the provider's model was last sent, without the instructions. */
let sent: Message[] = [];
const base = mkdtempSync(join(tmpdir(), "ws-program-"));
let s: ScriptedCore;

beforeAll(async () => {
  own.next = ({ messages }) => {
    sent = messages.filter(({ role }) => role !== "system");
    return fauxAssistantMessage("Paid answer");
  };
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

const wordsOf = ({ content }: Message): string =>
  typeof content === "string"
    ? content
    : content.map((part) => (part.type === "text" ? part.text : "")).join("");
const sizeSent = () =>
  sent.reduce((sum, item) => sum + wordsOf(item).length, 0);
const long = (word: string) => `${word} `.repeat(3500);

test("a short talk goes on whole, and Claude Code hears what was said meanwhile", async () => {
  const id = await make();
  await use(id, "claude-code");
  await tell(id, "remember green");
  await use(id, "pi");
  assert.equal(await tell(id, "on the other one"), "Paid answer");
  assert.equal(sent.length, 3);
  assert.match(wordsOf(sent[0] as Message), /remember green/);
  await use(id, "claude-code");
  const back = await tell(id, "back again");
  assert.match(back, /Another agent answered[\s\S]*on the other one/);
  assert.doesNotMatch(back, /remember green/);
});

test("a long talk goes on from a short account, there and back again", async () => {
  const id = await make();
  await use(id, "claude-code");
  await tell(id, `first of all ${long("boats")}`);
  await tell(id, `SUMS UP now ${long("sails")}`);
  await tell(id, `and then ${long("masts")}`);
  const shown = (await items(id)).length;

  await use(id, "pi");
  await tell(id, "what about oars?");
  assert.equal(sent.length, 2);
  assert.ok(sizeSent() < 42_000, String(sizeSent()));
  const account = wordsOf(sent[0] as Message);
  assert.match(account, /They spoke of a boat\.[\s\S]*and then masts/);
  assert.doesNotMatch(account, /first of all/);
  assert.match(account, /<said from="owner" at="[^"]+">\nand then masts/);
  assert.doesNotMatch(account, /<message/);
  assert.match(wordsOf(sent[1] as Message), /what about oars\?/);
  // All that was said is still there to read, with a line where the other took over.
  const now = await items(id);
  assert.equal(now.length, shown + 3);
  const line = now.find(({ kind }) => kind === "note");
  assert.ok(line?.kind === "note" && /short account/.test(line.text));

  // It goes on by itself from there, with no second account.
  await tell(id, "and rudders?");
  assert.equal(sent.length, 4);

  await use(id, "claude-code");
  const back = await tell(id, "back again");
  assert.match(back, /Another agent answered[\s\S]*oars[\s\S]*rudders/);
  // The session that was there goes on: it is told only what it missed.
  assert.doesNotMatch(back, /They spoke of a boat|masts/);
  assert.ok(back.length < 3000, String(back.length));

  await use(id, "pi");
  await tell(id, `once more ${long("keels")}`);
  // Short since the account, so nothing is cut again.
  assert.equal(wordsOf(sent[0] as Message), account);
  await use(id, "claude-code");
  await tell(id, long("decks"));
  await use(id, "pi");
  await tell(id, "the end");
  assert.ok(sizeSent() < 62_000, String(sizeSent()));
  assert.match(wordsOf(sent[0] as Message), /They spoke of a boat/);
});

test("what is written while an answer runs is answered by the program chosen then", async () => {
  const id = await make();
  await use(id, "claude-code");
  await tell(id, long("boats"));
  await tell(id, long("sails"));
  const had = (await answers(id)).length;
  await write(id, 'NAT Bash {"command":"sleep 1; echo finished"}');
  await until(async () =>
    (await items(id)).at(-1)?.kind === "assistant" ? true : undefined,
  );
  await use(id, "pi");
  await write(id, "and this?");
  const [first, second] = (await quiet(id, had + 2)).slice(had);
  assert.match(assistantText(first as never), /^Got: finished/);
  assert.equal(assistantText(second as never), "Paid answer");
  assert.ok(sizeSent() < 42_000, String(sizeSent()));
  assert.match(wordsOf(sent[0] as Message), /Got: finished/);
  assert.match(wordsOf(sent.at(-1) as Message), /and this\?/);
});
