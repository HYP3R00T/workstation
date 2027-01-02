// What a provider's model is given after a summary, from Core's records: the skills in use, the files it worked on and
// what still runs, once, and anew after the next summary. And the same when Claude Code hands a long talk over.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ConversationInfo, Project } from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import { inParts } from "../../models/claude-code/session/told-again.ts";
import type { Message } from "../../models/engine/ai.ts";
import {
  fauxAssistantMessage,
  fauxToolCall,
} from "../../models/engine/ai-faux.ts";
import { until } from "../../testing/helpers.ts";
import { keysFor, paidProvider } from "../../testing/paid-provider.ts";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../testing/scripted-core.ts";
import { asTheyFit } from "./after-summary.ts";

const own = paidProvider("own", 0);
/** What the model was last sent, and the steps it takes next. */
let sent: readonly Message[] = [];
const steps: Parameters<typeof fauxToolCall>[] = [];
let base: string;
let folder: string;
let section: string;
let s: ScriptedCore;

const LONG = "A long story about a boat. ".repeat(400);
const skill = (name: string, text: string) =>
  `---\nname: ${name}\ndescription: How to do ${name}.\n---\n${text}\n`;

beforeAll(async () => {
  own.next = ({ messages }) => {
    const words = JSON.stringify(messages.at(-1));
    if (words.includes("<conversation>"))
      return fauxAssistantMessage("They spoke of a boat.");
    sent = messages;
    const step = steps.shift();
    return step === undefined
      ? fauxAssistantMessage("Done")
      : fauxAssistantMessage([fauxToolCall(...step)], {
          stopReason: "toolUse",
        });
  };
  base = await realpath(await mkdtemp(join(tmpdir(), "ws-after-")));
  folder = join(base, "boats");
  for (const [name, text] of [
    ["knots", "Tie a bowline."],
    ["sails", "Sew with waxed thread."],
    ["paint", "Never used."],
    // Claude Code would run this by itself, so the text goes along there too.
    ["tar", "Warm the tar. Today is !`date`."],
  ] as const) {
    const at = join(folder, ".agents/skills", name);
    await mkdir(at, { recursive: true });
    await writeFile(join(at, "SKILL.md"), skill(name, text));
  }
  await writeFile(join(folder, "plan.txt"), "Oak\n");
  const home = join(base, "data");
  await mkdir(join(home, "core"), { recursive: true });
  await mkdir(join(base, "account"));
  await writeFile(join(home, "core", "credentials.json"), keysFor(own));
  s = await scriptedCore({
    home,
    userHome: join(base, "home"),
    extraProviders: [own],
    claudeEnv: { CLAUDE_CONFIG_DIR: join(base, "account") },
  });
  await s.request("PUT", "/api/model", { provider: "own", modelId: "own-1" });
  const { body } = await s.request<{ revision: string }>(
    "GET",
    "/api/preferences",
  );
  const { status } = await s.request("PATCH", "/api/preferences", {
    revision: body.revision,
    set: {
      "agent.compactionKeepRecent": "1000",
      "claudeCode.command": join(
        import.meta.dirname,
        "../../testing/fake-claude.ts",
      ),
    },
  });
  assert.equal(status, 200);
  const { id } = (
    await s.request<Project>("POST", "/api/projects", {
      name: "Boats",
      folders: [folder],
    })
  ).body;
  section =
    (await s.workspace()).sections.find((item) => item.projectId === id)?.id ??
    "";
});
afterAll(async () => {
  await s.close();
  await rm(base, { recursive: true, force: true });
});

const make = async () =>
  (
    await s.request<ConversationInfo>("POST", "/api/conversations", {
      sectionId: section,
    })
  ).body.id;

async function tell(id: number, text: string) {
  const { status } = await s.request(
    "POST",
    `/api/conversations/${id}/messages`,
    { clientId: randomUUID(), text },
  );
  assert.ok(status < 300, String(status));
  await until(async () => {
    const found = (await s.workspace()).conversations.find(
      (item) => item.id === id,
    );
    return found?.busy !== true && steps.length === 0 ? true : undefined;
  });
}

async function compact(id: number) {
  const { body } = await s.request<{ compacted: boolean }>(
    "POST",
    `/api/conversations/${id}/compact`,
    {},
  );
  assert.equal(body.compacted, true);
}

/** Each text on what came before a summary that the model was sent. */
const given = () =>
  sent.flatMap((message) =>
    message.role === "system" && message.sections?.after_summary != null
      ? [message.sections.after_summary]
      : [],
  );

