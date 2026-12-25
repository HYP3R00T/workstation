// Finding abilities by their cards, and the rarely used tools an agent loads with the search.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Item } from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import { allItems, until } from "../../testing/helpers.ts";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../testing/scripted-core.ts";
import { createToolCatalog } from "../../tools/catalog.ts";
import { admin } from "../admin/ops.ts";
import { findAbilities } from "./tool.ts";

let s: ScriptedCore;
let home: string;
beforeAll(async () => {
  home = await mkdtemp(join(tmpdir(), "ws-abilities-"));
  const folder = join(home, "skills", "invoices");
  await mkdir(folder, { recursive: true });
  await writeFile(
    join(folder, "SKILL.md"),
    "---\nname: invoices\ndescription: Write an invoice.\nwhen-to-use: Billing a customer for finished work.\nwhen-not-to-use: Quotes and estimates.\ngoes-with: read, write\n---\n\nWrite it.\n",
  );
  s = await scriptedCore({ adminMode: "full", data: home });
});
afterAll(async () => {
  await s.close();
  await rm(home, { recursive: true, force: true });
});

const chat = async () =>
  (await s.request<{ id: number }>("POST", "/api/conversations", {})).body.id;

test("an agent finds a tool or a skill by the job, with its card", async () => {
  const id = await chat();
  const skill = await s.tool(id, "abilities", {
    query: "billing a customer",
  });
  assert.match(skill.text, /^skill invoices \(on, read .*SKILL\.md\)/);
  assert.match(skill.text, /Not for: Quotes and estimates\./);
  assert.match(skill.text, /Goes well with: read, write/);
  const tool = await s.tool(id, "abilities", {
    query: "do something later on a repeat",
  });
  assert.match(tool.text, /^tool schedule \(loaded/);
  const none = await s.tool(id, "abilities", { query: "zzqx" });
  assert.match(none.text, /Nothing here is made for that/);
});

/** Ways an agent may ask for each tool that is kept out of the prompt. */
const ASKS: Record<string, string[]> = {
  switch_ability: [
    "switch on a skill that is off",
    "enable a tool",
    "turn off a hook",
  ],
  ask_secret: [
    "ask for an API key",
    "I need a password",
    "get a token from the person",
  ],
  start_afresh: ["clear my context", "handoff note"],
  admin_rename: [
    "admin_rename",
    "rename a conversation",
    "change the name of a section",
  ],
  admin_delete: [
    "delete a project",
    "remove an old conversation",
    "admin_delete",
  ],
  admin_update_project: [
    "change a project's folders",
    "project instructions",
    "update project settings",
  ],
  admin_get_settings: ["read the settings", "what is the current setting"],
  admin_set_setting: ["change a setting", "set a preference"],
  admin_update_coordinator: [
    "change the coordinator's instructions",
    "update my persona",
  ],
  admin_forget: ["forget a note", "remove a line from my notes"],
  admin_open: [
    "open my notes in the editor",
    "let the owner edit my notes file",
  ],
  admin_cleanup: ["clean up old conversations", "tidy conversations"],
  admin_usage: ["token usage", "how much did we spend"],
  admin_review: [
    "review my notes",
    "notes proposed for approval",
    "undo a learned change",
  ],
  admin_dev: ["start Workstation Dev", "try a change to Workstation"],
  admin_merge: ["merge dev into main", "pull request for committed work"],
  admin_release: [
    "release the dev version as stable",
    "publish a stable version",
  ],
  find_mcp_servers: ["connect github over mcp", "find an mcp server"],
  make: [
    "create a skill",
    "write a custom tool",
    "make a persona",
    "move a tool to every project",
  ],
  hooks: ["write a hook", "do something before every tool runs"],
  trace: ["why was the last run slow", "steps of a run with tokens"],
  schedule: ["remind me tomorrow", "run this every morning"],
  studios: [
    "make a studio",
    "open a studio's screen",
    "build an app",
    "install an add-on from a link",
  ],
  generate_image: ["draw a picture", "make an image"],
  run_there: ["run the tests on another computer", "compile this on my server"],
  make_video: ["make a video clip", "film a scene from a picture"],
  speak: ["read a text aloud", "narration for a video"],
  transcribe: ["write down a call", "turn a recording into text"],
  list_models: ["which models can I use", "list models and prices"],
  browser: ["open a page in the browser", "fill in a form on a website"],
  studio_screen: ["look at a studio's screen", "picture of the studio"],
  search_conversations: ["find what we decided earlier"],
  show_card: ["show a chart"],
  widgets: ["show the weather on Home", "add a widget to the project page"],
};

test("the search finds every rarely used tool among all there is, by its name and by the job", async () => {
  const rare = createToolCatalog()
    .groups.flatMap((group) => group.registrations)
    .filter((tool) => tool.deferred === true);
  assert.deepEqual(
    rare.map((tool) => tool.name).sort(),
    Object.keys(ASKS).sort(),
  );
  assert.ok(admin.ops);
  const { coordinator } = await s.workspace();
  const asks = Object.entries(ASKS).flatMap(([name, asks]) =>
    [name, ...asks].map((ask) => ({ name, ask })),
  );
  const found = await findAbilities(
    admin.ops,
    coordinator,
    new Map(rare.map((tool) => [tool.name, tool])),
    asks.map(({ ask }) => ask),
  );
  const missed = asks
    .filter(({ name }, at) => found[at]?.includes(name) !== true)
    .map(({ name, ask }) => `${name}: ${ask}`);
  assert.deepEqual(missed, []);
});

test("a rarely used tool is loaded before its first use; without the search it is sent", async () => {
  const id = await chat();
  const trace = async (words: string) => {
    const before = (await results(id)).length;
    await s.request("POST", `/api/conversations/${id}/messages`, {
      clientId: randomUUID(),
      text: `${words} call the tool trace {"action":"runs"}`,
    });
    return until(async () => (await results(id))[before]);
  };
  const early = await trace("without looking");
  assert.equal(early.isError, true);
  const found = await s.tool(id, "abilities", { query: "steps of a run" });
  assert.match(
    found.text,
    /^tool trace \(loaded, use it from your next step\)/m,
  );
  assert.notEqual((await trace("without looking")).isError, true);
  await s.request("PUT", `/api/conversations/${id}/tools`, {
    tools: { abilities: false },
  });
  assert.equal(
    (await s.tool(id, "list_models", { kind: "chat" })).isError,
    false,
  );
});

/** What `trace` answered so far. */
const results = async (id: number) =>
  (await allItems(s.core.url, s.cookie, 100, id)).filter(
    (item) => item.kind === "toolResult" && item.name === "trace",
  ) as Extract<Item, { kind: "toolResult" }>[];
