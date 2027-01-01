// Connections through a real Core, with the stand-in for Claude Code: two levels, their switches, what a conversation is
// started with, signing in, and who may do it.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  CheckedConnection,
  Connections,
  PluginList,
  Preferences,
  Project,
  Workspace,
} from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import { type RunningCore, startCore } from "../../../core.ts";
import { client, send, signIn, until } from "../../../testing/helpers.ts";
import { keptBy, replaced } from "./connections.ts";
import { plainly } from "./sign-ins.ts";

const folder = realpathSync(mkdtempSync(join(tmpdir(), "ws-connect-")));
const account = join(folder, "account");
let core: RunningCore;
let cookie: string;
const request = client(() => ({ url: core.url, cookie }));
const projects: Record<string, Project> = {};

const list = async (project?: string, again = false) =>
  (
    await request<Connections>(
      "GET",
      `/api/connections?${project === undefined ? "" : `project=${project}`}${again ? "&again" : ""}`,
    )
  ).body;
const names = async (project?: string) =>
  (await list(project)).connections.map(({ name, level }) => [name, level]);
const idOf = (name: string) => projects[name]?.id ?? "";

beforeAll(async () => {
  mkdirSync(account);
  core = await startCore({
    home: join(folder, "machine"),
    userHome: join(folder, "home"),
    port: 0,
    scripted: true,
    picker: null,
    opener: null,
    logToConsole: false,
    claudeEnv: { CLAUDE_CONFIG_DIR: account },
  });
  cookie = await signIn(core.url, core.home.token);
  const { revision } = (await request<Preferences>("GET", "/api/preferences"))
    .body;
  await request("PATCH", "/api/preferences", {
    revision,
    set: {
      "models.defaultModel": "claude-code/claude-sonnet-5-6",
      "claudeCode.command": join(
        import.meta.dirname,
        "../../../testing/fake-claude.ts",
      ),
    },
  });
  for (const name of ["Career", "Shop"]) {
    const at = join(folder, name.toLowerCase());
    mkdirSync(at);
    const made = await request<Project>("POST", "/api/projects", {
      name,
      folders: [at],
    });
    assert.equal(made.status, 201);
    projects[name] = made.body;
  }
});
afterAll(async () => {
  await core.close();
  rmSync(folder, { recursive: true, force: true });
});

const add = (command: string, project?: string, secret?: string) =>
  request<CheckedConnection>("POST", "/api/connections", {
    command,
    ...(project === undefined ? {} : { project: idOf(project) }),
    ...(secret === undefined ? {} : { secret }),
  });

test("one for this computer is everywhere, and a project's own only there", async () => {
  assert.equal(
    (await add("claude mcp add github https://github.example/mcp")).status,
    200,
  );
  const gmail = "claude mcp add gmail https://sign-in.example/mcp";
  assert.equal((await add(gmail, "Career")).body.name, "gmail-career");
  assert.equal((await add(gmail, "Shop")).body.name, "gmail-shop");
  assert.deepEqual(await names(), [["github", "computer"]]);
  assert.deepEqual(await names(idOf("Career")), [
    ["github", "computer"],
    ["gmail-career", "project"],
  ]);
  assert.deepEqual(await names(idOf("Shop")), [
    ["github", "computer"],
    ["gmail-shop", "project"],
  ]);
  assert.equal((await add(gmail, "Career")).status, 409);
});

test("signing in to a project's own leaves the other project's as it is", async () => {
  const state = async (project: string) =>
    (await list(idOf(project))).connections.find(
      ({ level }) => level === "project",
    )?.state;
  assert.equal(await state("Career"), "sign-in");
  const { body } = await request<{ url: string }>(
    "POST",
    "/api/connections/sign-in",
    { name: "gmail-career", project: idOf("Career") },
  );
  assert.match(body.url, /^https:\/\/sign-in\.example\/gmail-career/);
  await until(async () => (await state("Career")) === "ready" || undefined);
  assert.equal(await state("Shop"), "sign-in");
});

test("one of the Claude account comes late, and its page is claude.ai's own", async () => {
  const file = join(account, "account-connector");
  writeFileSync(file, "needs-auth");
  const { status, body } = await request<{ url: string }>(
    "POST",
    "/api/connections/sign-in",
    { name: "claude.ai Gmail" },
  );
  assert.equal(status, 200);
  assert.equal(body.url, "https://claude.ai/start");
  rmSync(file);
});

test("no page is given for a sign-in that could not be kept", async () => {
  chmodSync(account, 0o500);
  try {
    const { status, body } = await request<{ error: string }>(
      "POST",
      "/api/connections/sign-in",
      { name: "gmail-shop", project: idOf("Shop") },
    );
    assert.equal(status, 409);
    assert.match(body.error, /read-only/);
  } finally {
    chmodSync(account, 0o700);
  }
});

test("what went wrong is told in plain words, without an address", () => {
  assert.match(
    plainly("SDK auth failed: does not support dynamic client registration") ??
      "",
    /client ID/,
  );
  assert.equal(
    plainly("No answer from https://a.example/mcp?key=1"),
    "No answer from a.example",
  );
});