const skillFile = (name: string) =>
  join(folder, ".agents/skills", name, "SKILL.md");

test("after a summary the skills in use, the files and what still runs are there, once", async () => {
  const id = await make();
  await tell(id, "$knots for the mooring");
  steps.push(
    ["read", { path: ".agents/skills/sails/SKILL.md" }],
    ["read", { path: "plan.txt" }],
    ["write", { path: join(folder, "list.txt"), content: "rope" }],
    ["bash", { command: "sleep 61804", background: true }],
  );
  await tell(id, "go to work");
  await tell(id, LONG);
  await tell(id, LONG);
  assert.deepEqual(given(), []);

  await compact(id);
  await tell(id, "and now?");
  const [text = "", ...more] = given();
  assert.equal(more.length, 0);
  assert.match(text, /^<after_summary summary="\d+">\n/);
  // Newest first: the one it read came after the one the owner named.
  assert.match(text, /waxed thread[\s\S]*Tie a bowline/);
  assert.doesNotMatch(text, /Never used/);
  assert.match(
    text,
    new RegExp(
      `- ${folder}/list\\.txt \\(changed\\)\n- ${folder}/plan\\.txt\n`,
    ),
  );
  const command = /- background command (\d+): sleep 61804/.exec(text)?.[1];
  assert.ok(command);

  // It stands as it is until the next one.
  await tell(id, "go on");
  assert.deepEqual(given(), [text]);

  steps.push(["commands", { action: "stop", id: Number(command) }]);
  await tell(id, `stop it ${LONG}`);
  await tell(id, LONG);
  await compact(id);
  await tell(id, "$knots again");
  const [second = "", ...others] = given();
  assert.equal(others.length, 0);
  assert.notEqual(second, text);
  assert.match(second, /waxed thread/);
  assert.doesNotMatch(second, /sleep 61804/);
});

test("a handover from a program that sums up by itself gets the same, and nothing twice", async () => {
  const id = await make();
  const use = (provider: string, modelId: string) =>
    s.request("PUT", `/api/conversations/${id}/model`, { provider, modelId });
  await use("claude-code", "claude-sonnet-5-6");
  await tell(
    id,
    [
      `/skill:tar please ${LONG}`,
      `NAT Skill ${JSON.stringify({ skill: "ws:knots" })}`,
      `NAT Read ${JSON.stringify({ file_path: skillFile("sails") })}`,
    ].join("\n"),
  );
  await tell(id, LONG.repeat(4));
  await use("own", "own-1");
  await tell(id, "what about oars?");
  const [text = "", ...more] = given();
  assert.equal(more.length, 0);
  assert.match(text, /waxed thread[\s\S]*Tie a bowline[\s\S]*Warm the tar/);
  const all = JSON.stringify(sent);
  assert.match(all, /\[the skill tar\]/);
  assert.equal(all.split("Warm the tar").length - 1, 1);
});

const use = (id: number, provider: string, modelId: string) =>
  s.request("PUT", `/api/conversations/${id}/model`, { provider, modelId });
const nat = (tool: string, input: unknown) =>
  `NAT ${tool} ${JSON.stringify(input)}`;

/** The last of a kind, or the one at `at`, in the newest session Claude Code saved: what it was told, or what stands after its summary. */
function inSession(type: "user" | "after-summary", at = -1): string {
  const sessions = join(base, "account", "sessions");
  const [newest = ""] = readdirSync(sessions)
    .map((name) => join(sessions, name))
    .filter((name) => name.endsWith(".jsonl"))
    .sort((one, other) => statSync(other).mtimeMs - statSync(one).mtimeMs);
  const content = readFileSync(newest, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as { type: string; message: Message })
    .filter((line) => line.type === type)
    .at(at)?.message.content;
  return typeof content === "string"
    ? content
    : (content ?? [])
        .map((part) => (part.type === "text" ? part.text : ""))
        .join("\n");
}
const times = (text: string, words: string) => text.split(words).length - 1;

