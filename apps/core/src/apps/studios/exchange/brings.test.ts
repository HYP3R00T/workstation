// What a studio brings beside its code, in a running Core: it shows up in its places with the studio's name while the
// studio is on, waits for the owner where it could act by itself, and goes when the studio is switched off.
import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type {
  AgentDefCatalog,
  HookList,
  ProviderState,
  ScheduleList,
  SkillCatalog,
  StudioInfo,
  StudioList,
} from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import { silentLogger } from "../../../base/logging/logger.ts";
import { type RunningCore, startCore } from "../../../core.ts";
import { client, signIn } from "../../../testing/helpers.ts";
import { readStudio } from "../manifest.ts";

const FIXTURE = fileURLToPath(new URL("../fixtures/addon", import.meta.url));

let base: string;
let folder: string;
let core: RunningCore;
let cookie: string;
const request = client(() => ({ url: core.url, cookie }));
const read = async <T>(path: string) => (await request<T>("GET", path)).body;
const start = async () => {
  core = await startCore({
    scripted: true,
    home: join(base, "data"),
    port: 0,
    log: silentLogger,
    picker: null,
    userHome: join(base, "home"),
    studios: { watch: false },
  });
  cookie = await signIn(core.url, core.home.token);
};
const edit = async (change: (manifest: Record<string, unknown>) => void) => {
  const file = join(folder, "studio.json");
  const manifest = JSON.parse(await readFile(file, "utf8"));
  change(manifest);
  await writeFile(file, JSON.stringify(manifest));
  return (await request<StudioInfo>("POST", "/api/studios/addon/reload")).body;
};
const switched = (enabled: boolean) =>
  request<StudioInfo>("PUT", "/api/studios/addon", { enabled });

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), "ws-brings-"));
  folder = join(base, "mine", "addon");
  await cp(FIXTURE, folder, { recursive: true });
  await start();
  await request("PUT", "/api/studio-folders", {
    folders: [join(base, "mine")],
  });
});

afterAll(async () => {
  await core.close();
  await rm(base, { recursive: true, force: true });
});

const skill = async () =>
  (await read<SkillCatalog>("/api/skills")).skills.find(
    (item) => item.name === "fold-paper",
  );
const agent = async () =>
  (await read<AgentDefCatalog>("/api/agent-defs")).agents.find(
    (item) => item.name === "folder",
  );
const hook = async () => {
  const found = (await read<HookList>("/api/hooks")).hooks.filter(
    (item) => item.key === "studio:addon/sheets",
  );
  assert.ok(found.length < 2, "listed once, however many projects there are");
  return found[0];
};
const schedules = async () =>
  (await read<ScheduleList>("/api/schedules")).schedules;
const provider = async () =>
  (await read<ProviderState>("/api/providers")).providers.find(
    (item) => item.id === "addon-local",
  );

test("a studio that is off brings nothing", async () => {
  const { studios } = await read<StudioList>("/api/studios");
  assert.deepEqual(studios.find((item) => item.id === "addon")?.parts, [
    "skills",
    "agents",
    "hooks",
    "commands",
    "schedules",
    "providers",
  ]);
  for (const item of [await skill(), await agent(), await hook()])
    assert.equal(item, undefined);
  assert.deepEqual(await schedules(), []);
  assert.equal(await provider(), undefined);
});

test("switched on, each part is in its place with the studio's name", async () => {
  const on = (await switched(true)).body;
  assert.equal(on.running, true, on.error);
  assert.equal(on.commands?.[0]?.title, "Fold a crane");
  const found = await skill();
  assert.equal(found?.studio, "Paper");
  assert.equal(found?.enabled, true);
  assert.equal((await agent())?.label, "Paper");
  const models = await provider();
  assert.equal(models?.studio, "Paper");
  // It asks for no key, so its models can be used at once.
  assert.equal(models?.connected, "api_key");
  assert.equal(models?.own, undefined);
});

