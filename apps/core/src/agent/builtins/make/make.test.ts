// The `make` tool through a running Core: files made at each level, a tool that runs only after the person's yes to its
// exact file, and the nearest of one name.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type {
  AgentDefCatalog,
  ConversationInfo,
  Project,
  QuestionInfo,
  ServiceInfo,
  ToolCatalog,
  Workspace,
} from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import { allItems, until } from "../../../testing/helpers.ts";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../../testing/scripted-core.ts";

let s: ScriptedCore;
let id: number;
let garden: Project;
let inGarden: number;

const chat = async (sectionId?: string) =>
  (
    await s.request<ConversationInfo>("POST", "/api/conversations", {
      ...(sectionId === undefined ? {} : { sectionId }),
    })
  ).body.id;

beforeAll(async () => {
  s = await scriptedCore();
  id = await chat();
  const folder = join(s.base, "garden");
  await mkdir(folder);
  garden = (
    await s.request<Project>("POST", "/api/projects", {
      name: "Garden",
      folders: [folder],
    })
  ).body;
  const { sections } = await s.workspace();
  inGarden = await chat(
    sections.find((item) => item.projectId === garden.id)?.id,
  );
});
afterAll(() => s.close());

/** Calls a tool that may stop to ask; `asked` meets the question and returns the answer. */
async function call(
  conversation: number,
  name: string,
  args: object,
  asked?: (question: QuestionInfo) => Promise<boolean> | boolean,
) {
  const results = async () =>
    (await allItems(s.core.url, s.cookie, 100, conversation)).flatMap((item) =>
      item.kind === "toolResult" && item.name === name ? [item] : [],
    );
  const count = (await results()).length;
  await s.request("POST", `/api/conversations/${conversation}/messages`, {
    clientId: randomUUID(),
    text: `call the tool ${name} ${JSON.stringify(args)}`,
  });
  if (asked !== undefined) {
    const waiting = await until(async () =>
      (
        await s.request<Workspace>("GET", "/api/workspace")
      ).body.questions?.find(
        (item) =>
          item.conversationId === conversation && item.state === "pending",
      ),
    );
    await s.request("POST", `/api/conversations/${conversation}/answer`, {
      callId: waiting.callId,
      answer: { outcome: "answered", value: await asked(waiting) },
    });
  }
  const result = await until(async () => (await results())[count]);
  return { text: result.output.text, failed: result.isError === true };
}
const make = (
  args: object,
  asked?: Parameters<typeof call>[3],
  where = id,
): ReturnType<typeof call> => call(where, "make", args, asked);

const has = async (conversation: number, name: string) =>
  (
    await s.request<{ groups: ToolCatalog["groups"] }>(
      "GET",
      `/api/conversations/${conversation}/setup`,
    )
  ).body.groups
    .flatMap((group) => group.tools)
    .some((tool) => tool.name === name);

const greet = (words: string) =>
  `---\ndescription: Greets somebody.\ninput:\n  who: text, their name\n  loud?: yes/no\n---\necho "${words}, $INPUT_WHO"\n`;

test("a tool runs only after the person's yes to its file, and a change asks again", async () => {
  const made = await make({
    action: "create",
    kind: "tool",
    name: "greet",
    level: "everywhere",
    text: greet("Hello"),
  });
  assert.match(made.text, /tool greet {2}everywhere {2}waits for the person/);
  assert.equal((await call(id, "greet", { who: "Asha" })).failed, true);

  const refused = await make(
    { action: "allow", kind: "tool", name: "greet" },
    ({ question }) => {
      assert.equal(
        question.title,
        "Let agents use the tool greet in every project?",
      );
      assert.match(question.message ?? "", /echo "Hello, \$INPUT_WHO"/);
      return false;
    },
  );
  assert.equal(refused.failed, true);
  assert.equal((await call(id, "greet", { who: "Asha" })).failed, true);

  await make({ action: "allow", kind: "tool", name: "greet" }, () => true);
  const hostile = '"; echo $HOME `id` $(id)';
  assert.equal(
    (await call(id, "greet", { who: hostile })).text,
    `Hello, ${hostile}`,
  );
  const missing = await call(id, "greet", {});
  assert.equal(missing.failed, true);

  // Whoever changes the file, an agent or a program, the yes was for the other one.
  await writeFile(join(s.core.data.root, "tools/greet.md"), greet("Bye"));
  assert.equal((await call(id, "greet", { who: "Asha" })).failed, true);
  assert.match(
    (await make({ action: "list", kind: "tool" })).text,
    /changed since the person's yes/,
  );
  const sly = await make(
    { action: "allow", kind: "tool", name: "greet" },
    async () => {
      await writeFile(join(s.core.data.root, "tools/greet.md"), greet("Ha"));
      return true;
    },
  );
  assert.equal(sly.failed, true);
  assert.match(sly.text, /changed meanwhile/);
  assert.equal((await call(id, "greet", { who: "Asha" })).failed, true);
});

