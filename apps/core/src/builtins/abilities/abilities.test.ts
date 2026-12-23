// Finding abilities by their cards, and the rarely used tools an agent loads with tool search.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { searchCatalog } from "../../engine/codemode-discovery.ts";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../testing/scripted-core.ts";
import { createToolCatalog } from "../../tools/catalog.ts";

let s: ScriptedCore;
let home: string;
before(async () => {
  home = await mkdtemp(join(tmpdir(), "ws-abilities-"));
  const folder = join(home, "skills", "invoices");
  await mkdir(folder, { recursive: true });
  await writeFile(
    join(folder, "SKILL.md"),
    "---\nname: invoices\ndescription: Write an invoice.\nwhen-to-use: Billing a customer for finished work.\nwhen-not-to-use: Quotes and estimates.\ngoes-with: read, write\n---\n\nWrite it.\n",
  );
  s = await scriptedCore({ adminMode: "full", data: home });
});
after(async () => {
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
  assert.match(tool.text, /^tool schedule \(on\)/);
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
  admin_cleanup: ["clean up old conversations", "tidy conversations"],
  admin_usage: ["token usage", "how much did we spend"],
  admin_review: ["review my notes", "notes proposed for approval"],
  admin_dev: ["run the dev preview", "try a change to Workstation"],
  admin_merge: ["merge dev into main", "pull request for committed work"],
  find_mcp_servers: ["connect github over mcp", "find an mcp server"],
  make: [
    "create a skill",
    "write a custom tool",
    "make a persona",
    "move a tool to every project",
  ],
  hooks: ["write a hook", "do something before every tool runs"],
  trace: ["why was the last run slow", "steps of a run with tokens"],
  list_models: ["which models can I use", "list models and prices"],
  browser: ["open a page in the browser", "fill in a form on a website"],
  studio_screen: ["look at a studio's screen", "picture of the studio"],
  search_conversations: ["find what we decided earlier"],
  show_card: ["show a chart"],
  widgets: ["show the weather on Home", "add a widget to the project page"],
};

test("tool search finds every rarely used tool, by its name and by the job", () => {
  const rare = createToolCatalog()
    .groups.flatMap((group) => group.registrations)
    .filter((tool) => tool.deferred === true);
  assert.deepEqual(
    rare.map((tool) => tool.name).sort(),
    Object.keys(ASKS).sort(),
  );
  const tools = rare.map((tool) => ({
    name: tool.name,
    description: tool.description,
    inputSchema: tool.parameters as never,
  }));
  const missed = Object.entries(ASKS).flatMap(([name, asks]) =>
    [name, ...asks].filter(
      (ask) =>
        !searchCatalog({ tools, namespaces: [] }, ask, 8).some(
          (found) => found.name === name,
        ),
    ),
  );
  assert.deepEqual(missed, []);
});

test("with tool search on, a rarely used tool is loaded before its first use; off, it is sent", async () => {
  const id = await chat();
  assert.equal((await s.tool(id, "trace", { action: "runs" })).isError, false);
  const search = (on: boolean) =>
    s.request("PUT", `/api/conversations/${id}/tools`, {
      tools: { tool_search: on },
    });
  await search(true);
  const early = await s.tool(id, "trace", { action: "runs" });
  assert.equal(early.isError, true);
  assert.match(early.text, /not available/);
  const found = await s.tool(id, "tool_search", { query: "steps of a run" });
  assert.match(found.text, /trace/);
  assert.equal((await s.tool(id, "trace", { action: "runs" })).isError, false);
  await search(false);
  assert.equal(
    (await s.tool(id, "list_models", { kind: "chat" })).isError,
    false,
  );
});