test("its hooks and schedules are off until the owner says yes", async () => {
  const found = await hook();
  assert.equal(found?.state, "off");
  assert.equal(found?.project, "Paper");
  const [schedule] = await schedules();
  assert.equal(schedule?.enabled, false);
  assert.equal(schedule?.studio?.name, "Paper");
  await request("PUT", "/api/hooks/switch", {
    key: found?.key,
    hash: found?.hash,
    on: true,
  });
  assert.equal((await hook())?.state, "on");
  await request("PATCH", `/api/schedules/${schedule?.id}`, { enabled: true });
  await core.close();
  await start();
  assert.equal((await hook())?.state, "on");
  assert.equal((await schedules())[0]?.enabled, true);
});

test("a schedule the studio changes waits for a new yes", async () => {
  await edit((manifest) => {
    const [first] = manifest.schedules as { prompt: string }[];
    if (first !== undefined) first.prompt = "Count twice.";
  });
  const [schedule, ...more] = await schedules();
  assert.equal(schedule?.prompt, "Count twice.");
  assert.equal(schedule?.enabled, false);
  assert.deepEqual(more, []);
});

test("its settings reach its code, and a secret is shown to nobody", async () => {
  const mine = () =>
    read<Record<string, unknown>>("/api/studios/addon/api/settings");
  assert.deepEqual(await mine(), {
    size: "a4",
    sheets: null,
    key: null,
    changes: 0,
  });
  const set = (settings: Record<string, unknown>) =>
    request<StudioInfo>("PUT", "/api/studios/addon/settings", { settings });
  const { body } = await set({ size: "a5", sheets: 3, apiKey: "paper-secret" });
  assert.deepEqual(
    body.settings?.map(({ value }) => value),
    ["a5", 3, true],
  );
  assert.ok(!JSON.stringify(body).includes("paper-secret"));
  assert.deepEqual(await mine(), {
    size: "a5",
    sheets: 3,
    key: "paper-secret",
    changes: 1,
  });
  const file = await readFile(core.data.studioConfig, "utf8");
  assert.ok(!file.includes("paper-secret"));
  assert.ok(file.includes("a5"));
  // No conversation's shell gets it.
  assert.ok(!JSON.stringify(await read("/api/secrets")).includes("API_KEY"));
  assert.equal((await set({ sheets: 11 })).status, 400);
  assert.equal((await set({ size: "a3" })).status, 400);
  assert.equal((await set({ none: 1 })).status, 404);
  await set({ size: null, apiKey: null });
  assert.deepEqual(await mine(), {
    size: "a4",
    sheets: 3,
    key: null,
    changes: 2,
  });
});

test("switched off, everything it brought goes", async () => {
  await switched(false);
  for (const item of [await skill(), await agent(), await hook()])
    assert.equal(item, undefined);
  assert.deepEqual(await schedules(), []);
  assert.equal(await provider(), undefined);
});

test("one with no code of its own makes no project", async () => {
  const other = join(base, "mine", "tips");
  await cp(join(FIXTURE, "skills"), join(other, "skills"), { recursive: true });
  await writeFile(
    join(other, "studio.json"),
    JSON.stringify({ id: "tips", name: "Tips", api: 1, skills: "skills" }),
  );
  await request("PUT", "/api/studio-folders", {
    folders: [join(base, "mine")],
  });
  const { body } = await request<StudioInfo>("PUT", "/api/studios/tips", {
    enabled: true,
  });
  assert.equal(body.error, undefined);
  assert.equal(body.projectId, undefined);
  assert.equal((await skill())?.studio, "Tips");
});

test("a studio.json that reaches outside its folder, or repeats an id, is refused", async () => {
  const other = await mkdtemp(join(tmpdir(), "ws-manifest-"));
  const problem = async (more: object) => {
    await writeFile(
      join(other, "studio.json"),
      JSON.stringify({ id: "x", name: "X", api: 1, ...more }),
    );
    return (await readStudio(other))?.error;
  };
  assert.equal(await problem({}), undefined);
  assert.match((await problem({ skills: "../secret" })) ?? "", /inside/);
  assert.match((await problem({ hooks: "/etc" })) ?? "", /inside/);
  const command = { id: "a", title: "A", prompt: "a" };
  assert.match(
    (await problem({ commands: [command, command] })) ?? "",
    /of its own/,
  );
  assert.match(
    (await problem({ commands: [{ id: "a", title: "A" }] })) ?? "",
    /one of them/,
  );
  await rm(other, { recursive: true, force: true });
});