test("Claude Code gets the same after a summary asked for, and after its own only what it does not bring back", async () => {
  const id = await make();
  // Still going on from before it took over, so it is none of its own commands.
  steps.push(["bash", { command: "sleep 61805", background: true }]);
  await tell(id, "pump the bilge");
  await use(id, "claude-code", "claude-sonnet-5-6");
  await tell(
    id,
    [
      `/skill:tar please ${LONG}`,
      nat("Skill", { skill: "ws:knots" }),
      nat("Read", { file_path: skillFile("sails") }),
      nat("Write", { file_path: join(folder, "log.txt"), content: "day 1" }),
    ].join("\n"),
  );
  await tell(id, LONG);

  await compact(id);
  await tell(id, "and now?");
  const told = inSession("user");
  assert.match(told, /<earlier-conversation>[\s\S]*<after_summary>\n/);
  for (const words of ["waxed thread", "Tie a bowline", "Warm the tar"])
    assert.equal(times(told, words), 1, words);
  assert.match(told, /log\.txt \(changed\)/);
  assert.match(told, /- background command \d+: sleep 61805/);
  await tell(id, "go on");
  assert.doesNotMatch(inSession("user"), /after_summary/);

  // What was in use before this session began, it does not know of itself.
  await tell(id, "SUMS UP");
  const first = inSession("after-summary");
  assert.match(first, /^<after_summary>\n/);
  assert.match(first, /sleep 61805/);
  for (const words of ["waxed thread", "Tie a bowline", "Warm the tar"])
    assert.equal(times(first, words), 1, words);

  // It ran this one itself now, and the message that waits has the text of the other.
  await tell(id, nat("Skill", { skill: "ws:knots" }));
  await tell(id, "/skill:tar again, and SUMS UP");
  const second = inSession("after-summary");
  assert.match(second, /waxed thread/);
  assert.doesNotMatch(second, /Tie a bowline|Warm the tar/);
});

test("they come back once, too, where Claude Code goes on from an account after the way back", async () => {
  const id = await make();
  await use(id, "claude-code", "claude-sonnet-5-6");
  await tell(id, `/skill:tar please ${LONG}`);
  await tell(id, LONG.repeat(4));
  await use(id, "own", "own-1");
  await tell(id, "what about oars?");
  await use(id, "claude-code", "claude-sonnet-5-6");
  await tell(id, "back again");
  // Its own session still has all of it.
  assert.doesNotMatch(inSession("user"), /after_summary|Warm the tar/);
  await compact(id);
  await tell(id, "go on");
  const told = inSession("user");
  assert.equal(times(told, "<after_summary>"), 1);
  assert.equal(times(told, "Warm the tar"), 1);
});

test("what goes on behind the turn ends with the session, and the new one is told", async () => {
  const id = await make();
  await use(id, "claude-code", "claude-sonnet-5-6");
  await tell(id, LONG);
  const send = (text: string, mode?: string) =>
    s.request("POST", `/api/conversations/${id}/messages`, {
      ...{ clientId: randomUUID(), text },
      ...(mode === undefined ? {} : { mode }),
    });
  // Short, as the stand-in takes the step again when the account tells of it.
  await send(nat("Bash", { command: "sleep 5" }));
  const busy = (is: boolean) =>
    until(async () => {
      const { conversations } = await s.workspace();
      const now = conversations.find((item) => item.id === id)?.busy === true;
      return now === is ? true : undefined;
    });
  await busy(true);
  await send("also look at the keel", "steer");
  await busy(false);
  await compact(id);
  await tell(id, "and now?");
  assert.match(inSession("user", 0), /This was cut off/);
});

test("a long text goes in parts that one hook can say, whole and in order", () => {
  assert.deepEqual(inParts(""), []);
  assert.deepEqual(inParts("short"), ["short"]);
  const text = `${"a line of a skill\n".repeat(5000)}${"x".repeat(12_000)}`;
  const parts = inParts(text);
  assert.ok(parts.length <= 13 && parts.every(({ length }) => length < 9_500));
  assert.match(parts[1] ?? "", /^\[Part 2 of \d+\./);
  assert.equal(
    parts.map((part) => part.slice(part.indexOf("\n") + 1)).join(""),
    text,
  );
});

test("skills are cut from the end, and the ones with no room are named", () => {
  const of = (name: string, length: number) => ({
    name,
    path: `/s/${name}/SKILL.md`,
    text: name.repeat(length),
  });
  const all = asTheyFit([of("a", 30_000), of("b", 10), of("c", 19_000)]);
  assert.equal(
    all[0]?.indexOf("\n[Cut here. Read the rest in /s/a/SKILL.md"),
    20_000,
  );
  assert.equal(all[1], "b".repeat(10));
  assert.equal(all[2]?.length, 19_000);
  // A small window: an eighth of it, half of that for one.
  const small = asTheyFit(
    [of("a", 9000), of("b", 9000), of("c", 9000)],
    16_000,
  );
  assert.match(small[0] ?? "", /^a{4000}\n\[Cut/);
  assert.match(small[1] ?? "", /^b{4000}\n\[Cut/);
  assert.match(small[2] ?? "", /^The skill c was in use too\. Read \/s\/c/);
});
