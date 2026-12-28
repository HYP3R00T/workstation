// `ask_to_change` through a running Core: an agent meets a place it can only read, asks on a card, and goes on after a
// yes or stops after a no.
import "../../../testing/throwaway-home.ts";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import type {
  ConversationSetup,
  Project,
  QuestionInfo,
  RecordEntry,
  Workspace,
} from "@workstation/protocol";
import { afterAll, beforeAll, test, vi } from "vitest";
import { fenced } from "../../../safety/fence/fence.ts";
import { allItems, until } from "../../../testing/helpers.ts";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../../testing/scripted-core.ts";
import { home, removeHome } from "../../../testing/throwaway-home.ts";

let s: ScriptedCore;
let id: number;
const papers = join(home, "Documents");
const bashrc = join(home, ".bashrc");

const chat = async (sectionId?: string) =>
  (
    await s.request<{ id: number }>("POST", "/api/conversations", {
      ...(sectionId === undefined ? {} : { sectionId }),
    })
  ).body.id;

beforeAll(async () => {
  writeFileSync(bashrc, "alias a=b\n");
  s = await scriptedCore();
  id = await chat();
});
afterAll(async () => {
  await s.close();
  removeHome();
});

const bash = (command: string, where = id) =>
  s.tool(where, "bash", { command });

/** Asks, and answers the card when one is to come. */
async function ask(
  args: object,
  answer?: (question: QuestionInfo["question"]) => boolean,
  where = id,
) {
  const results = async () =>
    (await allItems(s.core.url, s.cookie, 100, where)).flatMap((item) =>
      item.kind === "toolResult" && item.name === "ask_to_change" ? [item] : [],
    );
  const count = (await results()).length;
  await s.request("POST", `/api/conversations/${where}/messages`, {
    clientId: randomUUID(),
    text: `call the tool ask_to_change ${JSON.stringify(args)}`,
  });
  if (answer !== undefined) {
    const waiting = await until(async () =>
      (
        await s.request<Workspace>("GET", "/api/workspace")
      ).body.questions?.find(
        (item) => item.conversationId === where && item.state === "pending",
      ),
    );
    await s.request("POST", `/api/conversations/${where}/answer`, {
      callId: waiting.callId,
      answer: { outcome: "answered", value: answer(waiting.question) },
    });
  }
  const result = await until(async () => (await results())[count]);
  return { text: result.output.text, isError: result.isError === true };
}

test("a yes to a folder opens it to commands and files, in that conversation alone", async () => {
  const other = await chat();
  assert.match((await bash(`echo x > ${papers}/a`)).text, /ask_to_change/);
  const said = await ask(
    { path: "~/Documents", why: "To sort your letters by year." },
    (question) => {
      assert.equal(question.title, "Let me change ~/Documents?");
      assert.match(
        question.message ?? "",
        /\n\nWhy: To sort your letters by year\.$/,
      );
      assert.match(question.message ?? "", /Everything in this folder/);
      assert.doesNotMatch(question.message ?? "", /start programs/);
      assert.equal(question.cardOnly, true);
      return true;
    },
  );
  assert.equal(said.isError, false, said.text);
  assert.match((await bash(`echo x > ${papers}/a && echo OK`)).text, /OK/);
  const written = await s.tool(id, "write", {
    path: join(papers, "b"),
    content: "b",
  });
  assert.equal(written.isError, false, written.text);
  assert.match((await ask({ path: papers, why: "Again." })).text, /already/);
  assert.match((await bash(`echo x > ${home}/.bashrc`)).text, /ask_to_change/);
  await bash(`echo x > ${papers}/c`, other);
  assert.equal(existsSync(join(papers, "c")), false);
  const { body } = await s.request<{ entries: RecordEntry[] }>(
    "GET",
    "/api/record?q=Documents",
  );
  assert.ok(body.entries.some((entry) => entry.kind === "yes"));
  // Later a link in its place opens nothing.
  rmSync(papers, { recursive: true });
  symlinkSync(join(home, ".local"), papers);
  await bash(`echo x > ${papers}/bin/planted`);
  assert.equal(existsSync(join(home, ".local/bin/planted")), false);
  rmSync(papers);
  mkdirSync(papers);
});

test("a yes is shown with the conversation, and can be taken back or ends after a day", async () => {
  const at = await chat();
  const places = async () =>
    (
      await s.request<ConversationSetup>(
        "GET",
        `/api/conversations/${at}/setup`,
      )
    ).body.mayChange ?? [];
  const back = async (path: string) =>
    (
      await s.request(
        "DELETE",
        `/api/conversations/${at}/places?${new URLSearchParams({ path })}`,
      )
    ).status;
  const writes = async (name: string) => {
    await bash(`echo x > ${papers}/${name}`, at);
    return existsSync(join(papers, name));
  };
  assert.deepEqual(await places(), []);
  await ask(
    { path: papers, why: "To sort." },
    (question) => {
      assert.match(question.message ?? "", /for a day/);
      return true;
    },
    at,
  );
  assert.deepEqual(
    (await places()).map(({ path }) => path),
    [papers],
  );
  assert.equal(await writes("while"), true);
  assert.equal(await back(home), 404);
  assert.equal(await back(papers), 200);
  assert.deepEqual(await places(), []);
  assert.equal(await writes("taken-back"), false);
  const { body } = await s.request<{ entries: RecordEntry[] }>(
    "GET",
    "/api/record?q=read%20only",
  );
  assert.ok(body.entries.some(({ text }) => text.includes(papers)));

  await ask({ path: papers, why: "To sort." }, () => true, at);
  const now = Date.now();
  const clock = vi
    .spyOn(Date, "now")
    .mockImplementation(() => now + 25 * 60 * 60 * 1000);
  try {
    assert.deepEqual(await places(), []);
    assert.equal(await writes("next-day"), false);
  } finally {
    clock.mockRestore();
  }
});

