// Conversations on Claude Code, end to end through a real Core, with a stand-in for the program
// (testing/fake-claude.ts): its steps under Workstation's names and in the fence, questions, secrets, a restart, a lost
// session, and changing to pi and back.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type {
  ClaudeAccountsUsage,
  ClaudeCodeStatus,
  HelperPage,
  Preferences,
  ProviderState,
  SubscriptionUsage,
  WorkPage,
  Workspace,
} from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import { CODE } from "../../base/storage/app.ts";
import type { RunningCore } from "../../core.ts";
import { startCore } from "../../core.ts";
import {
  createFakeProvider,
  FAKE_MODEL,
  FAKE_PROVIDER,
} from "../../testing/fake-provider.ts";
import {
  allItems,
  assistantText,
  client,
  EventStream,
  send,
  signIn,
  until,
} from "../../testing/helpers.ts";
import { limitHeaders } from "./models.ts";
import { askOnce } from "./session/one-shot.ts";
import { SavedSessions } from "./session/saved.ts";

const folder = mkdtempSync(join(tmpdir(), "ws-claude-"));
const account = join(folder, "account");
const FAKE = join(import.meta.dirname, "../../testing/fake-claude.ts");
let core: RunningCore;
let cookie: string;
const request = client(() => ({ url: core.url, cookie }));

async function start(): Promise<void> {
  core = await startCore({
    home: join(folder, "machine"),
    userHome: join(folder, "home"),
    port: 0,
    scripted: true,
    picker: null,
    opener: null,
    logToConsole: false,
    claudeEnv: { CLAUDE_CONFIG_DIR: account },
    extraProviders: [createFakeProvider()],
  });
  cookie = await signIn(core.url, core.home.token);
}

async function set(change: Record<string, unknown>): Promise<void> {
  const { revision } = (await request<Preferences>("GET", "/api/preferences"))
    .body;
  const { status } = await request("PATCH", "/api/preferences", {
    revision,
    set: change,
  });
  assert.equal(status, 200);
}

/** Has a conversation answered by the built-in model on pi, or by Claude Code. */
async function use(id: number, program: "pi" | "claude-code"): Promise<void> {
  const { defaultModel } = (
    await request<ProviderState>("GET", "/api/providers")
  ).body;
  const { status } = await request(
    "PUT",
    `/api/conversations/${id}/model`,
    program === "pi"
      ? defaultModel
      : { provider: "claude-code", modelId: "claude-sonnet-5-6" },
  );
  assert.equal(status, 200);
}

const info = async (id: number) =>
  (await request<Workspace>("GET", "/api/workspace")).body.conversations.find(
    (item) => item.id === id,
  );

/** Sends a message, and gives the last answer once all is quiet. */
async function tell(id: number, text: string): Promise<string> {
  const had = (await allItems(core.url, cookie, 100, id)).length;
  await send(core.url, cookie, randomUUID(), text, id);
  return until(async () => {
    const items = await allItems(core.url, cookie, 100, id);
    const last = items.at(-1);
    return items.length > had + 1 &&
      last?.kind === "assistant" &&
      last.stopReason === "stop" &&
      (await info(id))?.busy !== true
      ? assistantText(last)
      : undefined;
  });
}

const results = async (id: number) =>
  (await allItems(core.url, cookie, 100, id)).flatMap((item) =>
    item.kind === "toolResult"
      ? [{ name: item.name, said: item.output.text, failed: item.isError }]
      : [],
  );
const make = async () =>
  (await request<{ id: number }>("POST", "/api/conversations", {})).body.id;