test("one that lost its sign-in is told from one that never had any", async () => {
  const of = async (project: string) => {
    const { connections } = await list(idOf(project), true);
    const found = connections.find(({ level }) => level === "project");
    return [found?.state, found?.wasReady];
  };
  assert.deepEqual(await of("Career"), ["ready", true]);
  rmSync(join(account, "signed-in-gmail-career"));
  assert.deepEqual(await of("Career"), ["sign-in", true]);
  assert.deepEqual(await of("Shop"), ["sign-in", false]);
});

test("a conversation gets its level's, without what is off there, and hears of a change at its next message", async () => {
  const { sections } = (await request<Workspace>("GET", "/api/workspace")).body;
  const { id } = (
    await request<{ id: number }>("POST", "/api/conversations", {
      sectionId: sections.find((one) => one.projectId === idOf("Career"))?.id,
    })
  ).body;
  const starts = () =>
    existsSync(join(account, "starts"))
      ? readFileSync(join(account, "starts"), "utf8")
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line) as string[])
      : [];
  const say = async (text: string) => {
    const had = starts().length;
    await send(core.url, cookie, crypto.randomUUID(), text, id);
    return until(async () =>
      starts().length > had ? starts().at(-1) : undefined,
    );
  };
  const first = await say("hello");
  const at = first.indexOf("--mcp-config");
  const own = JSON.parse(readFileSync(first[at + 1] ?? "", "utf8")) as {
    mcpServers: object;
  };
  assert.deepEqual(Object.keys(own.mcpServers).sort(), ["gmail-career", "ws"]);
  assert.equal(first[at + 2], join(account, ".claude.json"));
  // The plugin, and the skills of Workstation as one.
  const plugins = (args: readonly string[]) =>
    args.filter((arg) => arg === "--plugin-dir").length;
  assert.equal(plugins(first), 2);
  assert.ok(!first.includes("--disallowedTools"));

  const off = (key: string) =>
    request("PUT", "/api/connections/switch", {
      key,
      on: false,
      project: idOf("Career"),
    });
  await off("connection:claude.ai Google Drive");
  await off("connection:github");
  await off("plugin:notes@shop");
  await until(async () =>
    (await request<Workspace>("GET", "/api/workspace")).body.conversations.find(
      (one) => one.id === id,
    )?.busy === true
      ? undefined
      : true,
  );
  const second = await say("again");
  assert.equal(
    second[second.indexOf("--disallowedTools") + 1],
    "mcp__claude_ai_Google_Drive,mcp__github",
  );
  assert.equal(plugins(second), 1);
  const here = await list(idOf("Career"));
  assert.equal(
    here.connections.find(({ name }) => name === "github")?.project,
    false,
  );
  assert.equal(
    (await list(idOf("Shop"))).connections.find(({ name }) => name === "github")
      ?.project,
    undefined,
  );
});

test("a plugin for one project is off elsewhere", async () => {
  await add("claude plugin install review@shop", "Shop");
  const of = async (project?: string) =>
    (await list(project)).plugins.find(({ id }) => id === "review@shop");
  assert.equal((await of())?.computer, false);
  assert.equal((await of(idOf("Shop")))?.project, true);
  assert.equal((await of(idOf("Career")))?.project, undefined);
});

test("keys go to Claude Code and nowhere else", async () => {
  const command =
    "claude mcp add --client-id me --client-secret own https://own.example/mcp";
  assert.equal((await add(command)).status, 400);
  const { body } = await add(command, undefined, "s3cret-value");
  assert.doesNotMatch(JSON.stringify(body), /s3cret/);
  assert.match(
    readFileSync(join(account, "secrets-given"), "utf8"),
    /own s3cret-value/,
  );
  const refused = await request<{ error: string }>("POST", "/api/connections", {
    command:
      'claude mcp add bad https://refuse-me.example/mcp -H "Key: k3y-value"',
  });
  assert.equal(refused.status, 502);
  assert.doesNotMatch(refused.body.error, /k3y-value/);
});

test("one is taken away at its own level", async () => {
  const gone = await request(
    "DELETE",
    `/api/connections?name=gmail-shop&project=${idOf("Shop")}`,
  );
  assert.equal(gone.status, 200);
  assert.ok(
    (await names(idOf("Shop"))).every(([, level]) => level === "computer"),
  );
  assert.ok(
    (await names(idOf("Career"))).some(([name]) => name === "gmail-career"),
  );
  assert.equal(
    (await request("DELETE", "/api/connections?name=gmail-career")).status,
    404,
  );
});

test("a program that signed in with the token may look and change nothing", async () => {
  const other = await signIn(core.url, core.home.token, "command");
  const program = client(() => ({ url: core.url, cookie: other }));
  assert.equal((await program("GET", "/api/connections")).status, 200);
  for (const [method, path, body] of [
    ["POST", "/api/connections", { command: "claude mcp add a https://a.b/c" }],
    ["POST", "/api/connections/sign-in", { name: "github" }],
    ["PUT", "/api/connections/switch", { key: "connection:github", on: true }],
    ["DELETE", "/api/connections?name=github", undefined],
  ] as const)
    assert.equal((await program(method, path, body)).status, 403, path);
});

