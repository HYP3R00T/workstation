// Background commands through a running Core: started by an agent, shown with Stop, read, and reported when they end.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Item, Page, Project, Workspace } from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import { until } from "../../../testing/helpers.ts";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../../testing/scripted-core.ts";

let s: ScriptedCore;
let id: number;
beforeAll(async () => {
  s = await scriptedCore();
  id = await chat(s);
});
afterAll(() => s.close());

/** A conversation in a project, so it has a folder to run commands in. */
async function chat(core: ScriptedCore) {
  const folder = join(core.base, "project");
  await mkdir(folder, { recursive: true });
  const project = (
    await core.request<Project>("POST", "/api/projects", {
      name: "Shell",
      folders: [folder],
    })
  ).body;
  const section = (
    await core.request<Workspace>("GET", "/api/workspace")
  ).body.sections.find((item) => item.projectId === project.id);
  return (
    await core.request<{ id: number }>("POST", "/api/conversations", {
      sectionId: section?.id,
    })
  ).body.id;
}

const items = async (core = s, of = id): Promise<Item[]> =>
  (
    await core.request<Page>(
      "GET",
      `/api/conversations/${of}/messages?limit=100`,
    )
  ).body.items;

const tasks = async (core = s) =>
  (
    (await core.request<Workspace>("GET", "/api/workspace")).body.tasks ?? []
  ).filter((task) => task.kind === "workstation.command");

const background = async (command: string, core = s, of = id) => {
  const { text } = await core.tool(of, "bash", { command, background: true });
  const found = /command (\d+)/.exec(text)?.[1];
  assert.ok(found, text);
  return Number(found);
};

test("a foreground command keeps its exit code, and what it leaves running ends with it", async () => {
  const failed = await s.tool(id, "bash", { command: "echo no; exit 4" });
  assert.equal(failed.isError, true);
  assert.match(failed.text, /no/);
  const left = await s.tool(id, "bash", {
    command: "sleep 60 >/dev/null 2>&1 & echo $!",
  });
  const pid = Number(left.text.trim());
  assert.ok(pid > 0, left.text);
  await until(() => {
    try {
      process.kill(pid, 0);
      return undefined;
    } catch {
      return true;
    }
  });
});

test("a background command is shown, read, and tells its agent when it ends", async () => {
  const command = await background("echo one; sleep 1.5; echo two");
  const shown = await until(async () =>
    (await tasks()).find((task) => task.id === command),
  );
  assert.equal(shown.about, "echo one; sleep 1.5; echo two");
  assert.equal(shown.background, true);
  const read = await s.tool(id, "commands", { action: "read", id: command });
  assert.match(read.text, /running for/);
  assert.match(read.text, /one/);
  const told = await until(async () =>
    (await items()).find(
      (item) =>
        item.kind === "user" &&
        item.text.text.startsWith(`Background command ${command} ended`),
    ),
  );
  assert.ok(told.kind === "user");
  assert.equal(told.from?.source.kind, "system");
  assert.match(told.text.text, /exit code 0/);
  assert.match(told.text.text, /two/);
  assert.deepEqual(await tasks(), []);
});

test("Stop in Activity ends it, and nobody is told", async () => {
  const command = await background("echo $$; sleep 60");
  await until(async () => (await tasks())[0]);
  const count = (await items()).length;
  await s.request("POST", `/api/tasks/${command}/stop`);
  await until(async () => ((await tasks()).length === 0 ? true : undefined));
  const list = await s.tool(id, "commands", { action: "list" });
  assert.match(list.text, new RegExp(`${command} {2}was stopped`));
  // Only the list call itself was added.
  assert.ok(
    (await items())
      .slice(count)
      .every(
        (item) =>
          item.kind !== "user" || !item.text.text.startsWith("Background"),
      ),
  );
});

test("a restart ends it, says so, and does not start it again", async () => {
  const home = join(s.base, "second");
  const options = { home, data: join(home, "own") };
  const first = await scriptedCore(options);
  const of = await chat(first);
  const command = await background("echo run >> runs; sleep 60", first, of);
  await until(async () => (await tasks(first))[0]);
  // It is listed before its shell has done anything.
  const runs = join(first.base, "project", "runs");
  await until(async () => (existsSync(runs) ? true : undefined));
  await first.core.close();
  const again = await scriptedCore(options);
  try {
    await until(async () =>
      (await tasks(again)).length === 0 ? true : undefined,
    );
    const { text } = await again.tool(of, "commands", { action: "list" });
    assert.match(text, new RegExp(`${command} {2}ended when Workstation`));
    assert.equal(await readFile(runs, "utf8"), "run\n");
    assert.ok(
      (await items(again, of)).every(
        (item) =>
          item.kind !== "user" || !item.text.text.startsWith("Background"),
      ),
    );
  } finally {
    await again.close();
    await first.close().catch(() => {});
  }
});

test("a command it does not have is refused", async () => {
  const other = await s.tool(id, "commands", { action: "read", id: 99999 });
  assert.equal(other.isError, true);
});
