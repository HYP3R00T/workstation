// One thing by the same name at every level: the nearest is the one, for skills, personas and hooks alike, and each can
// be off everywhere and on in one project, or the other way round.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type {
  AgentDefCatalog,
  ConversationInfo,
  ConversationSetup,
  HookList,
  Project,
  SkillCatalog,
} from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import { until } from "../../testing/helpers.ts";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../testing/scripted-core.ts";

let home: string;
let s: ScriptedCore;
let one: { project: Project; folder: string };
let two: { project: Project; folder: string };
beforeAll(async () => {
  home = await mkdtemp(join(tmpdir(), "ws-levels-"));
  s = await scriptedCore({ userHome: home });
  one = await project("One");
  two = await project("Two");
});
afterAll(async () => {
  await s.close();
  await rm(home, { recursive: true, force: true });
});

async function project(name: string) {
  const folder = join(s.base, name);
  await mkdir(folder, { recursive: true });
  const { body } = await s.request<Project>("POST", "/api/projects", {
    name,
    folders: [folder],
  });
  return { project: body, folder };
}

const write = async (path: string, text: string) => {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text);
};
const skill = (from: string) =>
  `---\nname: same\ndescription: From ${from}.\n---\nDo it.\n`;

const skills = async (id?: string) =>
  (
    await s.request<SkillCatalog>(
      "GET",
      `/api/skills${id === undefined ? "" : `?project=${id}`}`,
    )
  ).body.skills;
const personas = async (id?: string) =>
  (
    await s.request<AgentDefCatalog>(
      "GET",
      `/api/agent-defs${id === undefined ? "" : `?project=${id}`}`,
    )
  ).body.agents;
const refresh = async () => {
  await s.request("POST", "/api/skills/refresh");
  await s.request("POST", "/api/agent-defs/refresh");
};
const winner = <T extends { name: string; status: string }>(all: T[]) =>
  all.find((item) => item.name === "same" && item.status === "ok");

/** What the hooks say when a message is sent in the project; they stop it, so nothing else happens. */
async function hears(id: string): Promise<string> {
  const sectionId = (await s.workspace()).sections.find(
    (item) => item.projectId === id,
  )?.id;
  const { body } = await s.request<{ error?: string }>(
    "POST",
    "/api/conversations",
    { sectionId, message: { clientId: randomUUID(), text: "reply with: ok" } },
  );
  return body.error ?? "";
}
const says = (text: string) =>
  `---\non: before-prompt\ndo: command\n---\necho '{"stop": "${text}"}'\n`;

const hooks = async (id?: string) =>
  (
    await s.request<HookList>(
      "GET",
      `/api/hooks${id === undefined ? "" : `?project=${id}`}`,
    )
  ).body.hooks;
async function turn(key: string, on: boolean | null, projectId?: string) {
  // A file just written shows at the next look, two seconds later at most.
  const hash = await until(
    async () => (await hooks(projectId)).find((item) => item.key === key)?.hash,
    10_000,
    key,
  );
  const { status, body } = await s.request("PUT", "/api/hooks/switch", {
    key,
    hash,
    on,
    ...(projectId === undefined ? {} : { project: projectId }),
  });
  assert.equal(status, 200, JSON.stringify(body));
}

test("the nearest of a name is the one: project, then the owner's folder, then ~/.agents", async () => {
  const owner = s.core.data.root;
  await write(join(owner, "skills/same/SKILL.md"), skill("the owner"));
  await write(join(owner, "agents/same.md"), skill("the owner"));
  const shared = join(home, ".agents");
  await write(join(shared, "skills/same/SKILL.md"), skill("the home folder"));
  await write(join(shared, "agents/same.md"), skill("the home folder"));
  const near = (kind: string) => join(one.folder, ".agents", kind);
  await write(join(near("skills"), "same/SKILL.md"), skill("One"));
  await write(join(near("agents"), "same.md"), skill("One"));
  await refresh();
  for (const read of [skills, personas]) {
    const inOne = await read(one.project.id);
    assert.equal(
      winner<(typeof inOne)[number]>(inOne)?.description,
      "From One.",
    );
    const replaced = inOne.find((item) => item.status === "shadowed");
    assert.equal(replaced?.description, "From the owner.");
    assert.equal(inOne.filter((item) => item.status === "shadowed").length, 2);
    assert.ok(replaced?.shadowedBy?.startsWith(one.folder));
    const inTwo = await read(two.project.id);
    assert.equal(
      winner<(typeof inTwo)[number]>(inTwo)?.description,
      "From the owner.",
    );
  }
});

test("off everywhere and on in one project, and the reverse", async () => {
  await rm(join(one.folder, ".agents"), { recursive: true });
  await refresh();
  for (const [kind, path, read] of [
    ["skills", "/api/skills", skills],
    ["agents", "/api/agent-defs/switches", personas],
  ] as const) {
    const on = async (id?: string) => {
      const all = await read(id);
      return winner<(typeof all)[number]>(all)?.enabled;
    };
    const set = (value: boolean | null, id?: string) =>
      s.request(
        "PUT",
        id === undefined ? path : `/api/projects/${id}/${kind}`,
        { [kind]: { same: value } },
      );
    await set(false);
    await set(true, one.project.id);
    assert.deepEqual(
      [await on(), await on(one.project.id), await on(two.project.id)],
      [false, true, false],
      kind,
    );
    await set(true);
    await set(false, one.project.id);
    assert.deepEqual(
      [await on(), await on(one.project.id), await on(two.project.id)],
      [true, false, true],
      kind,
    );
  }
});

