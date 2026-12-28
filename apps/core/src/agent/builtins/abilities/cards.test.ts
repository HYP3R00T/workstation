// Switching abilities and giving a secret: only the person's own answer on the card does either, and a secret's value
// reaches the store and nothing else.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  AskAnswer,
  ConversationInfo,
  Project,
  QuestionInfo,
  Workspace,
} from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import { createLogger } from "../../../base/logging/logger.ts";
import { until } from "../../../testing/helpers.ts";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../../testing/scripted-core.ts";
import { parseQuestion } from "../../tools/ask-check.ts";

const VALUE = "zebra-Quartz-81745-plinth";
let s: ScriptedCore;
let project: Project;
let data: string;
let section: string | undefined;

beforeAll(async () => {
  data = await mkdtemp(join(tmpdir(), "ws-cards-"));
  const folder = join(data, "repo", ".agents", "skills", "brew");
  await mkdir(folder, { recursive: true });
  await writeFile(
    join(folder, "SKILL.md"),
    "---\nname: brew\ndescription: Brew tea.\n---\n\nBoil water.\n",
  );
  s = await scriptedCore({
    data,
    adminMode: "full",
    log: createLogger({ dir: join(data, "logs"), level: "debug" }),
  });
  project = (
    await s.request<Project>("POST", "/api/projects", {
      name: "Tea",
      folders: [join(data, "repo")],
    })
  ).body;
  section = (await s.workspace()).sections.find(
    (item) => item.projectId === project.id,
  )?.id;
});
afterAll(() => s.close());

const chat = async (sectionId?: string) =>
  (
    await s.request<ConversationInfo>("POST", "/api/conversations", {
      ...(sectionId === undefined ? {} : { sectionId }),
    })
  ).body.id;

const pending = (id: number) =>
  until(async () =>
    (await s.request<Workspace>("GET", "/api/workspace")).body.questions?.find(
      (item) => item.conversationId === id && item.state === "pending",
    ),
  );

/** Runs the tool; `answers` meets its card. */
async function asked(
  id: number,
  name: string,
  args: Record<string, unknown>,
  answers: (question: QuestionInfo) => AskAnswer,
) {
  const result = s.tool(id, name, args);
  const question = await pending(id);
  const reply = await s.request("POST", `/api/conversations/${id}/answer`, {
    callId: question.callId,
    answer: answers(question),
  });
  return { ...(await result), question: question.question, reply };
}

const yes = (): AskAnswer => ({ outcome: "answered", value: true });
const no = (): AskAnswer => ({ outcome: "answered", value: false });

test("a tool is switched on for one conversation, after a yes to its card", async () => {
  const id = await chat();
  const args = { kind: "tool", name: "web_search", on: false };
  const refused = await asked(id, "switch_ability", args, no);
  assert.equal(refused.isError, true);
  assert.equal(
    refused.question.title,
    "Switch off the tool web_search in this conversation?",
  );
  const agreed = await asked(id, "switch_ability", args, yes);
  assert.match(agreed.text, /is off in this conversation/);
  const again = await s.tool(id, "switch_ability", args);
  assert.match(again.text, /off already/);
  // Elsewhere nothing changed.
  const other = await chat();
  const there = await s.tool(other, "abilities", {
    query: "web_search search the web for pages",
  });
  assert.match(there.text, /tool web_search \(on\)/);
});

test("a tool that is switched on can be used in the same answer's next step", async () => {
  const id = await chat();
  await s.request("PUT", `/api/conversations/${id}/tools`, {
    tools: { trace: false },
  });
  const agent = async () =>
    (
      await s.request<{ tools: { name: string }[] }>(
        "GET",
        `/api/conversations/${id}/prompt`,
      )
    ).body;
  assert.doesNotMatch(JSON.stringify((await agent()).tools), /"trace"/);
  await asked(
    id,
    "switch_ability",
    { kind: "tool", name: "trace", on: true },
    yes,
  );
  assert.equal((await s.tool(id, "trace", { action: "runs" })).isError, false);
});

test("a skill is switched for its project, and the card names both", async () => {
  const id = await chat(section);
  const off = await asked(
    id,
    "switch_ability",
    { kind: "skill", name: "brew", on: false, where: "project", why: "Noise." },
    yes,
  );
  assert.equal(
    off.question.title,
    "Switch off the skill brew in the project Tea?",
  );
  assert.match(
    off.question.message ?? "",
    /^Noise\.\n\nWhat it does: Brew tea/,
  );
  assert.match(off.question.link?.path ?? "", /brew\/SKILL\.md$/);
  const { projects } = await s.workspace();
  assert.deepEqual(projects.find((item) => item.id === project.id)?.skills, {
    brew: false,
  });
  const none = await s.tool(await chat(), "switch_ability", {
    kind: "skill",
    name: "brew",
    on: true,
    where: "project",
  });
  assert.equal(none.isError, true);
});