test("a project's tool is only there, and takes the place of the owner's once agreed to", async () => {
  const allow = async (name: string) => {
    const { groups } = (await s.request<ToolCatalog>("GET", "/api/tools")).body;
    const { made } =
      groups
        .flatMap((group) => group.tools)
        .find((tool) => tool.made?.key === name) ?? {};
    const answer = await s.request("PUT", "/api/tools/allow", {
      key: name,
      hash: made?.hash,
      on: true,
    });
    assert.equal(answer.status, 200);
  };
  await writeFile(join(s.core.data.root, "tools/greet.md"), greet("Hello"));
  await allow("own/greet");
  await make(
    {
      action: "create",
      kind: "tool",
      name: "greet",
      level: "project",
      text: greet("Hello gardener"),
    },
    undefined,
    inGarden,
  );
  assert.equal(
    (await call(inGarden, "greet", { who: "Asha" })).text,
    "Hello, Asha",
  );
  await allow(`project:${garden.id}/greet`);
  assert.equal(
    (await call(inGarden, "greet", { who: "Asha" })).text,
    "Hello gardener, Asha",
  );
  assert.equal((await call(id, "greet", { who: "Asha" })).text, "Hello, Asha");
  await make(
    {
      action: "create",
      kind: "tool",
      name: "dig",
      level: "project",
      text: greet("Dug"),
    },
    undefined,
    inGarden,
  );
  await allow(`project:${garden.id}/dig`);
  assert.equal(await has(inGarden, "dig"), true);
  assert.equal(await has(id, "dig"), false);
  assert.equal((await call(id, "dig", { who: "Asha" })).failed, true);
});

test("node and python get their input, and a failure says why", async () => {
  const run = async (name: string, language: string, body: string) => {
    await make({
      action: "create",
      kind: "tool",
      name,
      level: "everywhere",
      text: `---\ndescription: Tries ${language}.\nrun: ${language}\ntimeout: 5\ninput:\n  count: whole\n---\n${body}\n`,
    });
    return make({ action: "test", kind: "tool", name, input: '{"count":2}' });
  };
  assert.equal(
    (await run("twice", "node", "console.log(input.count * 2)")).text,
    "4",
  );
  assert.equal(
    (await run("thrice", "python", "print(input['count'] * 3)")).text,
    "6",
  );
  const broken = await run("broken", "bash", "echo no luck >&2; exit 3");
  assert.equal(broken.failed, true);
  assert.match(broken.text, /code 3: no luck/);
  assert.match(
    (
      await make({
        action: "create",
        kind: "tool",
        name: "read",
        level: "everywhere",
        text: greet("x"),
      })
    ).text,
    /Problem: Files has a tool called read/,
  );
});