/** How often the program was started, and with what. */
const starts = () =>
  readFileSync(join(account, "starts"), "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as string[]);

beforeAll(async () => {
  mkdirSync(account);
  // Another plan the owner is signed in to, for pi.
  mkdirSync(join(folder, "machine", "core"), { recursive: true, mode: 0o700 });
  writeFileSync(
    join(folder, "machine", "core", "credentials.json"),
    JSON.stringify({
      version: 1,
      credentials: {
        [FAKE_PROVIDER]: {
          type: "oauth",
          access: "a",
          refresh: "r",
          expires: Date.now() + 3_600_000,
        },
      },
    }),
  );
  const files = join(folder, "home", ".agents", "agents");
  mkdirSync(files, { recursive: true });
  for (const [name, more] of [
    [
      "reviewer",
      "tools: Read, Grep, ask_human\nmodel: opus\neffort: low\nskills: workstation",
    ],
    ["asker", "tools: ask_human"],
    ["plain", "model: inherit"],
    ["leader", "tools: Agent, Read"],
  ])
    writeFileSync(
      join(files, `${name}.md`),
      `---\nname: ${name}\ndescription: The ${name} of this test.\nmode: ask\n${more}\n---\n\nYou say what you see as a ${name}.\n`,
    );
  await start();
  await set({
    "models.defaultModel": "claude-code/claude-sonnet-5-6",
    "claudeCode.command": FAKE,
  });
});
afterAll(async () => {
  await core.close();
  rmSync(folder, { recursive: true, force: true });
});

test("Preferences shows the installed program, its account and what it brings", async () => {
  const { body } = await request<ClaudeCodeStatus>("GET", "/api/claude-code");
  assert.deepEqual(
    { ...body, command: undefined },
    {
      command: undefined,
      installed: true,
      version: "9.9.9",
      signedIn: true,
      account: "someone@example.com",
      plan: "max",
      method: "claude.ai",
      accounts: [
        {
          id: "",
          signedIn: true,
          account: "someone@example.com",
          plan: "max",
        },
      ],
    },
  );
});

test("its models are there beside the providers, and where it is not installed they are not", async () => {
  const state = async () =>
    (await request<ProviderState>("GET", "/api/providers")).body;
  const body = await state();
  assert.deepEqual(
    body.providers
      .filter(({ program, connected }) => program || connected)
      .map(({ id, program }) => [id, program !== undefined]),
    [
      [FAKE_PROVIDER, false],
      ["claude-code", true],
    ].toSorted(),
  );
  assert.equal(body.model.provider, "claude-code");
  await set({ "claudeCode.command": "/nowhere/claude" });
  const without = await state();
  assert.equal(without.ofPrograms, undefined);
  assert.ok(without.providers.every(({ program }) => program === undefined));
  const refused = await request<{ error: string }>("PUT", "/api/model", {
    provider: "claude-code",
    modelId: "claude-opus-5-6",
  });
  assert.equal(refused.status, 409);
  assert.match(refused.body.error, /not found on this computer/);
  await set({ "claudeCode.command": FAKE });
  assert.ok(body.ofPrograms?.includes("claude-code/claude-sonnet-5-6"));
});

test("its steps are shown as Workstation's own, with their results and changes", async () => {
  const id = await make();
  assert.match(await tell(id, "hello"), /^Heard: [\s\S]*hello/);
  const answer = await tell(
    id,
    'NAT Bash {"command":"echo one; exit 3"}\nNAT Write {"file_path":"a.txt","content":"two"}',
  );
  assert.match(answer, /^Got: Exit code 3\none \| File written\./);
  // Both ran at once, so either may have ended first.
  const both = (await results(id)).sort((a, b) => a.name.localeCompare(b.name));
  assert.deepEqual(both, [
    { name: "bash", said: "Exit code 3\none", failed: true },
    { name: "write", said: "File written.", failed: false },
  ]);
  const place = (await info(id))?.folder ?? "";
  assert.equal(readFileSync(join(place, "a.txt"), "utf8"), "two");
  await request("POST", `/api/conversations/${id}/changes/undo`, { from: 0 });
  assert.equal(existsSync(join(place, "a.txt")), false);
  // One process and one saved session answered both messages.
  assert.equal(readdirSync(join(account, "sessions")).length, 1);
});

test("it is told of the skills that ship with Workstation, with nothing set up in Claude Code", async () => {
  await tell(await make(), "hello");
  const started = starts().at(-1) ?? [];
  const told = readFileSync(
    started[started.indexOf("--append-system-prompt-file") + 1] ?? "",
    "utf8",
  );
  // As skills of its own, which it lists by itself.
  const shipped = readdirSync(join(CODE, "skills"));
  for (const name of shipped) assert.ok(!told.includes(`\n- ${name}: `), name);
  const given = started[started.lastIndexOf("--plugin-dir") + 1] ?? "";
  assert.deepEqual(readdirSync(join(given, "skills")).sort(), shipped.sort());
});

test("a skill named in a message is called, and one that is off is given as its text", async () => {
  const id = await make();
  const called = await tell(id, "Use $workstation for this.");
  assert.match(called, /Use \$workstation for this\./);
  assert.match(called, /the skill ws:workstation by name/);
  assert.doesNotMatch(called, /<skill/);
  await request("PUT", `/api/conversations/${id}/skills`, {
    skills: { workstation: false },
  });
  const pasted = await tell(id, "And $workstation again.");
  assert.doesNotMatch(pasted, /ws:workstation/);
  assert.match(pasted, /<skill/);
  const given = starts().at(-1) ?? [];
  const plugin = given[given.lastIndexOf("--plugin-dir") + 1] ?? "";
  assert.ok(!readdirSync(join(plugin, "skills")).includes("workstation"));
});

test("a file outside the folders agents may change is refused, and stays as it was", async () => {
  const id = await make();
  const path = "/etc/ws-not-there";
  const answer = await tell(
    id,
    `NAT Write ${JSON.stringify({ file_path: path, content: "x" })}`,
  );
  assert.match(answer, /ask_to_change/);
  assert.equal(existsSync(path), false);
});

test("a question of Workstation's waits for the person, and its answer goes on", async () => {
  const id = await make();
  await send(
    core.url,
    cookie,
    randomUUID(),
    'RUN ask_human {"title":"Which one?","kind":"text","message":"Say it."}',
    id,
  );
  const callId = await until(
    async () =>
      (await request<Workspace>("GET", "/api/workspace")).body.questions?.find(
        (item) => item.conversationId === id,
      )?.callId,
  );
  await request("POST", `/api/conversations/${id}/answer`, {
    callId,
    answer: { outcome: "answered", value: "blue" },
  });
  await until(async () =>
    (await allItems(core.url, cookie, 100, id)).some((item) =>
      /^Got: The person answered: blue/.test(assistantText(item)),
    )
      ? true
      : undefined,
  );
});

test("a steer reaches it during a command, which goes on behind the turn and is told of when it ends", async () => {
  const id = await make();
  const items = () => allItems(core.url, cookie, 100, id);
  const said = async (what: RegExp) =>
    until(async () =>
      (await items()).find(
        (item) => item.kind === "assistant" && what.test(assistantText(item)),
      ),
    );
  const go = join(folder, "go");
  await send(
    core.url,
    cookie,
    randomUUID(),
    `NAT Bash {"command":"until test -e ${go}; do sleep 0.05; done; echo it is through"}`,
    id,
  );
  await until(async () => (await info(id))?.busy === true || undefined);
  await sleep(500);
  const { status } = await request(
    "POST",
    `/api/conversations/${id}/messages`,
    { clientId: randomUUID(), text: "why so slow?", mode: "steer" },
  );
  assert.ok(status < 300, String(status));
  await said(/backgrounded[\s\S]*The person wrote this[\s\S]*why so slow\?/);
  writeFileSync(go, "");
  await said(/ended[\s\S]*it is through/);
  // What it was kept from saying does not stand for the next answer.
  assert.match(await tell(id, "and now?"), /and now\?/);
  // Nor what it says of it when the session goes on after a restart.
  await core.close();
  await start();
  assert.match(await tell(id, "and after that?"), /and after that\?/);
});

/** A Lead of a new project, and what an answer of its says. */
async function lead(name: string) {
  const { id: project } = (
    await request<{ id: string }>("POST", "/api/projects", {
      name,
      folders: [mkdtempSync(join(folder, "lead-"))],
    })
  ).body;
  const { id } = (
    await request<{ id: number }>(
      "POST",
      `/api/projects/${project}/coordinator`,
      {},
    )
  ).body;
  return { project, id };
}

const saidIn = (id: number, what: RegExp) =>
  until(async () =>
    (await allItems(core.url, cookie, 100, id)).find(
      (item) => item.kind === "assistant" && what.test(assistantText(item)),
    ),
  );

test("a Lead hands work to threads and stays free: a new message goes on beside them, or to the one that has the work", async () => {
  const { id } = await lead("Films");
  const threads = async () =>
    (
      await request<Workspace>("GET", "/api/workspace")
    ).body.conversations.filter(({ workerOf }) => workerOf === id);
  const go = join(folder, "lead-go");
  const waits = `NAT Bash ${JSON.stringify({ command: `until test -e ${go}; do sleep 0.05; done; echo subtitles are in` })}`;
  const hand = (task: string) =>
    `RUN agent ${JSON.stringify({ task, background: false })}`;

  // It is free while the thread works, whatever it asked for, and has no helpers inside Claude Code.
  assert.match(
    await tell(id, hand(`Add subtitles\n${waits}`)),
    /its report wakes you/,
  );
  const [subtitles] = await until(async () => {
    const all = await threads();
    return all[0]?.busy === true ? all : undefined;
  });
  assert.match(subtitles?.title ?? "", /Add subtitles/);
  assert.match(await tell(id, 'NAT Agent {"prompt":"x"}'), /No such tool/);
  assert.match(
    await tell(id, 'RUN agent {"action":"wait","id":1}'),
    /You do not wait here/,
  );

  // Something else said meanwhile gets a thread beside it, and the first one goes on.
  await tell(id, hand("Fix full screen"));
  await saidIn(id, /Fix full screen[\s\S]*/);
  await until(async () => (await threads()).length === 2 || undefined);
  assert.equal(
    (await threads()).find((item) => item.id === subtitles?.id)?.busy,
    true,
  );

  // The end of the work wakes it, so there is nothing to schedule for this promise.
  const promise = "I'll let you know when it's done.";
  await tell(id, promise);
  await sleep(300);
  assert.doesNotMatch(
    JSON.stringify(await allItems(core.url, cookie, 100, id)),
    /offer to schedule it/,
  );
  writeFileSync(go, "");
  await saidIn(id, /subtitles are in/);

  // The same thread takes more after its report, also after a restart.
  await core.close();
  await start();
  const listed = await tell(id, 'RUN agent {"action":"list"}');
  const agent = Number(/(\d+): idle · Add subtitles/.exec(listed)?.[1]);
  await tell(
    id,
    `RUN agent ${JSON.stringify({ action: "message", id: agent, text: "bigger letters" })}`,
  );
  await saidIn(subtitles?.id ?? 0, /bigger letters/);
  assert.equal((await threads()).length, 2);
});

test("a helper of a skill moved behind the turn shows, can be stopped, is told of when it ends or is cut off, and what it did can be read", async () => {
  const id = await make();
  const helpers = async () => (await info(id))?.helpers ?? [];
  const go = join(folder, "helper-go");
  const hand = async (description: string, file: string) => {
    const prompt = `NAT Bash ${JSON.stringify({ command: `until test -e ${file}; do sleep 0.05; done; echo it is through` })}`;
    await send(
      core.url,
      cookie,
      randomUUID(),
      `NAT Skill ${JSON.stringify({ description, prompt })}`,
      id,
    );
    await until(async () => (await info(id))?.busy === true || undefined);
    await sleep(500);
    const text = `and ${description}?`;
    await request("POST", `/api/conversations/${id}/messages`, {
      ...{ clientId: randomUUID(), text, mode: "steer" },
    });
    await until(async () => (await helpers()).length === 1 || undefined);
    await until(async () => (await info(id))?.busy === false || undefined);
    return (await helpers())[0];
  };
  const read = async (name: string | undefined) =>
    request<HelperPage>("GET", `/api/conversations/${id}/helpers/${name}`);

  const helper = await hand("Read the log", go);
  assert.equal(helper?.title, "Read the log");
  const now = (await read(helper?.id)).body;
  assert.deepEqual(
    [now.title, now.running, now.items.map(({ kind }) => kind)],
    ["Read the log", true, ["user", "assistant"]],
  );
  assert.match(JSON.stringify(now.items), /Look around/);
  writeFileSync(go, "");
  await saidIn(id, /has ended[\s\S]*it is through[\s\S]*agentId: a/);
  await until(async () => (await helpers()).length === 0 || undefined);
  // By the step that started it, too, and still once it is over.
  assert.equal((await read(helper?.step)).body.running, false);
  assert.equal((await read("a00000000")).status, 404);

  const never = join(folder, "never");
  const endless = await hand("Never ends", never);
  const stop = () =>
    request("POST", `/api/conversations/${id}/helpers/${endless?.id}/stop`);
  assert.ok((await stop()).status < 300);
  await saidIn(id, /"Never ends" was stopped/);
  assert.equal((await stop()).status, 404);

  await hand("Long one", never);
  await core.close();
  await start();
  // It is started anew with Workstation's tool, as Claude Code's own for it are not there.
  await saidIn(id, /This was cut off[\s\S]*"Long one"[\s\S]*anew with `agent`/);
  assert.equal((await helpers()).length, 0);
});

test("a secret reaches a command, and not what the model reads", async () => {
  await request("PUT", "/api/secrets/MY_KEY", { value: "s3cret-value-99" });
  await request("PUT", "/api/secrets/CLAUDE_KEY", { value: "other-value-88" });
  const id = await make();
  const answer = await tell(
    id,
    'NAT Bash {"command":"echo $MY_KEY $CLAUDE_KEY; printf %s $CLAUDE_KEY | wc -c; exit 4"}',
  );
  assert.match(answer, /\[secret MY_KEY\] \[secret CLAUDE_KEY\]\n14\n/);
  assert.equal((await results(id))[0]?.failed, true);
});

test("after a restart the saved session goes on; where it is gone, a short account of the talk begins a new one", async () => {
  const id = await make();
  await tell(id, "remember green");
  await core.close();
  await start();
  const before = starts().length;
  assert.match(await tell(id, "and now?"), /and now\?/);
  const resumed = starts().slice(before)[0] ?? [];
  const saved = resumed[resumed.indexOf("--resume") + 1] ?? "";
  assert.ok(existsSync(saved));

  await core.close();
  rmSync(saved);
  await start();
  const answer = await tell(id, "still there?");
  assert.match(answer, /<earlier-conversation>[\s\S]*remember green/);
  assert.match(answer, /still there\?/);
  assert.equal(starts().at(-1)?.includes("--resume"), false);
});

test("a conversation goes on when the program is changed, and hears what was said meanwhile", async () => {
  const id = await make();
  await tell(id, "first");
  await use(id, "pi");
  assert.notEqual((await info(id))?.model.provider, "claude-code");
  const before = starts().length;
  await tell(id, "on the other one");
  assert.equal(starts().length, before);
  await use(id, "claude-code");
  const answer = await tell(id, "back again");
  assert.match(answer, /Another agent answered[\s\S]*on the other one/);
  // The new message stands on its own, not in what is over.
  assert.match(answer, /<\/earlier-conversation>[\s\S]*back again/);
});

test("an answer that runs while the program is changed ends where it began", async () => {
  const id = await make();
  /** Sends it, and changes the program once its first step is there. */
  const during = async (text: string, program: "pi" | "claude-code") => {
    const had = (await allItems(core.url, cookie, 100, id)).length;
    const answer = tell(id, text);
    await until(async () =>
      (await allItems(core.url, cookie, 100, id))
        .slice(had)
        .some((item) => item.kind === "assistant"),
    );
    await use(id, program);
    return answer;
  };
  assert.match(
    await during('NAT Bash {"command":"sleep 1; echo finished"}', "pi"),
    /^Got: finished/,
  );
  const before = starts().length;
  await during("run the command: sleep 1; echo on pi", "claude-code");
  assert.match((await results(id)).at(-1)?.said ?? "", /on pi/);
  assert.equal(starts().length, before);
  assert.match(await tell(id, "back again"), /back again/);
});

test("how much of the plan is used is shown, and near its limit work stays on Claude Code", async () => {
  await set({ "models.enabled": [`${FAKE_PROVIDER}/${FAKE_MODEL}`] });
  await tell(await make(), "PLAN 0.97");
  const used = async () =>
    (
      await request<{ subscriptions: SubscriptionUsage[] }>(
        "GET",
        "/api/usage/subscriptions",
      )
    ).body.subscriptions
      .find(({ provider }) => provider === "claude-code")
      ?.windows.map(({ hours, usedPercent }) => [hours, usedPercent]);
  assert.deepEqual(await until(used), [
    [5, 97],
    [168, 40],
  ]);
  const id = await make();
  assert.match(await tell(id, "still you?"), /^Heard: [\s\S]*still you\?/);
});

test("a page hears of the plan's use while the answer still runs, and not of what did not change", async () => {
  const used = async () =>
    (
      await request<{ subscriptions: SubscriptionUsage[] }>(
        "GET",
        "/api/usage/subscriptions",
      )
    ).body.subscriptions.find(({ provider }) => provider === "claude-code")
      ?.windows[0]?.usedPercent;
  const id = await make();
  await tell(id, "PLAN 0.21");
  await sleep(1100);
  const page = await EventStream.open(core.url, cookie);
  try {
    const told = () => page.events.filter(({ type }) => type === "plans");
    await tell(id, "PLAN 0.21 again");
    await sleep(1100);
    assert.equal(told().length, 0);
    const answer = tell(id, 'SOON 0.5\nNAT Bash {"command":"sleep 3"}');
    await page.next("plans");
    assert.equal(await used(), 50);
    assert.equal((await info(id))?.busy, true);
    await answer;
    await until(() => told().length === 2);
    assert.equal(await used(), 21);
  } finally {
    await page.close();
  }
});

test("a small question of Core's own tells the plan's use too", async () => {
  const told: Record<string, unknown>[] = [];
  await askOnce({
    command: FAKE,
    env: { ...process.env, CLAUDE_CONFIG_DIR: account } as Record<
      string,
      string
    >,
    cwd: folder,
    model: "opus",
    effort: undefined,
    system: "",
    content: [{ type: "text", text: "SOON 0.7" }],
    signal: undefined,
    onLimits: (info) => told.push(info),
  });
  assert.equal(
    limitHeaders(told[0] ?? {})["anthropic-ratelimit-unified-5h-utilization"],
    "0.7",
  );
});

test("it summarizes where Preferences, the project or the conversation says", async () => {
  /** What the last start was told of its summaries. */
  const told = () => {
    const args = starts().at(-1) ?? [];
    const settings = JSON.parse(
      readFileSync(args[args.indexOf("--settings") + 1] ?? "", "utf8"),
    ) as { autoCompactEnabled: boolean; autoCompactWindow?: number };
    return [settings.autoCompactEnabled, settings.autoCompactWindow];
  };
  const id = await make();
  await tell(id, "one");
  // Its own limit, whatever pi's is.
  assert.deepEqual(told(), [true, undefined]);
  await set({ "context.limit": "32000" });
  await tell(id, "one more");
  assert.deepEqual(told(), [true, undefined]);
  await set({ "claudeCode.contextLimit": "100000" });
  const before = starts().length;
  await tell(id, "two");
  assert.deepEqual(told(), [true, 100_000]);
  // The same conversation goes on, in a process that knows.
  assert.equal(starts().length, before + 1);
  assert.ok(starts().at(-1)?.includes("--resume"));
  await set({
    "claudeCode.contextLimit": "1000000",
    "agent.autoCompaction": false,
  });
  await tell(id, "three");
  assert.deepEqual(told(), [false, 1_000_000]);
  const { status } = await request("PUT", `/api/conversations/${id}/run`, {
    autoCompaction: true,
  });
  assert.equal(status, 200);
  await tell(id, "four");
  assert.deepEqual(told(), [true, 1_000_000]);
  await set({
    "context.limit": null,
    "claudeCode.contextLimit": null,
    "agent.autoCompaction": null,
  });
});

test("a summary asked for is made, and the conversation goes on from it", async () => {
  const id = await make();
  await tell(id, "remember blue");
  const { status } = await request(
    "POST",
    `/api/conversations/${id}/compact`,
    {},
  );
  assert.equal(status, 200);
  assert.match(await tell(id, "go on"), /go on/);
});

test("a level of thinking Claude Code does not have is not offered", async () => {
  const id = await make();
  for (const model of ["claude-haiku-5-5", "claude-fable-5-2"]) {
    await request("PUT", `/api/conversations/${id}/model`, {
      provider: "claude-code",
      modelId: model,
    });
    assert.deepEqual((await info(id))?.thinkingLevels, [
      "low",
      "medium",
      "high",
      "xhigh",
      "max",
    ]);
  }
});

test("what Preferences says of thinking, Core's small jobs, summaries and tries counts", async () => {
  /** What a program was started with for one thing: a conversation, or a small question of Core's. */
  const last = (file: string, flag: string) => {
    const args = JSON.parse(
      readFileSync(join(account, file), "utf8").trim().split("\n").at(-1) ??
        "[]",
    ) as string[];
    return args[args.indexOf(flag) + 1];
  };
  for (const [level, effort] of [
    ["high", "high"],
    ["xhigh", "xhigh"],
    ["off", "low"],
  ]) {
    await set({ "models.defaultThinking": level });
    await tell(await make(), "one");
    assert.equal(last("starts", "--effort"), effort);
  }
  await set({ "models.defaultThinking": null });

  const small = async () =>
    (
      await request<{ using?: string; missing?: string }>(
        "GET",
        "/api/background-model",
      )
    ).body;
  assert.equal((await small()).using, "claude-code/claude-haiku-5-5");
  await set({ "models.background": "claude-code/claude-opus-5-6" });
  assert.equal((await small()).using, "claude-code/claude-opus-5-6");
  await set({ "models.background": "off" });
  assert.match(
    (await small()).missing ?? "",
    /Preferences, Models & providers$/,
  );
  await set({ "models.background": null });

  await set({ "models.summaries": "claude-code/claude-fable-5-2" });
  const id = await make();
  const long = "A long story about a boat. ".repeat(400);
  for (const text of [long, long, "And now?"]) await tell(id, text);
  const summarized = async () =>
    (
      await request<{ compacted: boolean }>(
        "POST",
        `/api/conversations/${id}/compact`,
        {},
      )
    ).body.compacted;
  // All of it is within what stays word for word.
  await set({ "agent.compactionKeepRecent": "80000" });
  assert.equal(await summarized(), false);
  await set({ "agent.compactionKeepRecent": "1000" });
  assert.equal(await summarized(), true);
  assert.equal(last("asked", "--model"), "claude-fable-5-2");
  await set({
    "models.summaries": null,
    "agent.compactionKeepRecent": null,
  });

  const tries = async (retries: string, ends: string) => {
    await set({ "agent.retries": retries });
    const chat = await make();
    await send(core.url, cookie, randomUUID(), "FAILS 1", chat);
    const end = await until(async () => {
      const item = (await allItems(core.url, cookie, 100, chat)).at(-1);
      // That it is busy shows a moment later than its messages do, so a try that failed may not be the last.
      return item?.kind === "assistant" &&
        item.stopReason === ends &&
        (await info(chat))?.busy !== true
        ? item
        : undefined;
    });
    rmSync(join(account, "fails"), { force: true });
    return end.stopReason;
  };
  assert.equal(await tries("0", "error"), "error");
  assert.equal(await tries("1", "stop"), "stop");
  await set({ "agent.retries": null });
});

test("a project's Lead hears of the same on both programs", async () => {
  const { id } = (
    await request<{ id: string }>("POST", "/api/projects", {
      name: "Boats",
      folders: [mkdtempSync(join(folder, "boats-"))],
    })
  ).body;
  await request("PATCH", `/api/projects/${id}`, {
    review: true,
    isolation: true,
    parallel: true,
  });
  const lead = async () =>
    JSON.stringify(
      (await request("POST", "/api/prompt-preview", { target: { lead: id } }))
        .body,
    );
  const there = await lead();
  assert.match(there, /Review is on for this project/);
  assert.match(there, /dev worktree/);
  const { defaultModel } = (
    await request<ProviderState>("GET", "/api/providers")
  ).body;
  await request("PATCH", `/api/projects/${id}`, { model: defaultModel });
  assert.match(await lead(), /dev worktree/);
});

test("another account can be added and switched to, and the conversation goes on", async () => {
  const accounts = async () =>
    (await request<ClaudeCodeStatus>("GET", "/api/claude-code")).body.accounts;
  const used = async () =>
    (
      await request<{ subscriptions: SubscriptionUsage[] }>(
        "GET",
        "/api/usage/subscriptions",
      )
    ).body.subscriptions
      .find(({ provider }) => provider === "claude-code")
      ?.windows.map(({ usedPercent }) => usedPercent);
  const id = await make();
  await tell(id, "PLAN 0.5");
  assert.deepEqual(await until(used), [50, 40]);

  const added = (
    await request<{ id: string }>("POST", "/api/claude-code/accounts")
  ).body.id;
  const place = join(folder, "machine", "claude-accounts", added);
  const [, fresh] = await accounts();
  assert.equal(fresh?.signedIn, false);
  assert.match(fresh?.signIn ?? "", /^CLAUDE_CONFIG_DIR='.+' '.+' auth login$/);

  // Nobody is signed in to it yet: nothing starts, and the saved session stays whole.
  await set({ "claudeCode.account": added });
  await send(core.url, cookie, randomUUID(), "anyone?", id);
  await until(async () =>
    JSON.stringify(await allItems(core.url, cookie, 100, id)).includes(
      "Nobody is signed in",
    )
      ? true
      : undefined,
  );
  assert.equal(existsSync(join(place, "starts")), false);

  writeFileSync(join(place, "who"), "work@example.com");
  // What the first account has left is not said of the second, and is known again on the way back.
  assert.deepEqual(await used(), [undefined, undefined]);
  assert.match(await tell(id, "who now?"), /who now\?/);
  const [start] = readFileSync(join(place, "starts"), "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as string[]);
  assert.ok(start?.includes("--resume"));
  assert.ok(start?.includes("--allow-account-switch"));
  assert.equal((await accounts())[1]?.account, "work@example.com");
  // Each answer is counted with the account that gave it.
  await until(async () => {
    const { groups } = (
      await request<WorkPage>("GET", `/api/work?group=account&q=who+now`)
    ).body;
    return groups.some(({ key }) => key === `claude-code#${added}`)
      ? true
      : undefined;
  });

  // Each has a name, and its plan can be asked about without a message, also while another one is in use.
  const plans = async (method = "GET", body?: unknown) =>
    (
      await request<ClaudeAccountsUsage>(method, "/api/claude-code/usage", body)
    ).body.accounts.map(({ inUse, usage }) => [
      usage.name,
      inUse,
      ...usage.windows.map(({ usedPercent }) => usedPercent),
    ]);
  const name = (id: string, name: string) =>
    request("PUT", "/api/claude-code/account-name", { id, name });
  await name(added, " Client A ");
  assert.equal((await name("77", "Nobody")).status, 404);
  assert.deepEqual(await plans(), [
    ["Account 1", false, 50, 40],
    ["Client A", true, 21, 40],
  ]);
  assert.deepEqual(await plans("POST", { id: "" }), [
    ["Account 1", false, 12, 34],
    ["Client A", true, 21, 40],
  ]);
  assert.deepEqual(await used(), [21, 40]);
  await plans("POST", { id: added });
  assert.deepEqual(await used(), [12, 34]);
  await name(added, "");
  assert.equal((await accounts())[1]?.name, undefined);
  writeFileSync(join(place, "no-usage"), "");
  assert.equal(
    (await request("POST", "/api/claude-code/usage", { id: added })).status,
    502,
  );

  const remove = async (id: string) =>
    (await request("DELETE", "/api/claude-code/accounts", { id })).status;
  await set({ "claudeCode.account": null });
  assert.deepEqual(await used(), [12, 34]);
  assert.match(await tell(id, "and back"), /and back/);

  // Any can be signed out of, the one in use too: another one answers then, and with none left it asks for a sign-in.
  const own = join(account, "signed-out");
  assert.equal(await remove(""), 200);
  assert.equal(existsSync(own), true);
  assert.deepEqual(
    (await accounts()).map((one) => one.account),
    ["work@example.com"],
  );
  assert.match(await tell(id, "still here"), /still here/);
  assert.equal(await remove(added), 200);
  assert.equal(await remove(added), 404);
  assert.equal(existsSync(join(place, "who")), false);
  const [left, ...more] = await accounts();
  assert.equal(left?.signedIn, false);
  assert.match(left?.signIn ?? "", /^'.+' auth login$/);
  assert.equal(more.length, 0);
  assert.equal(await used(), undefined);
  // Signed in to again, maybe with another account: what was known of the plan is gone.
  rmSync(own);
  assert.equal((await accounts())[0]?.signedIn, true);
  assert.deepEqual(await used(), [undefined, undefined]);
  assert.equal((await accounts()).length, 1);
});

test("at the share the owner set, another account with room answers from then on, and it is said", async () => {
  const news = async () =>
    (await request<Workspace>("GET", "/api/workspace")).body.planNews;
  const inUse = async () =>
    (
      await request<ClaudeAccountsUsage>("GET", "/api/claude-code/usage")
    ).body.accounts.find((one) => one.inUse)?.id;
  /** Sends it, and gives the news that follows. */
  const after = async (text: string) => {
    const before = (await news())?.id;
    await tell(id, text);
    return until(async () => {
      const now = await news();
      return now?.id === before ? undefined : now;
    });
  };
  const id = await make();
  // With one account it is only said.
  const alone = await after("PLAN 0.92");
  assert.deepEqual(
    [alone?.usedPercent, alone?.hours, alone?.next, alone?.others],
    [92, 5, undefined, 0],
  );
  await tell(id, "PLAN 0.93");
  assert.equal((await news())?.id, alone?.id);

  const { body } = await request<{ id: string }>(
    "POST",
    "/api/claude-code/accounts",
  );
  const other = body.id;
  const place = join(folder, "machine", "claude-accounts", other);
  writeFileSync(join(place, "who"), "backup@example.com");
  await until(async () =>
    (
      await request<ClaudeCodeStatus>("GET", "/api/claude-code")
    ).body.accounts.some((one) => one.account === "backup@example.com")
      ? true
      : undefined,
  );
  await tell(id, "PLAN 0.2");
  const moved = await after("PLAN 0.91");
  assert.equal(moved?.next, "Account 2");
  assert.equal(await inUse(), other);
  assert.match(await tell(id, "PLAN 0.3 on the other"), /on the other/);

  // Chosen by hand, the full one keeps answering, until its limit is reached.
  await set({ "claudeCode.account": null });
  await tell(id, "PLAN 0.94");
  assert.equal(await inUse(), "");
  assert.equal((await news())?.id, moved?.id);
  await send(core.url, cookie, randomUUID(), "SPENT", id);
  const out = await until(async () => {
    const now = await news();
    return now?.id === moved?.id ? undefined : now;
  });
  assert.deepEqual([out?.out, out?.next], [true, "Account 2"]);
  assert.equal(await inUse(), other);

  // Nobody else has room, or the owner switches by hand: it stays, and is said.
  await tell(id, "PLAN 0.5");
  const full = await after("PLAN 0.96");
  assert.deepEqual([full?.next, full?.others], [undefined, 1]);
  assert.equal(await inUse(), other);
  await request("DELETE", "/api/claude-code/accounts", { id: other });
});

test("an account chosen for one conversation answers there alone, and a switch leaves it", async () => {
  const other = (
    await request<{ id: string }>("POST", "/api/claude-code/accounts")
  ).body.id;
  const place = join(folder, "machine", "claude-accounts", other);
  const who = join(place, "who");
  writeFileSync(who, "second@example.com");
  const choose = async (id: number, account: string | null) =>
    (await request("PATCH", `/api/conversations/${id}`, { account })).status;
  const used = async () =>
    Object.fromEntries(
      (
        await request<ClaudeAccountsUsage>("GET", "/api/claude-code/usage")
      ).body.accounts.map(({ id, usage }) => [
        id,
        usage.windows[0]?.usedPercent,
      ]),
    );
  const inUse = async () =>
    (
      await request<ClaudeAccountsUsage>("GET", "/api/claude-code/usage")
    ).body.accounts.find((one) => one.inUse)?.id;
  const answeredOn = (id: number) =>
    new SavedSessions(core.home.claudeCode).of(id)?.account;

  const own = await make();
  const second = await make();
  assert.equal(await choose(second, "77"), 404);
  assert.equal(await choose(second, other), 200);
  assert.equal((await info(second))?.account, other);
  assert.equal((await info(own))?.account, undefined);

  // Both at once, each on its own account and counted there.
  const answers = await Promise.all([
    tell(own, "PLAN 0.31 here"),
    tell(second, "PLAN 0.62 there"),
  ]);
  assert.match(answers[0], /here/);
  assert.match(answers[1], /there/);
  assert.deepEqual([answeredOn(own), answeredOn(second)], ["", other]);
  assert.deepEqual(await used(), { "": 31, [other]: 62 });

  // Another provider's model has no account of this one, and the choice is there again on the way back.
  await use(second, "pi");
  assert.equal((await info(second))?.account, undefined);
  assert.equal(await choose(second, other), 404);
  await use(second, "claude-code");
  assert.equal((await info(second))?.account, other);

  // The account in use is full: what follows it goes on with the other one, what has it by choice stays.
  const stays = await make();
  assert.equal(await choose(stays, ""), 200);
  await tell(own, "PLAN 0.2");
  await tell(second, "PLAN 0.3");
  await tell(own, "PLAN 0.93");
  await until(async () => ((await inUse()) === other ? true : undefined));
  const news = (await request<Workspace>("GET", "/api/workspace")).body
    .planNews;
  assert.deepEqual([news?.next, news?.chosen], ["Account 2", true]);
  await tell(own, "moved");
  await tell(stays, "PLAN 0.94 stayed");
  assert.deepEqual([answeredOn(own), answeredOn(stays)], [other, ""]);
  assert.equal(await inUse(), other);

  // Nobody is signed in to the chosen one any more, or it is gone: the one in use answers.
  await set({ "claudeCode.account": null });
  rmSync(who);
  await request("GET", "/api/claude-code?again=1");
  assert.match(await tell(second, "signed out"), /signed out/);
  assert.equal(answeredOn(second), "");
  writeFileSync(who, "second@example.com");
  await tell(second, "back in");
  assert.equal(answeredOn(second), other);
  await request("DELETE", "/api/claude-code/accounts", { id: other });
  assert.match(await tell(second, "removed"), /removed/);
  assert.equal(answeredOn(second), "");
  assert.equal(await choose(second, null), 200);
  assert.equal((await info(second))?.account, undefined);
});

/** Sends it, answers the first card with yes, and gives the last answer. */
async function agreed(id: number, text: string): Promise<string> {
  const answer = tell(id, text);
  const callId = await until(
    async () =>
      (await request<Workspace>("GET", "/api/workspace")).body.questions?.find(
        (item) => item.conversationId === id,
      )?.callId,
  );
  await request("POST", `/api/conversations/${id}/answer`, {
    callId,
    answer: { outcome: "answered", value: true },
  });
  return answer;
}
const write = (path: string) =>
  `NAT Write ${JSON.stringify({ file_path: path, content: "x" })}`;
const helped = (path: string) =>
  `NAT Skill ${JSON.stringify({ description: "Write it", prompt: write(path) })}`;
const switchOn = (name: string) =>
  `RUN switch_ability ${JSON.stringify({ kind: "tool", name, on: true, why: "To write a file." })}`;

test("a Lead hands files to a thread, and writes them itself once that is switched on", async () => {
  const place = join(folder, "site");
  mkdirSync(place);
  const project = (
    await request<{ id: string }>("POST", "/api/projects", {
      name: "Site",
      folders: [place],
    })
  ).body.id;
  const { id } = (
    await request<{ id: number }>(
      "POST",
      `/api/projects/${project}/coordinator`,
      {},
    )
  ).body;
  const file = join(place, "a.txt");
  assert.ok(id > 0);

  assert.match(await tell(id, write(file)), /No such tool available: Write/);
  assert.equal(existsSync(file), false);
  await tell(id, `RUN agent ${JSON.stringify({ task: write(file) })}`);
  await saidIn(id, /File written/);
  assert.equal(readFileSync(file, "utf8"), "x");

  const before = starts().length;
  assert.match(
    await agreed(id, switchOn("write")),
    /Switched on for you now: Write\./,
  );
  assert.equal(starts().length, before + 1);
  assert.match(await tell(id, write(join(place, "b.txt"))), /File written/);
});

test("a helper does not get a tool the owner switched off for the conversation", async () => {
  const id = await make();
  await request("PUT", `/api/conversations/${id}/tools`, {
    tools: { write: false },
  });
  const path = join((await info(id))?.folder ?? "", "a.txt");
  assert.match(await tell(id, helped(path)), /No such tool available: Write/);
  assert.equal(existsSync(path), false);
});

test("trace says why a step failed or was held back, also a helper's, and what was asked of the person", async () => {
  const id = await make();
  const look = (action: string) => tell(id, `RUN trace {"action":"${action}"}`);
  const agent = (command: string) =>
    `NAT Skill ${JSON.stringify({ prompt: `NAT Bash ${JSON.stringify({ command })}` })}`;
  await tell(id, 'NAT Bash {"command":"echo gone wrong; exit 3"}');
  await tell(id, agent("echo helper trouble; exit 4"));
  await tell(id, agent("echo all fine"));
  await tell(
    id,
    `NAT Write ${JSON.stringify({ file_path: "/etc/ws-not-there", content: "x" })}`,
  );
  const failed = await look("failed");
  assert.match(failed, / bash {2}failed[\s\S]*exit 3[\s\S]*gone wrong/);
  // As it was asked, not the line that runs it inside the fence.
  assert.match(
    failed,
    /helper general-purpose {2}bash {2}failed.*\n {4}echo helper trouble; exit 4\n/,
  );
  assert.match(
    failed,
    /The next bash there that worked[^\n]*\n {4}echo all fine/,
  );
  // One the person stops half way.
  await send(
    ...([core.url, cookie, randomUUID()] as const),
    'NAT Bash {"command":"echo began; sleep 30"}',
    id,
  );
  await until(async () => ((await info(id))?.busy === true ? true : undefined));
  await new Promise((resolve) => setTimeout(resolve, 1500));
  await request("POST", `/api/conversations/${id}/stop`, {});
  await until(async () => ((await info(id))?.busy ? undefined : true));
  assert.match(
    await look("failed"),
    /bash {2}stopped[^\n]*\n {4}echo began; sleep 30/,
  );
  const refused = await look("refused");
  assert.match(refused, /write {2}failed {2}held back by /);
  assert.doesNotMatch(refused, /helper trouble/);

  await request("PUT", `/api/conversations/${id}/tools`, {
    tools: { bash: false },
  });
  await send(
    core.url,
    cookie,
    randomUUID(),
    'RUN ask_human {"title":"Which color?","kind":"single","message":"For the door.","options":[{"id":"r","label":"Red","reason":"It is bold."},{"id":"b","label":"Blue"}]}',
    id,
  );
  const callId = await until(
    async () =>
      (await request<Workspace>("GET", "/api/workspace")).body.questions?.find(
        (item) => item.conversationId === id && item.state === "pending",
      )?.callId,
  );
  await request("POST", `/api/conversations/${id}/answer`, {
    callId,
    answer: { outcome: "answered", value: "b", note: "Always blue." },
  });
  await until(async () =>
    (await info(id))?.busy === false ? true : undefined,
  );
  const asked = await look("asked");
  assert.match(asked, /answered after [\d.]+m?s/);
  assert.match(
    asked,
    /Which color\?\n {4}For the door\.\n {4}- Red: It is bold\./,
  );
  assert.match(asked, /Answer:\n {4}Blue/);
  assert.match(asked, /Their note:\n {4}Always blue\./);
});

test("a tool it was not started with starts it again in the middle of the turn, with its steps kept", async () => {
  const id = await make();
  await request("PUT", `/api/conversations/${id}/tools`, {
    tools: { write: false },
  });
  await tell(id, "hello");
  const before = starts().length;
  const answer = await agreed(id, switchOn("write"));
  assert.match(answer, /started again to get the tools/);
  assert.match(answer, /Switched on for you now: Write\./);
  assert.doesNotMatch(answer, /cut off/);
  const [again] = starts().slice(before);
  assert.ok(again?.includes("--resume"));
  assert.match(again?.[again.indexOf("--tools") + 1] ?? "", /\bWrite\b/);
});

/** Hands a task to an agent of Workstation's. */
const handed = (task: string, more: Record<string, unknown> = {}) =>
  `RUN agent ${JSON.stringify({ task, ...more })}`;
const started = (flag: string, args = starts().at(-1) ?? []) =>
  args[args.indexOf(flag) + 1] ?? "";
/** The same from a conversation that the built-in model answers in. */
async function piHands(id: number, task: string, model: string) {
  const had = (await results(id)).length;
  await send(
    ...([core.url, cookie, randomUUID()] as const),
    `call the tool agent ${JSON.stringify({ task, model })}`,
    id,
  );
  return until(async () => (await results(id))[had]?.said);
}

test("the owner's agents are Workstation's helpers, each with its own instructions, tools and model", async () => {
  const id = await make();
  const place = (await info(id))?.folder ?? "";
  const bash = 'NAT Bash {"command":"pwd"}';
  // It is told by name whom the person asked for, and has no helpers inside Claude Code.
  assert.match(
    await tell(id, "#reviewer Look at the notes."),
    /agent "?reviewer[\s\S]*Look at the notes\./,
  );
  assert.doesNotMatch(started("--tools"), /\bAgent\b|SendMessage|TaskStop/);

  assert.match(
    await tell(id, handed(bash, { agent: "reviewer" })),
    /No such tool available: Bash/,
  );
  // The last start is the helper's own.
  assert.equal(started("--model"), "claude-opus-5-6");
  assert.equal(started("--effort"), "low");
  assert.deepEqual(started("--tools").split(","), [
    "Read",
    "Glob",
    "ToolSearch",
  ]);
  const told = readFileSync(started("--append-system-prompt-file"), "utf8");
  assert.match(told, /You say what you see as a reviewer\./);
  assert.match(told, /Your file also asks for ask_human/);
  assert.match(told, /name="workstation"|# Workstation/);

  // One with no list has its parent's tools, in its parent's folder, and starts no others.
  assert.match(
    await tell(id, handed(bash, { agent: "plain" })),
    new RegExp(place),
  );
  assert.equal(started("--model"), "claude-sonnet-5-6");
  for (const agent of ["plain", "leader"])
    assert.doesNotMatch(
      await tell(id, handed(handed("hello"), { agent })),
      /Heard: /,
    );
  const { body } = await request<{ agents: unknown[] }>(
    "GET",
    `/api/conversations/${id}/agents`,
  );
  assert.equal(body.agents.length, 4);
});

test("a helper on Claude Code is held to what its parent may: switches, the fence, and its project's secrets", async () => {
  const secret = (name: string, value: string, projectId: string) =>
    request("PUT", `/api/secrets/${name}?project=${projectId}`, { value });
  const { project } = await lead("Helpers");
  const other = await lead("Others");
  assert.ok((await secret("OURS", "ours-value-1", project)).status < 300);
  assert.ok(
    (await secret("THEIRS", "theirs-value-1", other.project)).status < 300,
  );
  const { sections } = (await request<Workspace>("GET", "/api/workspace")).body;
  const talk = (
    await request<{ id: number }>("POST", "/api/conversations", {
      sectionId: sections.find(({ projectId }) => projectId === project)?.id,
    })
  ).body.id;
  const place = (await info(talk))?.folder ?? "";
  const look = `NAT Bash ${JSON.stringify({ command: `pwd; echo "[\${#OURS}] [\${#THEIRS}]"` })}`;
  for (const program of ["claude-code", "pi"] as const) {
    await use(talk, program);
    const model = "claude-code/claude-sonnet-5-6";
    const said =
      program === "pi"
        ? await piHands(talk, look, model)
        : await tell(talk, handed(look));
    assert.match(said, new RegExp(place), program);
    assert.match(said, /\[12\] \[0\]/, program);
  }
  await use(talk, "claude-code");
  assert.match(
    await tell(talk, handed(write("/etc/ws-not-there"))),
    /ask_to_change/,
  );
  await request("PUT", `/api/conversations/${talk}/tools`, {
    tools: { write: false },
  });
  const path = join(place, "a.txt");
  assert.match(
    await tell(talk, handed(write(path))),
    /No such tool available: Write/,
  );
  assert.equal(existsSync(path), false);
});

test("a helper works on the other program when its model is of that one, and back", async () => {
  const id = await make();
  const before = starts().length;
  const { defaultModel } = (
    await request<ProviderState>("GET", "/api/providers")
  ).body;
  const model = `${defaultModel.provider}/${defaultModel.modelId}`;
  const said = await tell(id, handed("reply with: done on pi", { model }));
  assert.match(said, /done on pi/);
  // Only the conversation itself was started there.
  assert.equal(starts().length, before + 1);
});

test("an endless helper on Claude Code counts for the limits, and is stopped by itself or with the turn that waits for it", async () => {
  const id = await make();
  const mark = join(folder, "endless");
  const endless = `NAT Bash ${JSON.stringify({ command: `while sleep 0.1; do date +%s%N > ${mark}; done` })}`;
  const goesOn = async () => {
    const was = existsSync(mark) ? readFileSync(mark, "utf8") : "";
    await sleep(400);
    return existsSync(mark) && readFileSync(mark, "utf8") !== was;
  };
  const running = () =>
    until(async () => ((await goesOn()) ? true : undefined));
  const ended = () => until(async () => ((await goesOn()) ? undefined : true));

  await set({ "agent.workersAtOnce": "1" });
  await tell(id, handed(endless, { background: true }));
  await running();
  const agents = async () =>
    (
      await request<{
        agents: { taskId: number; running: boolean; queued?: boolean }[];
      }>("GET", `/api/conversations/${id}/agents`)
    ).body.agents;
  // The owner's limits hold for it as well.
  await tell(id, handed("hello", { background: true }));
  const [second, first] = await agents();
  assert.deepEqual([first?.queued, second?.queued], [undefined, true]);
  await request("POST", `/api/tasks/${second?.taskId}/stop`);
  await set({ "agent.workersAtOnce": null });
  await request("POST", `/api/tasks/${first?.taskId}/stop`);
  await ended();
  assert.ok((await agents()).every((item) => !item.running));

  await send(core.url, cookie, randomUUID(), handed(endless), id);
  await running();
  await request("POST", `/api/conversations/${id}/stop`, {});
  await ended();
});
