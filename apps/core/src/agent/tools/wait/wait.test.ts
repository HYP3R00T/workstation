// The `wait` tool through a running Core: what ends a wait, and that it goes on over a restart.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Item, Page, Project, Workspace } from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import { until } from "../../../testing/helpers.ts";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../../testing/scripted-core.ts";

let s: ScriptedCore;
let folder: string;
beforeAll(async () => {
  s = await scriptedCore();
  folder = join(s.base, "project");
  await mkdir(join(folder, "in"), { recursive: true });
});
afterAll(() => s.close());

/** A new conversation in the project's folder. */
async function chat(core: ScriptedCore) {
  const { projects } = (await core.request<Workspace>("GET", "/api/workspace"))
    .body;
  const project =
    projects.find((item) => item.name === "Wait") ??
    (
      await core.request<Project>("POST", "/api/projects", {
        name: "Wait",
        folders: [folder],
      })
    ).body;
  const { sections } = (await core.request<Workspace>("GET", "/api/workspace"))
    .body;
  return (
    await core.request<{ id: number }>("POST", "/api/conversations", {
      sectionId: sections.find((item) => item.projectId === project.id)?.id,
    })
  ).body.id;
}

const send = (
  core: ScriptedCore,
  id: number,
  text: string,
  mode?: "steer" | "followUp",
) =>
  core.request("POST", `/api/conversations/${id}/messages`, {
    clientId: randomUUID(),
    text,
    mode,
  });

const waiting = (core: ScriptedCore, id: number) =>
  until(async () =>
    (await core.request<Workspace>("GET", "/api/workspace")).body.tasks?.find(
      (task) =>
        task.conversationId === id &&
        task.signals?.includes("workstation.wake"),
    ),
  );

/** Has the agent wait, and returns what ends it once `then` was done while it sleeps. */
async function wait(
  id: number,
  args: Record<string, unknown>,
  then?: () => Promise<unknown>,
) {
  await send(s, id, `call the tool wait ${JSON.stringify(args)}`);
  if (then !== undefined) {
    await waiting(s, id);
    await then();
  }
  return result(s, id);
}

const result = async (core: ScriptedCore, id: number) => {
  const found = await until(async () =>
    (
      await core.request<Page>(
        "GET",
        `/api/conversations/${id}/messages?limit=100`,
      )
    ).body.items.findLast(
      (item): item is Extract<Item, { kind: "toolResult" }> =>
        item.kind === "toolResult" && item.name === "wait",
    ),
  );
  return found.output.text;
};

test("a file that changes ends the wait, and is named", async () => {
  const text = await wait(await chat(s), { path: "in" }, async () => {
    await writeFile(join(folder, "in", ".hidden"), "x");
    await writeFile(join(folder, "in", "new.txt"), "x");
  });
  assert.match(text, /in changed:\nnew\.txt$/);
});

test("the time and a message end it too", async () => {
  const started = Date.now();
  assert.equal(await wait(await chat(s), { seconds: 1 }), "The time came.");
  assert.ok(Date.now() - started >= 1000);
  // It says when the message is there to read: one that is not sent into the turn waits for its end.
  for (const [mode, when] of [
    ["steer", /^A message arrived\. You see it next/],
    ["followUp", /^A message arrived\. You see it once your turn ends/],
  ] as const) {
    const id = await chat(s);
    const text = await wait(id, { path: "in", seconds: 60 }, () =>
      send(s, id, "reply with: hello", mode),
    );
    assert.match(text, when);
  }
});

test("a command that ends wakes the waiting agent, without a message of its own", async () => {
  const id = await chat(s);
  const { text } = await s.tool(id, "bash", {
    command: "sleep 1; exit 2",
    background: true,
  });
  const command = Number(/command (\d+)/.exec(text)?.[1]);
  assert.match(
    await wait(id, { command }),
    new RegExp(`^Command ${command} ended with exit code 2`),
  );
  const { items } = (
    await s.request<Page>("GET", `/api/conversations/${id}/messages?limit=100`)
  ).body;
  assert.ok(
    items.every(
      (item) => item.kind !== "user" || !item.text.text.startsWith("Backgr"),
    ),
  );
});

test("a wait that cannot be is refused", async () => {
  const id = await chat(s);
  assert.match(await wait(id, { command: 99999 }), /No such command/);
  assert.match(
    await wait(await chat(s), { until: "2020-01-01 10:00" }),
    /in the future/,
  );
});

test("it goes on after a restart, and sees what changed meanwhile", async () => {
  const home = join(s.base, "second");
  const options = { home, data: join(home, "own") };
  const first = await scriptedCore(options);
  const [during, later] = [await chat(first), await chat(first)];
  for (const [id, path] of [
    [during, "during.txt"],
    [later, "later.txt"],
  ] as const) {
    await send(first, id, `call the tool wait ${JSON.stringify({ path })}`);
    await waiting(first, id);
  }
  // A turn that only waits does not hold up a restart.
  assert.deepEqual(await first.core.drain(5000), []);
  await first.core.close();
  await writeFile(join(folder, "during.txt"), "x");
  const again = await scriptedCore(options);
  try {
    assert.match(await result(again, during), /during\.txt changed/);
    await waiting(again, later);
    await writeFile(join(folder, "later.txt"), "x");
    assert.match(await result(again, later), /later\.txt changed/);
  } finally {
    await again.close();
    await first.close().catch(() => {});
  }
});