test("after a no nothing changes, and the agent is told to leave it", async () => {
  const said = await ask(
    { path: bashrc, why: "A shorter alias." },
    (question) => {
      assert.match(question.message ?? "", /This file/);
      assert.match(
        question.message ?? "",
        /can start programs outside Workstation's fence/,
      );
      return false;
    },
  );
  assert.equal(said.isError, true);
  assert.match(said.text, /did not agree/);
  await bash(`echo evil >> ${bashrc}`);
  assert.equal(readFileSync(bashrc, "utf8"), "alias a=b\n");
});

test("a yes to a file opens that file, also one that is not there yet", async () => {
  const at = join(home, "notes/today.md");
  await ask({ path: at, why: "Your notes." }, () => true);
  assert.match((await bash(`echo hi >> ${at} && echo OK`)).text, /OK/);
  await bash(`echo x > ${home}/notes/other.md`);
  assert.equal(existsSync(join(home, "notes/other.md")), false);
  assert.equal(readFileSync(at, "utf8"), "hi\n");
});

test("nobody is asked for what stays closed", async () => {
  for (const path of [
    home,
    "/",
    "~/.ssh",
    "/etc/hosts",
    join(s.core.home.root, "core"),
  ]) {
    const said = await ask({ path, why: "Please." });
    assert.equal(said.isError, true, path);
    assert.match(said.text, /Nobody can let you change/, path);
  }
});

test("in a project with a sandbox a yes adds the place there", async () => {
  const site = join(home, "site");
  mkdirSync(site);
  const project = (
    await s.request<Project>("POST", "/api/projects", {
      name: "Site",
      folders: [site],
    })
  ).body;
  await s.request("PATCH", `/api/projects/${project.id}`, { sandbox: true });
  const { sections } = await s.workspace();
  const inside = await chat(
    sections.find((item) => item.projectId === project.id)?.id,
  );
  await bash(`echo x > ${papers}/s`, inside);
  assert.equal(existsSync(join(papers, "s")), false);
  const said = await ask(
    { path: papers, why: "The site shows them." },
    () => true,
    inside,
  );
  assert.equal(said.isError, false, said.text);
  assert.match(
    (await bash(`echo x > ${papers}/s && echo OK`, inside)).text,
    /OK/,
  );
});

test("a helper has the yeses of the agent it works for, and cannot ask", async () => {
  const boss = await chat();
  await s.request("PUT", `/api/conversations/${boss}/tools`, {
    tools: { agent: true },
  });
  const help = async (tool: string, args: object) =>
    s.tool(boss, "agent", {
      task: `call the tool ${tool} ${JSON.stringify(args)}`,
    });
  await help("bash", { command: `echo x > ${papers}/early` });
  assert.equal(existsSync(join(papers, "early")), false);
  assert.match(
    (await help("ask_to_change", { path: papers, why: "To sort." })).text,
    /cannot ask them/,
  );
  await ask({ path: papers, why: "To sort." }, () => true, boss);
  await help("bash", { command: `echo x > ${papers}/late` });
  assert.equal(existsSync(join(papers, "late")), true);
});

test("what runs without a conversation, as a hook does, has no yes", async () => {
  const [program, args] = fenced("bash", [
    "-c",
    `echo x > ${papers}/hook; echo x > ${home}/.cache/hook; echo IT RAN`,
  ]);
  const said = execFileSync(program, args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  assert.match(said, /IT RAN/);
  assert.equal(existsSync(join(home, ".cache/hook")), true);
  assert.equal(existsSync(join(papers, "hook")), false);
});

test("a command in the background has them too", async () => {
  const at = await chat();
  const start = (name: string) =>
    s.tool(at, "bash", {
      command: `echo x > ${papers}/${name}; echo x > ${home}/.cache/${name}`,
      background: true,
    });
  const ended = (name: string) =>
    until(async () => existsSync(join(home, ".cache", name)));
  await start("before");
  await ended("before");
  assert.equal(existsSync(join(papers, "before")), false);
  await ask({ path: papers, why: "To sort." }, () => true, at);
  await start("after");
  await ended("after");
  assert.equal(existsSync(join(papers, "after")), true);
});

test("an agent that meets a place it can only read asks, and goes on by itself after a yes", async () => {
  for (const yes of [true, false]) {
    const at = await chat();
    const file = join(papers, `alone-${yes}`);
    await s.request("POST", `/api/conversations/${at}/messages`, {
      clientId: randomUUID(),
      text: `run the command: echo x > ${file}\nask for: ${papers}`,
    });
    const waiting = await until(async () =>
      (
        await s.request<Workspace>("GET", "/api/workspace")
      ).body.questions?.find(
        (item) => item.conversationId === at && item.state === "pending",
      ),
    );
    await s.request("POST", `/api/conversations/${at}/answer`, {
      callId: waiting.callId,
      answer: { outcome: "answered", value: yes },
    });
    const used = await until(async () => {
      const items = await allItems(s.core.url, s.cookie, 100, at);
      return items.at(-1)?.kind === "assistant" &&
        !(await s.workspace()).conversations.find((item) => item.id === at)
          ?.busy
        ? items.flatMap((item) =>
            item.kind === "toolResult" ? [item.name] : [],
          )
        : undefined;
    });
    assert.deepEqual(used, ["bash", "ask_to_change", ...(yes ? ["bash"] : [])]);
    assert.equal(existsSync(file), yes);
  }
});