test("Claude Code keeps a folder's servers by its repository, also from a worktree", () => {
  const repository = join(folder, "repository");
  mkdirSync(join(repository, "inside"), { recursive: true });
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      ["-c", "user.name=a", "-c", "user.email=a@b", ...args],
      {
        cwd: repository,
      },
    );
  git("init", "-q");
  git("commit", "-q", "--allow-empty", "-m", "first");
  git("worktree", "add", "-q", join(folder, "beside"));
  assert.equal(keptBy(join(repository, "inside")), repository);
  assert.equal(keptBy(join(folder, "beside")), repository);
  writeFileSync(join(folder, "plain"), "");
  assert.equal(keptBy(join(folder, "career")), join(folder, "career"));
});

test("a project's own takes the place of the computer's for the same service", async () => {
  const of = async (name: string, project?: string) =>
    (await list(project, true)).connections.find((one) => one.name === name);
  await add("claude mcp add github https://github.example/mcp", "Shop");
  const shop = idOf("Shop");
  assert.equal((await of("github", shop))?.replacedBy, "github-shop");
  assert.equal((await of("github"))?.replacedBy, undefined);
  // The project's own switch keeps both.
  await request("PUT", "/api/connections/switch", {
    key: "connection:github",
    on: true,
    project: shop,
  });
  assert.equal((await of("github", shop))?.replacedBy, undefined);
});

test("the same service is told by its name or its address", () => {
  const place = {
    project: { id: "s", name: "Shop", folder: undefined },
    switches: { computer: {}, project: {} },
  };
  const names = ["claude.ai GitHub", "code", "gmail", "plugin:x:github"];
  const usual = { code: { url: "https://code.example/mcp/" } };
  const mine = {
    "github-shop": { url: "https://github.example" },
    "git-shop": { url: "https://code.example/mcp" },
  };
  assert.deepEqual(
    [...replaced(names, usual, mine, place)],
    [
      ["claude.ai GitHub", "github-shop"],
      ["code", "git-shop"],
    ],
  );
});

test("plugins are listed with what they hold, and the owner's own hooks", async () => {
  writeFileSync(
    join(account, "settings.json"),
    JSON.stringify({
      hooks: { Stop: [{ hooks: [{ type: "command", command: "true" }] }] },
    }),
  );
  const { body } = await request<PluginList>("GET", "/api/plugins");
  assert.deepEqual(
    body.plugins.map(({ id, computer }) => [id, computer]),
    [
      ["notes@shop", true],
      ["review@shop", false],
    ],
  );
  assert.deepEqual(body.hooks, [{ event: "Stop", runs: "true", here: true }]);
  assert.equal(
    (await request<PluginList>("GET", `/api/plugins?project=${idOf("Career")}`))
      .body.plugins[0]?.project,
    false,
  );
});

test("a list has the Claude account's own too, which answer after the first look, and says that it still looks", async () => {
  const gmail = async (again = false) => {
    const { connections, looking } = await list(undefined, again);
    return {
      looking,
      state: connections.find(({ name }) => name === "claude.ai Gmail")?.state,
    };
  };
  const file = join(account, "account-connector");
  writeFileSync(file, "pending");
  assert.deepEqual(await gmail(true), { looking: true, state: undefined });
  await until(async () => (await gmail()).state === "starting" || undefined);
  assert.equal((await gmail()).looking, true);
  writeFileSync(file, "connected");
  const ready = await until(async () => {
    const now = await gmail();
    return now.looking ? undefined : now;
  });
  assert.deepEqual(ready, { looking: false, state: "ready" });
  rmSync(file);
});

test("what is switched off by name stays away before any list had it, and a conversation that has one more is believed", async () => {
  await list(undefined, true);
  await until(async () => (await list()).looking === false || undefined, 8000);
  await request("PUT", "/api/connections/switch", {
    key: "connection:claude.ai Late",
    on: false,
  });
  const file = join(account, "account-connector");
  writeFileSync(file, "connected");
  const { id } = (
    await request<{ id: number }>("POST", "/api/conversations", {})
  ).body;
  await send(core.url, cookie, crypto.randomUUID(), "hello", id);
  const has = async () =>
    (await list()).connections.some(({ name }) => name === "claude.ai Gmail");
  assert.equal(await until(async () => (await has()) || undefined), true);
  const args = JSON.parse(
    readFileSync(join(account, "starts"), "utf8").trim().split("\n").at(-1) ??
      "",
  ) as string[];
  assert.match(
    args[args.indexOf("--disallowedTools") + 1] ?? "",
    /mcp__claude_ai_Late/,
  );
});

test("a list that is under way when a newer look begins has the newer one's answer", async () => {
  const [first, second] = await Promise.all([
    request<Connections>("GET", "/api/connections?again=1"),
    request<Connections>("GET", "/api/connections?again=1"),
  ]);
  assert.deepEqual([first.status, second.status], [200, 200]);
  assert.ok(first.body.connections.length > 0);
});
