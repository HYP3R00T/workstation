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
import type {
  ClaudeCodeStatus,
  Preferences,
  ProviderState,
  SubscriptionUsage,
  Workspace,
} from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import type { RunningCore } from "../core.ts";
import { startCore } from "../core.ts";
import { CODE } from "../storage/app.ts";
import {
  createFakeProvider,
  FAKE_MODEL,
  FAKE_PROVIDER,
} from "../testing/fake-provider.ts";
import {
  allItems,
  assistantText,
  client,
  send,
  signIn,
  until,
} from "../testing/helpers.ts";

const folder = mkdtempSync(join(tmpdir(), "ws-claude-"));
const account = join(folder, "account");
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
  await start();
  await set({
    "agents.runsOn": "claude-code",
    "claudeCode.command": join(
      import.meta.dirname,
      "../testing/fake-claude.ts",
    ),
  });
});
afterAll(async () => {
  await core.close();
  rmSync(folder, { recursive: true, force: true });
});

test("Preferences shows the installed program, its account and what it brings", async () => {
  const { body } = await request<ClaudeCodeStatus>(
    "GET",
    "/api/claude-code?servers",
  );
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
      servers: [{ name: "linear", state: "Connected" }],
      plugins: [{ name: "notes@shop", on: true }],
    },
  );
});

test("only Claude Code's models are there, and no provider", async () => {
  const { body } = await request<ProviderState>("GET", "/api/providers");
  assert.deepEqual(
    body.providers.map(({ id }) => id),
    ["claude-code"],
  );
  assert.equal(body.model.provider, "claude-code");
  assert.ok(body.picker?.includes("claude-code/claude-sonnet-5-6"));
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
  const shipped = join(CODE, "skills");
  assert.ok(told.includes(`In ${shipped}:\n`));
  for (const name of readdirSync(shipped))
    assert.ok(told.includes(`\n- ${name}: `), name);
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
  await set({ "agents.runsOn": "pi" });
  assert.notEqual((await info(id))?.model.provider, "claude-code");
  const before = starts().length;
  await tell(id, "on the other one");
  assert.equal(starts().length, before);
  await set({ "agents.runsOn": "claude-code" });
  const answer = await tell(id, "back again");
  assert.match(answer, /Another agent answered[\s\S]*on the other one/);
  // The new message stands on its own, not in what is over.
  assert.match(answer, /<\/earlier-conversation>[\s\S]*back again/);
});

test("an answer that runs while the program is changed ends where it began", async () => {
  const id = await make();
  /** Sends it, and changes the program once its first step is there. */
  const during = async (text: string, runsOn: string) => {
    const had = (await allItems(core.url, cookie, 100, id)).length;
    const answer = tell(id, text);
    await until(async () =>
      (await allItems(core.url, cookie, 100, id))
        .slice(had)
        .some((item) => item.kind === "assistant"),
    );
    await set({ "agents.runsOn": runsOn });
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

test("what is left of the plan is shown, and near its limit work stays on Claude Code", async () => {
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

  assert.equal(
    (await request("DELETE", `/api/claude-code/accounts/${added}`)).status,
    409,
  );
  await set({ "claudeCode.account": null });
  assert.deepEqual(await used(), [50, 40]);
  assert.match(await tell(id, "and back"), /and back/);
  assert.equal(
    (await request("DELETE", `/api/claude-code/accounts/${added}`)).status,
    200,
  );
  assert.equal(existsSync(join(place, "who")), false);
  assert.equal((await accounts()).length, 1);
});