test("a tool that is off for a project is off for its Lead too, until the Lead has a switch of its own", async () => {
  const lead = async (id: string) =>
    (
      await s.request<ConversationInfo>(
        "POST",
        `/api/projects/${id}/coordinator`,
        {},
      )
    ).body.id;
  const [inOne, inTwo] = [
    await lead(one.project.id),
    await lead(two.project.id),
  ];
  const on = async (id: number, name: string) =>
    (
      await s.request<ConversationSetup>(
        "GET",
        `/api/conversations/${id}/setup`,
      )
    ).body.groups
      .flatMap(({ tools }) => tools)
      .find((tool) => tool.name === name)?.enabled;
  const set = (path: string, tools: Record<string, boolean | null>) =>
    s.request("PUT", `/api/${path}/tools`, { tools });
  const project = `projects/${one.project.id}`;
  const runs = async (id: number) =>
    (await s.tool(id, "bash", { command: "echo it ran" })).text;
  assert.match(await runs(inOne), /it ran/);
  await set(project, { bash: false, agent: false, write: true });
  assert.deepEqual(
    [await on(inOne, "bash"), await on(inOne, "agent")],
    [false, false],
  );
  assert.doesNotMatch(await runs(inOne), /it ran/);
  assert.equal(await on(inTwo, "bash"), true);
  // It hands editing out, so the project's yes to that is for the others.
  assert.equal(await on(inOne, "write"), false);
  await set(`conversations/${inOne}`, { bash: true });
  assert.equal(await on(inOne, "bash"), true);
  await set(`conversations/${inOne}`, { bash: null });
  await set(project, { bash: null, agent: null, write: null });
  assert.equal(await on(inOne, "bash"), true);
});

test("a hook of the owner's can run in one project only, or in all but one", async () => {
  await write(join(s.core.data.hooks, "say.md"), says("the owner says hi"));
  const state = async (id?: string) =>
    (await hooks(id)).find((item) => item.key === "own/say")?.state;
  // Agreed to for One: it is on there and nowhere else.
  await turn("own/say", true, one.project.id);
  assert.deepEqual(
    [await state(), await state(one.project.id), await state(two.project.id)],
    ["off", "on", "off"],
  );
  assert.match(await hears(one.project.id), /the owner says hi/);
  assert.doesNotMatch(await hears(two.project.id), /the owner says hi/);
  // Everywhere, and not in One.
  await turn("own/say", true);
  await turn("own/say", false, one.project.id);
  assert.deepEqual(
    [await state(), await state(one.project.id), await state(two.project.id)],
    ["on", "off", "on"],
  );
  assert.doesNotMatch(await hears(one.project.id), /the owner says hi/);
  assert.match(await hears(two.project.id), /the owner says hi/);
  await turn("own/say", null, one.project.id);
  assert.equal(await state(one.project.id), "on");
});

test("a project's hook of the same name takes its place there, once it is agreed to", async () => {
  await write(join(one.folder, ".agents/hooks/say.md"), says("One says hi"));
  const key = `project:${one.project.id}/say`;
  // It came with the project: it does not run, and does not stop the owner's.
  let said = await hears(one.project.id);
  assert.match(said, /the owner says hi/);
  assert.doesNotMatch(said, /One says hi/);
  await turn(key, true, one.project.id);
  said = await hears(one.project.id);
  assert.match(said, /One says hi/);
  assert.doesNotMatch(said, /the owner says hi/);
  const own = (await hooks(one.project.id)).find(
    (item) => item.key === "own/say",
  );
  assert.ok(own?.replacedBy?.startsWith(one.folder));
  assert.match(await hears(two.project.id), /the owner says hi/);
  // Changed, it needs a new yes, and the owner's runs again meanwhile.
  await write(
    join(one.folder, ".agents/hooks/say.md"),
    says("One says something else"),
  );
  await new Promise((resolve) => setTimeout(resolve, 2_100));
  said = await hears(one.project.id);
  assert.doesNotMatch(said, /One says/);
  assert.match(said, /the owner says hi/);
});

test("a studio's folder has skills, personas and hooks for work in it alone", async () => {
  await write(join(two.folder, "studio.json"), "{}");
  await write(
    join(two.folder, "skills/only/SKILL.md"),
    skill("Two").replace("same", "only"),
  );
  await write(
    join(two.folder, "agents/only.md"),
    skill("Two").replace("same", "only"),
  );
  await write(join(two.folder, "hooks/only.md"), says("Two says hi"));
  await refresh();
  const has = (all: readonly { name: string }[]) =>
    all.some((item) => item.name === "only");
  for (const read of [skills, personas, hooks])
    assert.deepEqual(
      [has(await read(two.project.id)), has(await read(one.project.id))],
      [true, false],
    );
  await turn("own/say", false);
  await turn(`project:${two.project.id}/only`, true);
  assert.match(await hears(two.project.id), /Two says hi/);
  assert.doesNotMatch(await hears(one.project.id), /Two says hi/);
});