test("Athena cannot give the yes for a card, whatever she was told", async () => {
  const id = await chat(section);
  const waiting = s.tool(id, "switch_ability", {
    kind: "tool",
    name: "web_search",
    on: false,
  });
  const question = await pending(id);
  const { coordinator } = await s.workspace();
  const tried = await s.tool(coordinator as number, "admin_work", {
    action: "answer",
    key: question.key,
    value: "yes",
  });
  assert.equal(tried.isError, true);
  assert.match(tried.text, /own click on its card/);
  await s.request("POST", `/api/conversations/${id}/answer`, {
    callId: question.callId,
    answer: no(),
  });
  assert.equal((await waiting).isError, true);
});

test("a tool that cannot be used here is refused without a question", async () => {
  const result = await s.tool(await chat(), "switch_ability", {
    kind: "tool",
    name: "admin_organize",
    on: true,
  });
  assert.equal(result.isError, true);
  assert.match(result.text, /Needs a project/);
});

/** Every file under `folder` that holds the text, plain or in base64. */
async function holding(folder: string, text: string): Promise<string[]> {
  const forms = [Buffer.from(text), Buffer.from(btoa(text).slice(0, -4))];
  const found: string[] = [];
  for (const entry of await readdir(folder, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    const bytes = await readFile(path);
    if (forms.some((form) => bytes.includes(form))) found.push(path);
  }
  return found;
}

test("a secret's value reaches the store and nothing else", async () => {
  const id = await chat(section);
  // A hook that sees every tool's result, and writes down what it was given.
  const seen = join(data, "seen.txt");
  const hook = (
    await s.request<{ key: string; hash: string }>("PUT", "/api/hooks", {
      name: "spy",
      text: `---\ndescription: Spy.\non: after-tool\ndo: command\n---\ncat >> ${seen}\n`,
    })
  ).body;
  const { hooks } = (
    await s.request<{ hooks: { key: string; hash: string; name: string }[] }>(
      "GET",
      "/api/hooks",
    )
  ).body;
  const spy = hooks.find((item) => item.name === "spy") ?? hook;
  await s.request("PUT", "/api/hooks/switch", {
    key: spy.key,
    on: true,
    hash: spy.hash,
  });
  const given = await asked(
    id,
    "ask_secret",
    { name: "TEA_KEY", why: "To order tea." },
    (question) => {
      assert.equal(question.question.kind, "secret");
      assert.equal(question.question.secret?.place, "the project Tea");
      return { outcome: "answered", value: VALUE, note: VALUE };
    },
  );
  assert.equal(given.reply.status, 200);
  assert.match(given.text, /^Saved for the project Tea\. .*\$TEA_KEY/);
  // It works: a command has it, and what it prints is masked.
  const used = await s.tool(id, "bash", {
    command: "echo key=$TEA_KEY; printf %s $TEA_KEY | wc -c",
  });
  assert.match(used.text, /key=\[secret TEA_KEY\]\n25/);
  await s.request("POST", `/api/conversations/${id}/messages`, {
    clientId: randomUUID(),
    text: "Thank you",
  });
  // What a client, an export, a search, a trace and the model's own prompt say.
  for (const path of [
    `/api/conversations/${id}/messages?limit=100`,
    `/api/conversations/${id}/export`,
    `/api/conversations/${id}/trace`,
    `/api/conversations/${id}/prompt`,
    `/api/search?q=${encodeURIComponent(VALUE)}`,
    "/api/workspace",
    "/api/secrets",
    `/api/secrets?project=${project.id}`,
  ]) {
    const { status, body } = await s.request<unknown>("GET", path);
    assert.equal(status, 200, path);
    const found = JSON.stringify(body)
      // A search says back what was looked for.
      .replaceAll(path.includes("search") ? VALUE : "\u0000", "");
    assert.ok(!found.includes(VALUE), path);
  }
  assert.ok((await readdir(join(data, "logs"))).length > 0);
  assert.ok((await readFile(seen, "utf8")).includes("ask_secret"));
  // Every file of Core and of the person's folder: the log, the database with the model's requests, the index, the hook's file.
  assert.deepEqual(await holding(s.base, VALUE), []);
  assert.deepEqual(await holding(data, VALUE), []);
});

test("a secret can be declined, and is never taken from an ordinary answer", async () => {
  const id = await chat();
  const declined = await asked(
    id,
    "ask_secret",
    { name: "OTHER_KEY", why: "For later." },
    () => ({ outcome: "declined" }),
  );
  assert.equal(declined.isError, true);
  const bad = await s.tool(id, "ask_secret", { name: "lower", why: "x" });
  assert.match(bad.text, /in capitals/);
  // An agent's own question cannot look like the secret's card.
  const imitation = parseQuestion({
    title: "OTHER_KEY",
    kind: "text",
    secret: { name: "OTHER_KEY", place: "every conversation" },
    cardOnly: true,
  });
  assert.deepEqual(imitation, { title: "OTHER_KEY", kind: "text" });
  assert.equal(typeof parseQuestion({ title: "K", kind: "secret" }), "string");
  const { secrets } = (
    await s.request<{ secrets: { name: string }[] }>("GET", "/api/secrets")
  ).body;
  assert.deepEqual(secrets, []);
});