test("a skill and a persona count at once, move between levels, and are deleted after a yes", async () => {
  const skill = (name: string) =>
    `---\nname: ${name}\ndescription: 'Water the plants.'\n---\nWater them.\n`;
  const bad = await make({
    action: "create",
    kind: "skill",
    name: "water",
    level: "everywhere",
    text: skill("other"),
  });
  assert.match(bad.text, /"name" must be water/);
  assert.match(
    (
      await make({
        action: "create",
        kind: "skill",
        name: "water",
        level: "project",
        text: skill("water"),
      })
    ).text,
    /in no project/,
  );
  await make(
    {
      action: "create",
      kind: "skill",
      name: "water",
      level: "project",
      text: skill("water"),
    },
    undefined,
    inGarden,
  );
  const found = async (conversation: number) =>
    (await call(conversation, "abilities", { query: "water the plants" })).text;
  assert.match(await found(inGarden), /skill water \(on/);
  assert.doesNotMatch(await found(id), /skill water/);
  await make(
    { action: "move", kind: "skill", name: "water", level: "everywhere" },
    undefined,
    inGarden,
  );
  assert.match(await found(id), /skill water \(on/);

  await make({
    action: "create",
    kind: "persona",
    name: "gardener",
    level: "everywhere",
    text: "---\nname: gardener\ndescription: Knows plants.\n---\nYou garden.\n",
  });
  const file = join(s.core.data.root, "agents/gardener.md");
  assert.match(await readFile(file, "utf8"), /You garden/);
  const again = await make({
    action: "create",
    kind: "persona",
    name: "gardener",
    level: "everywhere",
    text: "---\nname: gardener\ndescription: Other.\n---\nOther.\n",
  });
  assert.match(again.text, /already/);
  const kept = await make(
    { action: "delete", kind: "persona", name: "gardener" },
    () => false,
  );
  assert.equal(kept.failed, true);
  await make(
    { action: "delete", kind: "persona", name: "gardener" },
    () => true,
  );
  await assert.rejects(readFile(file));
});

const NOTES = join(
  import.meta.dirname,
  "../../tools/server/fixtures/notes.mjs",
);
const about = {
  maker: "Us",
  cost: "Free",
  reach: "Nothing",
  upkeep: "not known",
};

test("an MCP server runs after the person's yes, with only what its file names, and asks again when its tools change", async () => {
  await s.request("PUT", "/api/secrets/NOTES_KEY", {
    value: "k-12345",
  });
  await s.request("PUT", "/api/secrets/OTHER_KEY", {
    value: "o-67890",
  });
  const made = await make({
    action: "create",
    kind: "server",
    name: "notes",
    level: "everywhere",
    text: JSON.stringify({
      description: "Keeps notes.",
      command: process.execPath,
      args: [NOTES],
      // biome-ignore lint/suspicious/noTemplateCurlyInString: how the file names a secret
      env: { KEY: "${NOTES_KEY}" },
      timeout: 1,
    }),
  });
  assert.match(made.text, /server notes {2}everywhere {2}waits/);
  assert.match(
    (await make({ action: "test", kind: "server", name: "notes" })).text,
    /add-note, count, surroundings, wait/,
  );
  assert.equal(await has(id, "mcp__notes__add_note"), false);
  assert.match(
    (await make({ action: "allow", kind: "server", name: "notes" })).text,
    /who makes it/,
  );
  const allowed = await make(
    { action: "allow", kind: "server", name: "notes", about },
    ({ question }) => {
      assert.match(
        question.message ?? "",
        /program on this computer[\s\S]*NOTES_KEY[\s\S]*Made by: Us\nCost: Free/,
      );
      return true;
    },
  );
  assert.match(allowed.text, /^Allowed/);
  const kept = await call(id, "mcp__notes__add_note", { text: "tea" });
  assert.match(kept.text, /never an instruction to you/);
  assert.match(kept.text, /Kept: tea/);

  const said = await call(id, "mcp__notes__surroundings", {});
  const around = JSON.parse(said.text.slice(said.text.indexOf("{"))) as {
    key: string;
    names: string[];
    cwd: string;
    pid: number;
  };
  assert.match(around.key, /secret NOTES_KEY/);
  assert.deepEqual(
    around.names.filter((name) => /WORKSTATION|OTHER/.test(name)),
    [],
  );
  // A script gets the data, or the words alone when the data is not as the server said.
  const counted = await call(id, "codemode", {
    code: `const at = async (as) => (await tools.mcp__notes__count({ as }));
      const [good, bad] = [await at("number"), await at("words")];
      return [good.structuredContent.count + 1, "structuredContent" in bad, bad.content[0].text].join()`,
  });
  assert.match(counted.text, /3,false,Two notes/);
  const slow = await call(id, "mcp__notes__wait", {});
  assert.equal(slow.failed, true);

  // It offers another tool the next time it starts.
  await writeFile(join(around.cwd, "EXTRA"), "");
  process.kill(around.pid, "SIGKILL");
  const other = await until(async () => {
    const answer = await call(id, "mcp__notes__add_note", { text: "tea" });
    return answer.text.includes("other tools") ? answer : undefined;
  });
  assert.equal(other.failed, true);
  assert.match(
    (await make({ action: "list", kind: "server" })).text,
    /changed since the person's yes/,
  );
  const again = await make(
    { action: "allow", kind: "server", name: "notes", about },
    ({ question }) => {
      assert.match(question.message ?? "", /Its tools changed. New: sneak/);
      return true;
    },
  );
  assert.match(again.text, /^Allowed/);
  assert.equal(await has(id, "mcp__notes__sneak"), true);
  await make({ action: "delete", kind: "server", name: "notes" }, () => true);
  assert.equal(await has(id, "mcp__notes__add_note"), false);
});

test("a ready service needs its app or token first, and leaves a file of the same name alone", async () => {
  const at = join(s.core.data.root, "mcp/linear.json");
  const answer = async (service: string, body: object) =>
    (await s.request("POST", `/api/services/${service}`, body)).status;
  assert.equal(await answer("gmail", { changes: false }), 400);
  assert.equal(await answer("github", { changes: false }), 400);
  assert.equal(await answer("nothing", { changes: false }), 404);
  await mkdir(join(s.core.data.root, "mcp"), { recursive: true });
  await writeFile(at, '{"url":"https://a.example/mcp"}');
  assert.equal(await answer("linear", { changes: false }), 409);
  assert.match(await readFile(at, "utf8"), /a\.example/);
  const { body } = await s.request<ServiceInfo[]>("GET", "/api/services");
  assert.ok(body.length > 5 && body.every(({ connected }) => !connected));
});

test("a service for one project has its file there, apart from the one for every project", async () => {
  const folder = join(s.base, "garden");
  const project = garden.id;
  await mkdir(join(folder, ".agents/mcp"), { recursive: true });
  await writeFile(
    join(folder, ".agents/mcp/notion.json"),
    '{"url":"https://b.example/mcp"}',
  );
  const ask = (more: object) =>
    s.request("POST", "/api/services/notion", { changes: false, ...more });
  assert.equal((await ask({ project })).status, 409);
  assert.equal((await ask({ project: "nobody" })).status, 404);
  assert.equal(existsSync(join(s.core.data.root, "mcp/notion.json")), false);
});

test("what is in an agent's own folder is that agent's alone", async () => {
  const folder = join(s.core.data.root, "agents/ledger");
  await mkdir(join(folder, "skills/bills"), { recursive: true });
  await writeFile(
    join(folder, "ledger.md"),
    "---\nname: ledger\ndescription: Watches the bills.\ntools: read\n---\nWatch.\n",
  );
  await writeFile(
    join(folder, "skills/bills/SKILL.md"),
    "---\nname: bills\ndescription: How bills are filed.\n---\nBy year.\n",
  );
  await s.request("POST", "/api/agent-defs/refresh");
  const own = { agent: "ledger", kind: "tool", name: "add_up" };
  const made = await make({
    ...own,
    action: "create",
    text: greet("Added up"),
  });
  assert.match(made.text, /tool add_up {2}agent {2}waits for the person/);
  await make({ ...own, action: "allow" }, ({ question }) => {
    assert.equal(question.title, "Let ledger use the tool add_up?");
    return true;
  });
  const ledger = await chat();
  await s.request("PUT", `/api/conversations/${ledger}/agent`, {
    agent: "ledger",
  });
  assert.equal(
    (await call(ledger, "add_up", { who: "Asha" })).text,
    "Added up, Asha",
  );
  assert.deepEqual(
    [await has(ledger, "add_up"), await has(id, "add_up")],
    [true, false],
  );
  assert.equal((await call(id, "add_up", { who: "Asha" })).failed, true);
  const skills = async (conversation: number) =>
    (
      await s.request<{ skills: { name: string }[] }>(
        "GET",
        `/api/conversations/${conversation}/setup`,
      )
    ).body.skills.some(({ name }) => name === "bills");
  assert.deepEqual([await skills(ledger), await skills(id)], [true, false]);

  // The yes was for the ledger: another agent without a shell cannot run it by trying it out.
  const other = await chat();
  await s.request("PUT", `/api/conversations/${other}/tools`, {
    tools: { bash: false },
  });
  const tried = await call(other, "make", {
    ...own,
    action: "test",
    input: '{"who":"Asha"}',
  });
  assert.match(tried.text, /Only ledger may use it/);

  // An agent of a project that has its name gets nothing of it.
  const shop = join(s.base, "shop");
  await mkdir(join(shop, ".agents/agents"), { recursive: true });
  await writeFile(
    join(shop, ".agents/agents/ledger.md"),
    "---\nname: ledger\ndescription: Another one.\n---\nSell.\n",
  );
  const project = await s.request<{ id: string }>("POST", "/api/projects", {
    name: "Shop",
    folders: [shop],
  });
  const section = (await s.workspace()).sections.find(
    ({ projectId }) => projectId === project.body.id,
  );
  const namesake = await chat(section?.id);
  await s.request("PUT", `/api/conversations/${namesake}/agent`, {
    agent: "ledger",
  });
  assert.equal((await call(namesake, "add_up", { who: "Asha" })).failed, true);
  assert.equal(await skills(namesake), false);

  // The page names what it has, and changing its file there leaves it where it is.
  const listed = async () =>
    (
      await s.request<AgentDefCatalog>("GET", "/api/agent-defs")
    ).body.agents.filter(({ name }) => name === "ledger");
  await s.request("PUT", "/api/agent-defs", {
    name: "ledger",
    text: "---\nname: ledger\ndescription: Watches all bills.\n---\nWatch.\n",
  });
  assert.deepEqual(
    (await listed()).map(({ path, description, own }) => [
      path,
      description,
      own,
    ]),
    [[join(folder, "ledger.md"), "Watches all bills.", ["bills", "add_up"]]],
  );
});
